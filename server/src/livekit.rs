//! Tokens de acceso a LiveKit. El secreto no sale de este módulo: el cliente solo
//! recibe la URL del proyecto y un JWT que vale para una sala y un jugador.

use std::time::{SystemTime, UNIX_EPOCH};

use jsonwebtoken::{encode, EncodingKey, Header};
use serde::Serialize;

use crate::{error::ErrorCode, users::User};

/// Solo limita cuánto tiempo sirve para *conectarse*; una vez dentro, LiveKit lo renueva.
const TOKEN_TTL_SECS: u64 = 10 * 60;

pub struct LiveKit {
    url: String,
    api_key: String,
    signing_key: EncodingKey,
}

#[derive(Serialize)]
pub struct Access {
    url: String,
    token: String,
    room: String,
}

#[derive(Serialize)]
struct Claims<'a> {
    iss: &'a str,
    sub: String,
    name: &'a str,
    nbf: u64,
    exp: u64,
    video: VideoGrant<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VideoGrant<'a> {
    room: &'a str,
    room_join: bool,
    can_publish: bool,
    can_subscribe: bool,
    can_publish_data: bool,
}

impl LiveKit {
    /// `None` si falta alguna variable: el servidor funciona sin voz ni pantalla.
    pub fn from_env() -> Option<Self> {
        let var = |name| std::env::var(name).ok().filter(|value| !value.trim().is_empty());
        Self::new(var("LIVEKIT_URL")?, var("LIVEKIT_API_KEY")?, &var("LIVEKIT_API_SECRET")?)
    }

    fn new(url: String, api_key: String, secret: &str) -> Option<Self> {
        let signing_key = EncodingKey::from_secret(secret.as_bytes()).ok()?;
        Some(Self { url, api_key, signing_key })
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn access(&self, user: &User, room: String) -> Result<Access, ErrorCode> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| ErrorCode::Internal)?
            .as_secs();
        let claims = Claims {
            iss: &self.api_key,
            sub: user.id.to_string(),
            name: &user.username,
            nbf: now.saturating_sub(10), // Tolera relojes algo desfasados.
            exp: now + TOKEN_TTL_SECS,
            video: VideoGrant {
                room: &room,
                room_join: true,
                can_publish: true,
                can_subscribe: true,
                can_publish_data: false,
            },
        };
        let token = encode(&Header::default(), &claims, &self.signing_key)
            .map_err(|_| ErrorCode::Internal)?;
        Ok(Access { url: self.url.clone(), token, room })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
    use serde_json::{json, Value};
    use uuid::Uuid;

    #[test]
    fn token_grants_one_room_to_one_player() {
        let livekit = LiveKit::new("wss://ejemplo".into(), "clave".into(), "secreto").unwrap();
        let user =
            User { id: Uuid::new_v4(), username: "Ana".into(), password_hash: String::new() };
        let access = livekit.access(&user, "dedog".into()).unwrap();

        let decoded = decode::<Value>(
            &access.token,
            &DecodingKey::from_secret(b"secreto").unwrap(),
            &Validation::new(Algorithm::HS256),
        )
        .unwrap();
        let claims = decoded.claims;
        assert_eq!(claims["iss"], "clave");
        assert_eq!(claims["sub"], user.id.to_string());
        assert_eq!(claims["name"], "Ana");
        assert_eq!(
            claims["video"],
            json!({
                "room": "dedog", "roomJoin": true, "canPublish": true,
                "canSubscribe": true, "canPublishData": false,
            })
        );
        let wire = serde_json::to_string(&access).unwrap();
        assert!(!wire.contains("secreto"));
    }
}
