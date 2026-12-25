//! Rutas HTTP: cuentas y directorio de hubs.

use std::{sync::Arc, time::Instant};

use axum::{
    extract::{FromRequestParts, Query, State},
    http::{header::AUTHORIZATION, request::Parts, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    auth, error::ErrorCode, hub::Hub, livekit::Access, registry::HubSummary, users::User, AppState,
};

#[derive(Deserialize)]
pub struct Credentials {
    username: String,
    password: String,
}

#[derive(Serialize)]
pub struct Session {
    user_id: Uuid,
    username: String,
    token: String,
}

#[derive(Serialize)]
pub struct Profile {
    user_id: Uuid,
    username: String,
}

#[derive(Deserialize)]
pub struct SearchQuery {
    #[serde(default)]
    q: String,
}

#[derive(Deserialize)]
pub struct NewHub {
    name: String,
    password: Option<String>,
    #[serde(default = "default_public")]
    is_public: bool,
}

#[derive(Deserialize)]
pub struct TokenRequest {
    hub: String,
}

fn default_public() -> bool {
    true
}

/// Usuario autenticado con `Authorization: Bearer <token>`.
pub struct AuthUser(pub User);

impl FromRequestParts<Arc<AppState>> for AuthUser {
    type Rejection = ErrorCode;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AppState>,
    ) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .ok_or(ErrorCode::Unauthorized)?;
        state.authenticate(token).await.map(AuthUser)
    }
}

pub async fn register(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Credentials>,
) -> Result<(StatusCode, Json<Session>), ErrorCode> {
    let username = body.username.trim();
    if !valid_name(username, 2..=20, "_-") {
        return Err(ErrorCode::InvalidUsername);
    }
    auth::validate_password(&body.password)?;
    // Evita gastar un hash si ya existe; `create` vuelve a comprobarlo de forma atómica.
    if state.users.find_by_name(username).await?.is_some() {
        return Err(ErrorCode::UsernameTaken);
    }
    let hash = auth::hash_password(body.password).await?;
    let user = state.users.create(username, hash).await?;
    Ok((StatusCode::CREATED, Json(open_session(&state, user)?)))
}

pub async fn login(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Credentials>,
) -> Result<Json<Session>, ErrorCode> {
    let user = state
        .users
        .find_by_name(body.username.trim())
        .await?
        .ok_or(ErrorCode::BadCredentials)?;
    if !auth::verify_password(body.password, user.password_hash.clone()).await {
        return Err(ErrorCode::BadCredentials);
    }
    Ok(Json(open_session(&state, user)?))
}

fn open_session(state: &AppState, user: User) -> Result<Session, ErrorCode> {
    let token = state.sessions.open(user.id)?;
    Ok(Session { user_id: user.id, username: user.username, token })
}

/// Permite al cliente comprobar al arrancar si su token guardado sigue vigente.
pub async fn me(AuthUser(user): AuthUser) -> Json<Profile> {
    Json(Profile { user_id: user.id, username: user.username })
}

pub async fn list_hubs(
    State(state): State<Arc<AppState>>,
    Query(query): Query<SearchQuery>,
) -> Json<Vec<HubSummary>> {
    Json(state.hubs.search(&query.q))
}

pub async fn create_hub(
    State(state): State<Arc<AppState>>,
    _user: AuthUser,
    Json(body): Json<NewHub>,
) -> Result<(StatusCode, Json<HubSummary>), ErrorCode> {
    let name = body.name.trim();
    if !valid_name(name, 2..=24, "_- ") {
        return Err(ErrorCode::InvalidHubName);
    }
    let password_hash = match body.password.filter(|p| !p.is_empty()) {
        Some(password) => {
            auth::validate_password(&password)?;
            Some(auth::hash_password(password).await?)
        }
        None => None,
    };
    let hub = Hub::new(name.to_owned(), password_hash, body.is_public, Instant::now());
    let hub = state.hubs.create(hub)?;
    Ok((StatusCode::CREATED, Json(HubSummary::from(hub.as_ref()))))
}

/// Credenciales de voz y pantalla para el hub en el que el jugador ya está.
///
/// Exigir que esté dentro reutiliza lo que validó el WebSocket: contraseña y aforo.
pub async fn livekit_token(
    State(state): State<Arc<AppState>>,
    AuthUser(user): AuthUser,
    Json(body): Json<TokenRequest>,
) -> Result<Json<Access>, ErrorCode> {
    let livekit = state.livekit.as_ref().ok_or(ErrorCode::LivekitNotConfigured)?;
    let hub = state.hubs.find(&body.hub).ok_or(ErrorCode::HubNotFound)?;
    if !hub.has_player(user.id) {
        return Err(ErrorCode::NotInHub);
    }
    Ok(Json(livekit.access(&user, hub.key())?))
}

fn valid_name(name: &str, length: std::ops::RangeInclusive<usize>, symbols: &str) -> bool {
    length.contains(&name.chars().count())
        && name.chars().all(|c| c.is_alphanumeric() || symbols.contains(c))
}
