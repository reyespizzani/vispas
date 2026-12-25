//! Qué páginas pueden llamar a la API desde un navegador o un WebView.

use std::time::Duration;

use axum::http::{
    header::{AUTHORIZATION, CONTENT_TYPE},
    HeaderValue, Method,
};
use tower_http::cors::{AllowOrigin, CorsLayer};

/// Origen de la app instalada: el primero en macOS y el segundo en Windows.
const APP_ORIGINS: [&str; 2] = ["tauri://localhost", "http://tauri.localhost"];

/// `ALLOWED_ORIGINS` es una lista separada por comas. Si falta, se admiten la app y
/// cualquier puerto de esta máquina, que es lo que usa `tauri dev`.
pub fn layer() -> Result<CorsLayer, String> {
    let list = std::env::var("ALLOWED_ORIGINS").unwrap_or_default();
    Ok(CorsLayer::new()
        .allow_origin(allowed_origins(&list)?)
        .allow_methods([Method::GET, Method::POST])
        .allow_headers([AUTHORIZATION, CONTENT_TYPE])
        .max_age(Duration::from_secs(60 * 60)))
}

fn allowed_origins(list: &str) -> Result<AllowOrigin, String> {
    let origins = parse(list)?;
    Ok(if origins.is_empty() {
        AllowOrigin::predicate(|origin, _| origin.to_str().is_ok_and(is_local))
    } else {
        AllowOrigin::list(origins)
    })
}

fn parse(list: &str) -> Result<Vec<HeaderValue>, String> {
    list.split(',')
        .map(str::trim)
        .filter(|origin| !origin.is_empty())
        .map(|origin| {
            // El navegador envía `esquema://host[:puerto]`; con una barra final no coincidiría.
            let host = origin.split_once("://").map(|(_, host)| host);
            match host {
                Some(host) if !host.is_empty() && !host.contains(['/', '*']) => origin.parse().ok(),
                _ => None,
            }
            .ok_or_else(|| format!("ALLOWED_ORIGINS contiene un origen no válido: {origin}"))
        })
        .collect()
}

fn is_local(origin: &str) -> bool {
    let is_loopback = || {
        let host = origin.strip_prefix("http://")?;
        let (name, port) = host.split_once(':').unwrap_or((host, "80"));
        Some(matches!(name, "localhost" | "127.0.0.1") && port.parse::<u16>().is_ok())
    };
    APP_ORIGINS.contains(&origin) || is_loopback().unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn by_default_only_the_app_and_this_machine() {
        for origin in ["tauri://localhost", "http://tauri.localhost", "http://127.0.0.1:1430", "http://localhost"] {
            assert!(is_local(origin), "{origin}");
        }
        for origin in ["https://ejemplo.com", "http://localhost.ejemplo.com", "http://localhost:1@x", "null"] {
            assert!(!is_local(origin), "{origin}");
        }
    }

    #[test]
    fn parses_the_list_and_rejects_typos() {
        assert_eq!(parse(" tauri://localhost, https://a.com ,").unwrap(), ["tauri://localhost", "https://a.com"]);
        assert!(parse("").unwrap().is_empty());
        for bad in ["https://a.com/", "a.com", "*", "https://*"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
