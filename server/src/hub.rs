//! Un hub y sus reglas: quién está, dónde, sentado, golpeado, transmitiendo o ausente, y qué dice.
//!
//! Toda la lógica es síncrona y recibe `now`, así se prueba sin red ni esperas.

use std::{
    collections::HashMap,
    sync::{Mutex, MutexGuard, PoisonError},
    time::{Duration, Instant},
};

use axum::extract::ws::Utf8Bytes;
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::{
    chat,
    error::ErrorCode,
    protocol::{Appearance, ClientMessage, HubView, PlayerView, PunchHit, ServerMessage},
    users::User,
    world::{self, Vec2, WorldLayout},
};

pub const MAX_USERS: usize = 10;
/// Mensajes en cola por jugador; si se llena, su conexión no da abasto y se corta.
const OUTBOX_CAPACITY: usize = 256;
/// Margen sobre la velocidad máxima, y ráfaga admitida tras un tirón de red.
const MAX_SPEED: f32 = world::MOVE_SPEED * 1.15;
const MOVE_BURST: f32 = MAX_SPEED * 0.6;
/// Diferencia aceptable al rodear una esquina (cliente y servidor muestrean distinto).
const CORNER_TOLERANCE: f32 = 24.0;
/// Mensajes de chat seguidos que admite cada jugador, y cada cuánto recupera uno.
const CHAT_BURST: f32 = 5.0;
const CHAT_REFILL: Duration = Duration::from_millis(1500);

pub type Outbox = mpsc::Receiver<Utf8Bytes>;

struct Player {
    /// Distingue la conexión actual de una anterior del mismo usuario.
    conn_id: Uuid,
    username: String,
    appearance: Appearance,
    pos: Vec2,
    facing: Vec2,
    seat: Option<usize>,
    is_streaming: bool,
    is_afk: bool,
    epoch: u32,
    move_budget: f32,
    last_move: Instant,
    chat_budget: f32,
    last_chat: Instant,
    last_punch: Option<Instant>,
    stunned_until: Option<Instant>,
    tx: mpsc::Sender<Utf8Bytes>,
}

impl Player {
    fn view(&self, user_id: Uuid) -> PlayerView {
        PlayerView {
            user_id,
            username: self.username.clone(),
            appearance: self.appearance.clone(),
            x: self.pos.x,
            y: self.pos.y,
            facing_x: self.facing.x,
            facing_y: self.facing.y,
            seat: self.seat,
            is_streaming: self.is_streaming,
            is_afk: self.is_afk,
            epoch: self.epoch,
        }
    }

    fn is_stunned(&self, now: Instant) -> bool {
        self.stunned_until.is_some_and(|until| now < until)
    }

    /// De pie, sin aturdir y sin transmitir: puede moverse, golpear y sentarse.
    fn can_act(&self, now: Instant) -> bool {
        self.seat.is_none() && !self.is_streaming && !self.is_stunned(now)
    }

    /// Impone una posición e invalida los `MOVE` que ya venían en camino.
    fn force_position(&mut self, pos: Vec2) {
        self.pos = pos;
        self.epoch = self.epoch.wrapping_add(1);
    }
}

struct HubState {
    players: HashMap<Uuid, Player>,
    empty_since: Option<Instant>,
    /// Ya salió del registro: nadie puede entrar aunque conserve un `Arc`.
    closed: bool,
}

pub struct Hub {
    pub name: String,
    pub password_hash: Option<String>,
    pub is_public: bool,
    state: Mutex<HubState>,
}

impl Hub {
    pub fn new(name: String, password_hash: Option<String>, is_public: bool, now: Instant) -> Self {
        let state = HubState { players: HashMap::new(), empty_since: Some(now), closed: false };
        Self { name, password_hash, is_public, state: Mutex::new(state) }
    }

    fn lock(&self) -> MutexGuard<'_, HubState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Nombre normalizado: identifica al hub en el directorio y a su sala de LiveKit.
    pub fn key(&self) -> String {
        self.name.to_lowercase()
    }

    pub fn has_player(&self, user_id: Uuid) -> bool {
        self.lock().players.contains_key(&user_id)
    }

    pub fn player_count(&self) -> usize {
        self.lock().players.len()
    }

