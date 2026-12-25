//! Códigos de error compartidos por la API HTTP y el WebSocket.

use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    InvalidUsername,
    InvalidPassword,
    UsernameTaken,
    BadCredentials,
    Unauthorized,
    InvalidHubName,
    HubNameTaken,
    HubNotFound,
    HubFull,
    HubPasswordRequired,
    HubPasswordInvalid,
    NotInHub,
    LivekitNotConfigured,
    BadMessage,
    ChatTooLong,
    ChatTooFast,
    SessionReplaced,
    Internal,
}

impl ErrorCode {
    pub fn message(self) -> &'static str {
        match self {
            Self::InvalidUsername => {
                "El usuario debe tener entre 2 y 20 letras, números, guiones o guiones bajos."
            }
            Self::InvalidPassword => "La contraseña no puede estar vacía ni pasar de 128 caracteres.",
            Self::UsernameTaken => "Ese nombre de usuario ya está en uso.",
            Self::BadCredentials => "Usuario o contraseña incorrectos.",
            Self::Unauthorized => "Tu sesión no es válida. Vuelve a iniciar sesión.",
            Self::InvalidHubName => {
                "El nombre del hub debe tener entre 2 y 24 letras, números, espacios o guiones."
            }
            Self::HubNameTaken => "Ya existe un hub con ese nombre.",
            Self::HubNotFound => "Ese hub no existe o ya se cerró.",
            Self::HubFull => "El hub está lleno (10/10).",
            Self::HubPasswordRequired => "Este hub necesita contraseña.",
            Self::HubPasswordInvalid => "La contraseña del hub no es correcta.",
            Self::NotInHub => "Entra al hub antes de conectar la voz.",
            Self::LivekitNotConfigured => "Voz/pantalla desactivada en este servidor.",
            Self::BadMessage => "El servidor no entendió el mensaje.",
            Self::ChatTooLong => "El mensaje no puede pasar de 240 caracteres.",
            Self::ChatTooFast => "Vas muy rápido. Espera un momento y vuelve a enviarlo.",
            Self::SessionReplaced => "Entraste a este hub desde otra ventana.",
            Self::Internal => "Error interno del servidor.",
        }
    }

    fn status(self) -> StatusCode {
        match self {
            Self::InvalidUsername
            | Self::InvalidPassword
            | Self::InvalidHubName
            | Self::BadMessage
            | Self::ChatTooLong => StatusCode::BAD_REQUEST,
            Self::ChatTooFast => StatusCode::TOO_MANY_REQUESTS,
            Self::BadCredentials
            | Self::Unauthorized
            | Self::HubPasswordRequired
            | Self::HubPasswordInvalid => StatusCode::UNAUTHORIZED,
            Self::NotInHub => StatusCode::FORBIDDEN,
            Self::LivekitNotConfigured => StatusCode::SERVICE_UNAVAILABLE,
            Self::HubNotFound => StatusCode::NOT_FOUND,
            Self::UsernameTaken | Self::HubNameTaken | Self::HubFull | Self::SessionReplaced => {
                StatusCode::CONFLICT
            }
            Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

impl IntoResponse for ErrorCode {
    fn into_response(self) -> Response {
        #[derive(Serialize)]
        struct Body {
            code: ErrorCode,
            message: &'static str,
        }
        (self.status(), Json(Body { code: self, message: self.message() })).into_response()
    }
}
