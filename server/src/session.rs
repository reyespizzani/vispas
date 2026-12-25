//! Sesiones firmadas: el token lleva el id del usuario y su caducidad, así que no hay
//! nada que guardar y siguen valiendo tras un reinicio mientras no cambie el secreto.

use std::time::{SystemTime, UNIX_EPOCH};

use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::ErrorCode;

const SESSION_TTL_SECS: u64 = 90 * 24 * 60 * 60;
/// Un secreto más corto se podría adivinar por fuerza bruta y permitiría falsificar sesiones.
const MIN_SECRET_BYTES: usize = 32;

pub struct Sessions {
    signing_key: EncodingKey,
    checking_key: DecodingKey,
}

#[derive(Serialize, Deserialize)]
struct Claims {
    sub: Uuid,
    exp: u64,
}

impl Sessions {
    /// Usa `SESSION_SECRET`. Si falta, inventa uno que dura hasta apagar el servidor.
    pub fn from_env() -> Result<Self, String> {
        match std::env::var("SESSION_SECRET").ok().filter(|secret| !secret.trim().is_empty()) {
            Some(secret) => Self::new(&secret),
            None => {
                eprintln!("Falta SESSION_SECRET: las sesiones se cerrarán al reiniciar el servidor.");
                Self::new(&format!("{}{}", Uuid::new_v4(), Uuid::new_v4()))
            }
        }
    }

    fn new(secret: &str) -> Result<Self, String> {
        if secret.len() < MIN_SECRET_BYTES {
            return Err(format!("SESSION_SECRET debe tener al menos {MIN_SECRET_BYTES} caracteres."));
        }
        let invalid = |_| "SESSION_SECRET no es válido.".to_owned();
        Ok(Self {
            signing_key: EncodingKey::from_secret(secret.as_bytes()).map_err(invalid)?,
            checking_key: DecodingKey::from_secret(secret.as_bytes()).map_err(invalid)?,
        })
    }

    pub fn open(&self, user_id: Uuid) -> Result<String, ErrorCode> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| ErrorCode::Internal)?
            .as_secs();
        self.sign(&Claims { sub: user_id, exp: now + SESSION_TTL_SECS })
    }

    fn sign(&self, claims: &Claims) -> Result<String, ErrorCode> {
        encode(&Header::default(), claims, &self.signing_key).map_err(|_| ErrorCode::Internal)
    }

    /// Id del usuario si el token es auténtico y no ha caducado.
    pub fn verify(&self, token: &str) -> Result<Uuid, ErrorCode> {
        decode::<Claims>(token, &self.checking_key, &Validation::new(Algorithm::HS256))
            .map(|token| token.claims.sub)
            .map_err(|_| ErrorCode::Unauthorized)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECRET: &str = "un-secreto-de-prueba-suficientemente-largo";

    #[test]
    fn tokens_outlive_a_restart_but_not_a_secret_change() {
        let id = Uuid::new_v4();
        let token = Sessions::new(SECRET).unwrap().open(id).unwrap();
        assert_eq!(Sessions::new(SECRET).unwrap().verify(&token), Ok(id));

        let other = Sessions::new(&SECRET.to_uppercase()).unwrap();
        assert_eq!(other.verify(&token), Err(ErrorCode::Unauthorized));
    }

    #[test]
    fn rejects_expired_and_forged_tokens() {
        let sessions = Sessions::new(SECRET).unwrap();
        let expired = sessions.sign(&Claims { sub: Uuid::new_v4(), exp: 1_000 }).unwrap();
        assert_eq!(sessions.verify(&expired), Err(ErrorCode::Unauthorized));

        // {"alg":"none"} con un contenido válido y sin firma.
        let valid = sessions.open(Uuid::new_v4()).unwrap();
        let payload = valid.split('.').nth(1).unwrap();
        let unsigned = format!("eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.{payload}.");
        assert_eq!(sessions.verify(&unsigned), Err(ErrorCode::Unauthorized));
        assert_eq!(sessions.verify(""), Err(ErrorCode::Unauthorized));
    }

    #[test]
    fn rejects_short_secrets() {
        assert!(Sessions::new("corto").is_err());
    }
}