    /// Comprueba que `user_id` podría entrar ahora (quien ya está dentro no ocupa otra plaza).
    pub fn check_capacity(&self, user_id: Uuid) -> Result<(), ErrorCode> {
        self.lock().check_capacity(user_id)
    }

    /// Añade al jugador, le envía `WELCOME` y avisa al resto.
    pub fn join(
        &self,
        user: &User,
        conn_id: Uuid,
        appearance: Appearance,
        now: Instant,
    ) -> Result<Outbox, ErrorCode> {
        let mut state = self.lock();
        state.check_capacity(user.id)?;

        // La misma cuenta desde otra ventana: gana la conexión nueva.
        if let Some(old) = state.players.get(&user.id) {
            let bye = ServerMessage::error(ErrorCode::SessionReplaced).to_json();
            let _ = old.tx.try_send(bye.into());
            state.remove(user.id, now);
        }

        let occupied: Vec<Vec2> = state.players.values().map(|p| p.pos).collect();
        let (tx, rx) = mpsc::channel(OUTBOX_CAPACITY);
        let player = Player {
            conn_id,
            username: user.username.clone(),
            appearance,
            pos: world::random_spawn(&occupied),
            facing: Vec2::DOWN,
            seat: None,
            is_streaming: false,
            is_afk: false,
            epoch: 0,
            move_budget: MOVE_BURST,
            last_move: now,
            chat_budget: CHAT_BURST,
            last_chat: now,
            last_punch: None,
            stunned_until: None,
            tx,
        };

        state.broadcast(&ServerMessage::Join { player: player.view(user.id) }, None, now);
        state.players.insert(user.id, player);
        state.empty_since = None;

        let welcome = ServerMessage::Welcome {
            self_id: user.id,
            hub: HubView { name: self.name.clone(), max_users: MAX_USERS },
            world: WorldLayout::current(),
            players: state.players.iter().map(|(id, p)| p.view(*id)).collect(),
        };
        state.send_to(user.id, &welcome);
        Ok(rx)
    }

    /// Saca al jugador solo si `conn_id` sigue siendo su conexión vigente.
    pub fn leave(&self, user_id: Uuid, conn_id: Uuid, now: Instant) {
        let mut state = self.lock();
        if state.players.get(&user_id).is_some_and(|p| p.conn_id == conn_id) {
            state.remove(user_id, now);
        }
    }

    pub fn handle(&self, user_id: Uuid, conn_id: Uuid, message: ClientMessage, now: Instant) {
        let mut state = self.lock();
        if !state.players.get(&user_id).is_some_and(|p| p.conn_id == conn_id) {
            return;
        }
        match message {
            ClientMessage::Join { .. } => {} // Ya está dentro.
            ClientMessage::Move { x, y, facing_x, facing_y, epoch } => {
                state.move_player(user_id, Vec2::new(x, y), Vec2::new(facing_x, facing_y), epoch, now)
            }
            ClientMessage::Sit { seat } => state.sit(user_id, seat, now),
            ClientMessage::Stand => state.stand(user_id, now),
            ClientMessage::Punch => state.punch(user_id, now),
            ClientMessage::StreamState { is_streaming } => {
                state.set_streaming(user_id, is_streaming, now)
            }
            ClientMessage::ChatMessage { text } => state.chat(user_id, &text, now),
            ClientMessage::AfkState { is_afk } => state.set_afk(user_id, is_afk, now),
        }
    }

    pub fn close_if_idle(&self, now: Instant, ttl: Duration) -> bool {
        let mut state = self.lock();
        if state.empty_since.is_some_and(|since| now.duration_since(since) >= ttl) {
            state.closed = true;
        }
        state.closed
    }
}

impl HubState {
    fn check_capacity(&self, user_id: Uuid) -> Result<(), ErrorCode> {
        if self.closed {
            return Err(ErrorCode::HubNotFound);
        }
        if self.players.len() >= MAX_USERS && !self.players.contains_key(&user_id) {
            return Err(ErrorCode::HubFull);
        }
        Ok(())
    }

    fn send_to(&self, user_id: Uuid, message: &ServerMessage) {
        if let Some(player) = self.players.get(&user_id) {
            let _ = player.tx.try_send(message.to_json().into());
        }
    }

