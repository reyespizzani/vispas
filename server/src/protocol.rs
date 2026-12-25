//! Mensajes JSON del WebSocket. Todos llevan un campo `type` en SCREAMING_SNAKE_CASE.
//!
//! `epoch`: el servidor lo incrementa cada vez que *impone* una posición (golpe,
//! sentarse, corrección...). El cliente lo devuelve en cada `MOVE`, y los `MOVE`
//! con un epoch viejo se descartan: ya iban en camino cuando la posición cambió.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{error::ErrorCode, world::WorldLayout};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HairStyle {
    Short,
    Long,
    Curly,
    Bun,
}

/// Color `#RRGGBB`, validado al deserializar.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct HexColor(String);

impl TryFrom<String> for HexColor {
    type Error = &'static str;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        let valid = value
            .strip_prefix('#')
            .is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()));
        valid.then_some(Self(value)).ok_or("se esperaba un color #RRGGBB")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Appearance {
    pub hair_style: HairStyle,
    pub hair_color: HexColor,
    pub skin_color: HexColor,
    pub outfit_color: HexColor,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ClientMessage {
    /// Primer mensaje obligatorio tras conectar.
    Join { appearance: Appearance },
    Move { x: f32, y: f32, facing_x: f32, facing_y: f32, epoch: u32 },
    Sit { seat: usize },
    Stand,
    Punch,
    StreamState { is_streaming: bool },
    ChatMessage { text: String },
    /// Lo decide el cliente, que es quien ve si hay actividad.
    AfkState { is_afk: bool },
}

#[derive(Debug, Clone, Serialize)]
pub struct PlayerView {
    pub user_id: Uuid,
    pub username: String,
    pub appearance: Appearance,
    pub x: f32,
    pub y: f32,
    pub facing_x: f32,
    pub facing_y: f32,
    pub seat: Option<usize>,
    pub is_streaming: bool,
    pub is_afk: bool,
    pub epoch: u32,
}

#[derive(Debug, Serialize)]
pub struct HubView {
    pub name: String,
    pub max_users: usize,
}

/// Resultado de un golpe que conectó. `x`/`y` es donde termina el jugador golpeado.
#[derive(Debug, Serialize)]
pub struct PunchHit {
    pub user_id: Uuid,
    pub x: f32,
    pub y: f32,
    pub dir_x: f32,
    pub dir_y: f32,
    pub stun_ms: u64,
    pub epoch: u32,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ServerMessage {
    /// Solo para quien entra: estado completo de la sala.
    Welcome { self_id: Uuid, hub: HubView, world: WorldLayout, players: Vec<PlayerView> },
    Join { player: PlayerView },
    Leave { user_id: Uuid },
    Move { user_id: Uuid, x: f32, y: f32, facing_x: f32, facing_y: f32 },
    Sit { user_id: Uuid, seat: usize, x: f32, y: f32, epoch: u32 },
    Stand { user_id: Uuid, x: f32, y: f32, epoch: u32 },
    Punch { user_id: Uuid, facing_x: f32, facing_y: f32, hit: Option<PunchHit> },
    StreamState { user_id: Uuid, is_streaming: bool },
    /// También para quien lo escribió: así todos ven los mensajes en el mismo orden.
    ChatMessage { user_id: Uuid, text: String },
    AfkState { user_id: Uuid, is_afk: bool },
    /// Solo para quien se movió: el servidor no aceptó su posición.
    Correct { x: f32, y: f32, epoch: u32 },
    Error { code: ErrorCode, message: &'static str },
}

impl ServerMessage {
    pub fn error(code: ErrorCode) -> Self {
        Self::Error { code, message: code.message() }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).expect("los mensajes del servidor siempre son serializables")
    }
}
