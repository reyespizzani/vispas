//! Hash de contraseñas con Argon2, fuera del runtime async porque es costoso en CPU.

use argon2::{Argon2, PasswordHasher, PasswordVerifier};
use tokio::sync::Semaphore;

use crate::error::ErrorCode;

pub const MAX_PASSWORD_LEN: usize = 128;

/// Cada hash ocupa ~19 MB: sin límite, unos pocos logins a la vez agotarían la memoria
/// de un servidor pequeño. Los demás esperan su turno.
static HASHING: Semaphore = Semaphore::const_new(4);

pub fn validate_password(password: &str) -> Result<(), ErrorCode> {
    if password.trim().is_empty() || password.len() > MAX_PASSWORD_LEN {
        return Err(ErrorCode::InvalidPassword);
    }
    Ok(())
}

pub async fn hash_password(password: String) -> Result<String, ErrorCode> {
    let _turn = HASHING.acquire().await.map_err(|_| ErrorCode::Internal)?;
    tokio::task::spawn_blocking(move || {
        Argon2::default().hash_password(password.as_bytes()).map(|hash| hash.to_string())
    })
    .await
    .map_err(|_| ErrorCode::Internal)?
    .map_err(|_| ErrorCode::Internal)
}

pub async fn verify_password(password: String, hash: String) -> bool {
    if password.len() > MAX_PASSWORD_LEN {
        return false;
    }
    let Ok(_turn) = HASHING.acquire().await else { return false };
    tokio::task::spawn_blocking(move || {
        Argon2::default().verify_password(password.as_bytes(), hash.as_str()).is_ok()
    })
    .await
    .unwrap_or(false)
}