    fn broadcast(&mut self, message: &ServerMessage, except: Option<Uuid>, now: Instant) {
        let json: Utf8Bytes = message.to_json().into();
        let stalled: Vec<Uuid> = self
            .players
            .iter()
            .filter(|(id, _)| Some(**id) != except)
            .filter(|(_, player)| player.tx.try_send(json.clone()).is_err())
            .map(|(id, _)| *id)
            .collect();
        for user_id in stalled {
            self.remove(user_id, now);
        }
    }

    /// Quitar al jugador suelta su `tx`, lo que cierra su conexión.
    fn remove(&mut self, user_id: Uuid, now: Instant) {
        let Some(player) = self.players.remove(&user_id) else { return };
        if self.players.is_empty() {
            self.empty_since = Some(now);
        }
        if player.is_streaming {
            // Quien esté viendo su pantalla cierra el visor antes de que desaparezca.
            let stopped = ServerMessage::StreamState { user_id, is_streaming: false };
            self.broadcast(&stopped, None, now);
        }
        self.broadcast(&ServerMessage::Leave { user_id }, None, now);
    }

    fn move_player(&mut self, user_id: Uuid, target: Vec2, facing: Vec2, epoch: u32, now: Instant) {
        let Some(player) = self.players.get_mut(&user_id) else { return };
        if !target.is_finite() || epoch != player.epoch || !player.can_act(now) {
            return;
        }

        let elapsed = now.duration_since(player.last_move).as_secs_f32();
        player.last_move = now;
        player.move_budget = (player.move_budget + elapsed * MAX_SPEED).min(MOVE_BURST);

        let delta = target - player.pos;
        let distance = delta.length();
        let reachable = if distance > player.move_budget {
            player.pos + delta * (player.move_budget / distance)
        } else {
            target
        };
        let mut end = world::sweep(player.pos, reachable);
        if world::is_free(reachable) && end.distance(reachable) <= CORNER_TOLERANCE {
            end = reachable;
        }
        player.move_budget = (player.move_budget - player.pos.distance(end)).max(0.0);
        player.pos = end;
        if let Some(facing) = facing.normalized() {
            player.facing = facing;
        }

        let (pos, facing) = (player.pos, player.facing);
        if end.distance(target) > 1.0 {
            player.force_position(end);
            let correction = ServerMessage::Correct { x: end.x, y: end.y, epoch: player.epoch };
            self.send_to(user_id, &correction);
        }
        let moved = ServerMessage::Move {
            user_id,
            x: pos.x,
            y: pos.y,
            facing_x: facing.x,
            facing_y: facing.y,
        };
        self.broadcast(&moved, Some(user_id), now);
    }

    fn sit(&mut self, user_id: Uuid, seat: usize, now: Instant) {
        let Some(&seat_pos) = world::SEATS.get(seat) else { return };
        if self.players.values().any(|p| p.seat == Some(seat)) {
            return;
        }
        let Some(player) = self.players.get_mut(&user_id) else { return };
        if !player.can_act(now) || player.pos.distance(seat_pos) > world::SIT_RANGE {
            return;
        }
        player.seat = Some(seat);
        player.facing = Vec2::DOWN;
        player.force_position(seat_pos);
        let epoch = player.epoch;
        self.broadcast(
            &ServerMessage::Sit { user_id, seat, x: seat_pos.x, y: seat_pos.y, epoch },
            None,
            now,
        );
    }

    fn stand(&mut self, user_id: Uuid, now: Instant) {
        let Some(player) = self.players.get_mut(&user_id) else { return };
        if player.is_streaming {
            return;
        }
        let Some(seat) = player.seat.take() else { return };
        let exit = world::seat_exit(seat);
        player.force_position(exit);
        let epoch = player.epoch;
        self.broadcast(&ServerMessage::Stand { user_id, x: exit.x, y: exit.y, epoch }, None, now);
    }

