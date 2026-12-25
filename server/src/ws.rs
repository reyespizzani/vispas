//! Conexión en tiempo real: `GET /ws?hub=<name>&token=<token>&password=<opcional>`.
//!
//! Los rechazos se envían como `ERROR` por el propio socket y luego se cierra,
//! porque los navegadores no dejan leer el cuerpo de un handshake fallido.

use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    response::Response,
};
use serde::Deserialize;
use tokio::time::{interval, timeout};
use uuid::Uuid;

use crate::{
    auth,
    error::ErrorCode,
    hub::{Hub, Outbox},
    protocol::{ClientMessage, ServerMessage},
    users::User,
    AppState,
};

const MAX_MESSAGE_BYTES: usize = 4 * 1024;
const JOIN_TIMEOUT: Duration = Duration::from_secs(10);
const SEND_TIMEOUT: Duration = Duration::from_secs(10);
const PING_EVERY: Duration = Duration::from_secs(15);
/// Sin noticias (ni siquiera un pong) durante este tiempo, la conexión está muerta.
const SILENCE_LIMIT: Duration = Duration::from_secs(40);

#[derive(Deserialize)]
pub struct ConnectQuery {
    #[serde(default)]
    hub: String,
    #[serde(default)]
    token: String,
    password: Option<String>,
}

pub async fn connect(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
    Query(query): Query<ConnectQuery>,
) -> Response {
    ws.max_message_size(MAX_MESSAGE_BYTES).on_upgrade(move |mut socket| async move {
        if let Err(code) = run(&mut socket, &state, query).await {
            let _ = send(&mut socket, ServerMessage::error(code).to_json().into()).await;
        }
        let _ = timeout(SEND_TIMEOUT, socket.send(Message::Close(None))).await;
    })
}

async fn run(socket: &mut WebSocket, state: &AppState, query: ConnectQuery) -> Result<(), ErrorCode> {
    let (user, hub) = authorize(state, query).await?;
    let Some(appearance) = wait_for_join(socket).await? else {
        return Ok(()); // Se fue antes de entrar.
    };

    let conn_id = Uuid::new_v4();
    let outbox = hub.join(&user, conn_id, appearance, Instant::now())?;
    pump(socket, &hub, &user, conn_id, outbox).await;
    hub.leave(user.id, conn_id, Instant::now());
    Ok(())
}

async fn authorize(state: &AppState, query: ConnectQuery) -> Result<(User, Arc<Hub>), ErrorCode> {
    let user = state.authenticate(&query.token).await?;
    let hub = state.hubs.find(&query.hub).ok_or(ErrorCode::HubNotFound)?;
    if let Some(hash) = &hub.password_hash {
        let password =
            query.password.filter(|p| !p.is_empty()).ok_or(ErrorCode::HubPasswordRequired)?;
        if !auth::verify_password(password, hash.clone()).await {
            return Err(ErrorCode::HubPasswordInvalid);
        }
    }
    hub.check_capacity(user.id)?;
    Ok((user, hub))
}

async fn wait_for_join(
    socket: &mut WebSocket,
) -> Result<Option<crate::protocol::Appearance>, ErrorCode> {
    let first = timeout(JOIN_TIMEOUT, async {
        loop {
            match socket.recv().await {
                Some(Ok(Message::Text(text))) => return Some(text),
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => continue,
                _ => return None,
            }
        }
    })
    .await
    .map_err(|_| ErrorCode::BadMessage)?;

    let Some(text) = first else { return Ok(None) };
    match serde_json::from_str(&text) {
        Ok(ClientMessage::Join { appearance }) => Ok(Some(appearance)),
        _ => Err(ErrorCode::BadMessage),
    }
}

/// Mueve mensajes entre el socket y el hub hasta que uno de los dos termina.
async fn pump(socket: &mut WebSocket, hub: &Hub, user: &User, conn_id: Uuid, mut outbox: Outbox) {
    let mut ping = interval(PING_EVERY);
    let mut last_seen = Instant::now();
    loop {
        tokio::select! {
            outgoing = outbox.recv() => {
                // `None`: el hub nos sacó (otra ventana, o cola llena).
                let Some(json) = outgoing else { return };
                if send(socket, Message::Text(json)).await.is_err() {
                    return;
                }
            }
            incoming = socket.recv() => {
                last_seen = Instant::now();
                match incoming {
                    Some(Ok(Message::Text(text))) => match serde_json::from_str(&text) {
                        Ok(message) => hub.handle(user.id, conn_id, message, last_seen),
                        Err(_) => {
                            let error = ServerMessage::error(ErrorCode::BadMessage).to_json();
                            if send(socket, error.into()).await.is_err() {
                                return;
                            }
                        }
                    },
                    Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                    Some(Ok(_)) => {}
                }
            }
            _ = ping.tick() => {
                if last_seen.elapsed() > SILENCE_LIMIT
                    || send(socket, Message::Ping(Default::default())).await.is_err()
                {
                    return;
                }
            }
        }
    }
}

async fn send(socket: &mut WebSocket, message: Message) -> Result<(), ()> {
    match timeout(SEND_TIMEOUT, socket.send(message)).await {
        Ok(Ok(())) => Ok(()),
        _ => Err(()),
    }
}