    fn punch(&mut self, user_id: Uuid, now: Instant) {
        let Some(attacker) = self.players.get_mut(&user_id) else { return };
        let cooldown = Duration::from_millis(world::PUNCH_COOLDOWN_MS);
        let cooling = attacker.last_punch.is_some_and(|at| now.duration_since(at) < cooldown);
        if cooling || !attacker.can_act(now) {
            return;
        }
        attacker.last_punch = Some(now);
        let (origin, facing) = (attacker.pos, attacker.facing);

        // El más cercano dentro del cono frontal; quien transmite es inmune.
        let target = self
            .players
            .iter()
            .filter(|(id, p)| **id != user_id && !p.is_streaming)
            .filter_map(|(id, p)| {
                let offset = p.pos - origin;
                let distance = offset.length();
                let direction = offset.normalized().unwrap_or(facing);
                let in_front = direction.dot(facing) >= world::PUNCH_CONE_COS;
                (distance <= world::PUNCH_RANGE && in_front).then_some((*id, distance, direction))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1));

        let hit = target.and_then(|(target_id, _, direction)| {
            let victim = self.players.get_mut(&target_id)?;
            Some(knock_back(target_id, victim, direction, now))
        });
        let punch =
            ServerMessage::Punch { user_id, facing_x: facing.x, facing_y: facing.y, hit };
        self.broadcast(&punch, None, now);
    }

    fn set_streaming(&mut self, user_id: Uuid, is_streaming: bool, now: Instant) {
        let Some(player) = self.players.get_mut(&user_id) else { return };
        // Aturdido no se puede activar: sería una forma de esquivar golpes.
        if player.is_streaming == is_streaming || (is_streaming && player.is_stunned(now)) {
            return;
        }
        player.is_streaming = is_streaming;
        self.broadcast(&ServerMessage::StreamState { user_id, is_streaming }, None, now);
    }

    /// Publica un mensaje en este hub. Si no se admite, solo se entera quien lo escribió.
    fn chat(&mut self, user_id: Uuid, text: &str, now: Instant) {
        let Some(player) = self.players.get_mut(&user_id) else { return };
        let text = match chat::clean(text) {
            Ok(Some(text)) => text,
            Ok(None) => return,
            Err(code) => return self.send_to(user_id, &ServerMessage::error(code)),
        };
        let elapsed = now.duration_since(player.last_chat);
        player.last_chat = now;
        player.chat_budget = (player.chat_budget + elapsed.div_duration_f32(CHAT_REFILL)).min(CHAT_BURST);
        if player.chat_budget < 1.0 {
            return self.send_to(user_id, &ServerMessage::error(ErrorCode::ChatTooFast));
        }
        player.chat_budget -= 1.0;
        self.broadcast(&ServerMessage::ChatMessage { user_id, text }, None, now);
    }

    fn set_afk(&mut self, user_id: Uuid, is_afk: bool, now: Instant) {
        let Some(player) = self.players.get_mut(&user_id) else { return };
        if player.is_afk == is_afk {
            return;
        }
        player.is_afk = is_afk;
        self.broadcast(&ServerMessage::AfkState { user_id, is_afk }, None, now);
    }
}

fn knock_back(user_id: Uuid, victim: &mut Player, direction: Vec2, now: Instant) -> PunchHit {
    let (direction, end) = if victim.seat.take().is_some() {
        // Sale volando por delante o por encima del respaldo, nunca a lo largo del sillón.
        let vertical = if direction.y >= 0.0 { 1.0 } else { -1.0 };
        let direction =
            Vec2::new(direction.x * 0.5, vertical).normalized().unwrap_or(Vec2::DOWN);
        (direction, world::resolve(victim.pos + direction * world::KNOCKBACK_DISTANCE))
    } else {
        (direction, world::sweep(victim.pos, victim.pos + direction * world::KNOCKBACK_DISTANCE))
    };
    victim.force_position(end);
    victim.stunned_until = Some(now + Duration::from_millis(world::STUN_MS));
    PunchHit {
        user_id,
        x: end.x,
        y: end.y,
        dir_x: direction.x,
        dir_y: direction.y,
        stun_ms: world::STUN_MS,
        epoch: victim.epoch,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Client {
        id: Uuid,
        conn: Uuid,
        rx: Outbox,
    }

    fn appearance() -> Appearance {
        serde_json::from_str(
            r##"{"hair_style":"short","hair_color":"#112233","skin_color":"#ffccaa","outfit_color":"#aa3322"}"##,
        )
        .unwrap()
    }

    fn user(name: &str) -> User {
        User { id: Uuid::new_v4(), username: name.into(), password_hash: String::new() }
    }

    fn join(hub: &Hub, user: &User, now: Instant) -> Client {
        let conn = Uuid::new_v4();
        let rx = hub.join(user, conn, appearance(), now).unwrap();
        Client { id: user.id, conn, rx }
    }

    /// Hub con dos jugadores colocados a mano: `a` mira hacia `b`, a su derecha.
    fn duel() -> (Hub, Client, Client, Instant) {
        let now = Instant::now();
        let hub = Hub::new("dedog".into(), None, true, now);
        let a = join(&hub, &user("a"), now);
        let b = join(&hub, &user("b"), now);
        place(&hub, &a, Vec2::new(300.0, 650.0), Vec2::new(1.0, 0.0));
        place(&hub, &b, Vec2::new(350.0, 650.0), Vec2::DOWN);
        (hub, a, b, now)
    }

    fn place(hub: &Hub, client: &Client, pos: Vec2, facing: Vec2) {
        let mut state = hub.lock();
        let player = state.players.get_mut(&client.id).unwrap();
        player.pos = pos;
        player.facing = facing;
    }

    fn view(hub: &Hub, client: &Client) -> PlayerView {
        hub.lock().players[&client.id].view(client.id)
    }

    fn send(hub: &Hub, client: &Client, message: ClientMessage, now: Instant) {
        hub.handle(client.id, client.conn, message, now);
    }

    fn drain(client: &mut Client) -> Vec<String> {
        std::iter::from_fn(|| client.rx.try_recv().ok()).map(|m| m.to_string()).collect()
    }

    #[test]
    fn punch_knocks_back_and_stuns() {
        let (hub, a, b, now) = duel();
        send(&hub, &a, ClientMessage::Punch, now);
        let hit = view(&hub, &b);
        assert!((hit.x - 460.0).abs() < 0.5, "x = {}", hit.x);

        // Aturdido no se mueve; pasado el mini-stun, sí.
        let step = |epoch| ClientMessage::Move {
            x: hit.x + 5.0,
            y: hit.y,
            facing_x: 1.0,
            facing_y: 0.0,
            epoch,
        };
        send(&hub, &b, step(hit.epoch), now + Duration::from_millis(200));
        assert_eq!(view(&hub, &b).x, hit.x);
        send(&hub, &b, step(hit.epoch), now + Duration::from_millis(310));
        assert_eq!(view(&hub, &b).x, hit.x + 5.0);
        // Un MOVE anterior al golpe se ignora.
        send(&hub, &b, step(hit.epoch - 1), now + Duration::from_millis(400));
        assert_eq!(view(&hub, &b).x, hit.x + 5.0);
    }

    #[test]
    fn punch_respects_cooldown_and_cone() {
        let (hub, a, b, now) = duel();
        send(&hub, &a, ClientMessage::Punch, now);
        place(&hub, &b, Vec2::new(350.0, 650.0), Vec2::DOWN);
        send(&hub, &a, ClientMessage::Punch, now + Duration::from_millis(590));
        assert_eq!(view(&hub, &b).x, 350.0, "golpeó durante el cooldown");
        send(&hub, &a, ClientMessage::Punch, now + Duration::from_millis(600));
        assert!(view(&hub, &b).x > 400.0);

        place(&hub, &a, Vec2::new(300.0, 650.0), Vec2::new(-1.0, 0.0));
        place(&hub, &b, Vec2::new(350.0, 650.0), Vec2::DOWN);
        send(&hub, &a, ClientMessage::Punch, now + Duration::from_secs(5));
        assert_eq!(view(&hub, &b).x, 350.0, "golpeó de espaldas");
    }

    #[test]
    fn punching_a_seated_player_throws_them_off_the_sofa() {
        // Desde delante, desde detrás y desde el costado del sillón.
        for attacker in [Vec2::new(480.0, 528.0), Vec2::new(480.0, 390.0), Vec2::new(396.0, 480.0)] {
            let (hub, a, b, now) = duel();
            place(&hub, &b, world::seat_exit(0), Vec2::DOWN);
            send(&hub, &b, ClientMessage::Sit { seat: 0 }, now);
            assert_eq!(view(&hub, &b).seat, Some(0));

            let aim = (world::SEATS[0] - attacker).normalized().unwrap();
            place(&hub, &a, attacker, aim);
            send(&hub, &a, ClientMessage::Punch, now);
            let hit = view(&hub, &b);
            assert_eq!(hit.seat, None, "no se levantó con golpe desde {attacker:?}");
            assert!(world::is_free(Vec2::new(hit.x, hit.y)));
        }
    }

    #[test]
    fn seats_hold_one_player_and_need_proximity() {
        let (hub, a, b, now) = duel();
        send(&hub, &a, ClientMessage::Sit { seat: 0 }, now);
        assert_eq!(view(&hub, &a).seat, None, "se sentó desde lejos");

        place(&hub, &a, world::seat_exit(0), Vec2::DOWN);
        place(&hub, &b, world::seat_exit(0), Vec2::DOWN);
        send(&hub, &a, ClientMessage::Sit { seat: 0 }, now);
        send(&hub, &b, ClientMessage::Sit { seat: 0 }, now);
        send(&hub, &b, ClientMessage::Sit { seat: 99 }, now);
        assert_eq!((view(&hub, &a).seat, view(&hub, &b).seat), (Some(0), None));

        send(&hub, &a, ClientMessage::Stand, now);
        send(&hub, &b, ClientMessage::Sit { seat: 0 }, now);
        assert_eq!((view(&hub, &a).seat, view(&hub, &b).seat), (None, Some(0)));
    }

    #[test]
    fn streaming_makes_player_immune_and_still() {
        let (hub, a, b, now) = duel();
        send(&hub, &b, ClientMessage::StreamState { is_streaming: true }, now);
        send(&hub, &a, ClientMessage::Punch, now);
        let later = now + Duration::from_secs(1);
        let step =
            ClientMessage::Move { x: 360.0, y: 650.0, facing_x: 1.0, facing_y: 0.0, epoch: 0 };
        send(&hub, &b, step, later);
        assert_eq!(view(&hub, &b).x, 350.0);

        send(&hub, &b, ClientMessage::StreamState { is_streaming: false }, later);
        send(&hub, &a, ClientMessage::Punch, later);
        assert!(view(&hub, &b).x > 400.0);
    }

    #[test]
    fn leaving_while_streaming_ends_the_stream_first() {
        let (hub, mut a, b, now) = duel();
        send(&hub, &b, ClientMessage::StreamState { is_streaming: true }, now);
        drain(&mut a);
        hub.leave(b.id, b.conn, now);
        let messages = drain(&mut a);
        assert_eq!(messages.len(), 2, "{messages:?}");
        assert!(messages[0].contains("STREAM_STATE") && messages[0].contains("false"));
        assert!(messages[1].contains("LEAVE"));
    }

    fn say(text: &str) -> ClientMessage {
        ClientMessage::ChatMessage { text: text.into() }
    }

    #[test]
    fn chat_reaches_everyone_in_the_hub_as_plain_text() {
        let (hub, mut a, mut b, now) = duel();
        let elsewhere = Hub::new("otro".into(), None, true, now);
        let mut outsider = join(&elsewhere, &user("c"), now);
        for client in [&mut a, &mut b, &mut outsider] {
            drain(client);
        }

        send(&hub, &a, say("  <b>hola</b>\n\u{202e} "), now);
        let expected =
            format!(r#"{{"type":"CHAT_MESSAGE","user_id":"{}","text":"<b>hola</b>"}}"#, a.id);
        assert_eq!(drain(&mut a), [expected.clone()]);
        assert_eq!(drain(&mut b), [expected]);
        assert!(drain(&mut outsider).is_empty());

        // Vacío no molesta a nadie; demasiado largo solo avisa a quien lo escribió.
        send(&hub, &a, say(" \n "), now);
        send(&hub, &a, say(&"a".repeat(chat::MAX_CHARS + 1)), now);
        let notices = drain(&mut a);
        assert!(notices.len() == 1 && notices[0].contains("CHAT_TOO_LONG"), "{notices:?}");
        assert!(drain(&mut b).is_empty());
    }

    #[test]
    fn chat_allows_a_burst_and_then_slows_down() {
        let (hub, mut a, mut b, now) = duel();
        drain(&mut a);
        drain(&mut b);
        for i in 0..8 {
            send(&hub, &a, say(&format!("mensaje {i}")), now);
        }
        assert_eq!(drain(&mut b).len(), CHAT_BURST as usize);
        let rejected = drain(&mut a).iter().filter(|m| m.contains("CHAT_TOO_FAST")).count();
        assert_eq!(rejected, 3);

        // El límite es de cada uno, y se recupera con el tiempo.
        send(&hub, &b, say("yo sí puedo"), now);
        assert_eq!(drain(&mut a).len(), 1);
        send(&hub, &a, say("aún no"), now + CHAT_REFILL / 2);
        send(&hub, &a, say("ahora"), now + CHAT_REFILL + Duration::from_millis(1));
        let heard = drain(&mut b);
        assert!(heard.len() == 2 && heard[1].contains("ahora"), "{heard:?}");
    }

    #[test]
    fn afk_is_shared_once_and_seen_by_newcomers() {
        let (hub, mut a, mut b, now) = duel();
        drain(&mut a);
        drain(&mut b);
        let afk = |is_afk| ClientMessage::AfkState { is_afk };
        send(&hub, &b, afk(true), now);
        send(&hub, &b, afk(true), now);
        let expected = format!(r#"{{"type":"AFK_STATE","user_id":"{}","is_afk":true}}"#, b.id);
        assert_eq!(drain(&mut a), [expected]);

        // Un golpe lo mueve, pero no lo despierta: eso solo lo hace su propia actividad.
        send(&hub, &a, ClientMessage::Punch, now);
        assert!(view(&hub, &b).x > 400.0 && view(&hub, &b).is_afk);
        let mut late = join(&hub, &user("c"), now);
        assert_eq!(drain(&mut late)[0].matches(r#""is_afk":true"#).count(), 1);

        drain(&mut a);
        send(&hub, &b, afk(false), now);
        assert!(drain(&mut a)[0].contains(r#""is_afk":false"#));
        assert!(!view(&hub, &b).is_afk);
    }

    #[test]
    fn teleports_are_limited_and_corrected() {
        let (hub, mut a, _b, now) = duel();
        drain(&mut a);
        let jump =
            ClientMessage::Move { x: 1100.0, y: 650.0, facing_x: 1.0, facing_y: 0.0, epoch: 0 };
        send(&hub, &a, jump, now + Duration::from_millis(100));
        assert!(view(&hub, &a).x <= 300.0 + MOVE_BURST + 0.1);
        assert!(drain(&mut a).iter().any(|m| m.contains("CORRECT")));
    }

    #[test]
    fn hub_is_limited_to_ten_and_reconnecting_reuses_the_slot() {
        let now = Instant::now();
        let hub = Hub::new("dedog".into(), None, true, now);
        let users: Vec<User> = (0..10).map(|i| user(&format!("u{i}"))).collect();
        let clients: Vec<Client> = users.iter().map(|u| join(&hub, u, now)).collect();
        let eleventh = hub.join(&user("extra"), Uuid::new_v4(), appearance(), now);
        assert_eq!(eleventh.err(), Some(ErrorCode::HubFull));

        let _again = join(&hub, &users[0], now);
        assert_eq!(hub.player_count(), 10);
        // La desconexión tardía de la ventana vieja no expulsa a la nueva.
        hub.leave(clients[0].id, clients[0].conn, now);
        assert_eq!(hub.player_count(), 10);
    }

    #[test]
    fn empty_hubs_expire_only_after_the_ttl() {
        let ttl = Duration::from_secs(300);
        let now = Instant::now();
        let hub = Hub::new("dedog".into(), None, true, now);
        let a = join(&hub, &user("a"), now);
        let later = now + Duration::from_secs(1000);
        assert!(!hub.close_if_idle(later, ttl), "se cerró con gente dentro");

        hub.leave(a.id, a.conn, later);
        assert!(!hub.close_if_idle(later + Duration::from_secs(299), ttl));
        assert!(hub.close_if_idle(later + ttl, ttl));
        let late = hub.join(&user("b"), Uuid::new_v4(), appearance(), later + ttl);
        assert_eq!(late.err(), Some(ErrorCode::HubNotFound));
    }
}
