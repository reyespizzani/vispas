mod api;
mod auth;
mod chat;
mod cors;
mod error;
mod hub;
mod livekit;
mod protocol;
mod registry;
mod session;
mod users;
mod world;
mod ws;

use std::{
    error::Error,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant},
};

use axum::{
    routing::{get, post},
    Router,
};
use error::ErrorCode;
use livekit::LiveKit;
use registry::HubRegistry;
use session::Sessions;
use users::{User, UserStore};

const DEFAULT_HOST: IpAddr = IpAddr::V4(Ipv4Addr::LOCALHOST);
const DEFAULT_PORT: u16 = 3001;
const DEFAULT_DB_PATH: &str = "./data/vispas.db";
const EMPTY_HUB_TTL_SECS: u64 = 5 * 60;

pub struct AppState {
    users: UserStore,
    sessions: Sessions,
    hubs: HubRegistry,
    /// `None` si no hay credenciales: la sala funciona, pero sin voz ni pantalla.
    livekit: Option<LiveKit>,
}

impl AppState {
    /// Usuario de un token de sesión. Se consulta la base de datos para que una cuenta
    /// borrada deje de valer aunque su token no haya caducado.
    async fn authenticate(&self, token: &str) -> Result<User, ErrorCode> {
        let id = self.sessions.verify(token)?;
        self.users.find_by_id(id).await?.ok_or(ErrorCode::Unauthorized)
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    load_dotenv();
    let addr = SocketAddr::new(env_or("HOST", DEFAULT_HOST), env_or("PORT", DEFAULT_PORT));
    let db_path: PathBuf = env_or("DB_PATH", DEFAULT_DB_PATH.into());
    let hub_ttl = Duration::from_secs(env_or("HUB_TTL_SECS", EMPTY_HUB_TTL_SECS));

    let livekit = LiveKit::from_env();
    match &livekit {
        Some(livekit) => println!("Voz y pantalla: LiveKit en {}", livekit.url()),
        None => println!("Voz y pantalla desactivadas: faltan variables LIVEKIT_* (ver .env.example)"),
    }

    let users = UserStore::open(&db_path)
        .map_err(|error| format!("no se pudo abrir {}: {error}", db_path.display()))?;
    println!("Base de datos: {}", db_path.display());

    let state = Arc::new(AppState {
        users,
        sessions: Sessions::from_env()?,
        hubs: HubRegistry::default(),
        livekit,
    });
    tokio::spawn(remove_idle_hubs(state.clone(), hub_ttl));

    let app = Router::new()
        .route("/health", get(|| async { "OK" }))
        .route("/api/register", post(api::register))
        .route("/api/login", post(api::login))
        .route("/api/me", get(api::me))
        .route("/api/hubs", get(api::list_hubs).post(api::create_hub))
        .route("/api/livekit/token", post(api::livekit_token))
        .route("/ws", get(ws::connect))
        .layer(cors::layer()?)
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    println!("Vispas escuchando en http://{addr}");
    tokio::select! {
        result = axum::serve(listener, app) => result?,
        _ = shutdown_requested() => println!("Cerrando Vispas."),
    }
    Ok(())
}

/// Ctrl+C o, en la nube, el SIGTERM con el que se detiene un contenedor. Hay que
/// atenderlo a mano: como proceso principal de un contenedor, Linux lo ignoraría.
async fn shutdown_requested() {
    let ctrl_c = async {
        if tokio::signal::ctrl_c().await.is_err() {
            std::future::pending::<()>().await;
        }
    };
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        if let Ok(mut terminate) = signal(SignalKind::terminate()) {
            tokio::select! { _ = ctrl_c => {}, _ = terminate.recv() => {} }
            return;
        }
    }
    ctrl_c.await;
}

async fn remove_idle_hubs(state: Arc<AppState>, ttl: Duration) {
    // Revisa con frecuencia suficiente para que el TTL sea preciso sin gastar CPU.
    let mut tick = tokio::time::interval((ttl / 10).clamp(Duration::from_secs(1), Duration::from_secs(15)));
    loop {
        tick.tick().await;
        state.hubs.remove_idle(Instant::now(), ttl);
    }
}

/// Carga `server/.env` en desarrollo o, si no está, un `.env` en el directorio actual.
/// Las variables ya definidas en el entorno tienen prioridad.
fn load_dotenv() {
    let in_project = concat!(env!("CARGO_MANIFEST_DIR"), "/.env");
    if let Err(error) = dotenvy::from_path(in_project).or_else(|_| dotenvy::dotenv().map(|_| ())) {
        if !error.not_found() {
            // Sin detalles: el mensaje de dotenvy incluye la línea, que puede ser un secreto.
            eprintln!("No se pudo leer el archivo .env: revisa su formato.");
        }
    }
}

/// Una variable vacía cuenta como si no estuviera.
fn env_or<T: std::str::FromStr>(name: &str, default: T) -> T {
    match std::env::var(name) {
        Ok(raw) if !raw.trim().is_empty() => raw.parse().unwrap_or_else(|_| {
            eprintln!("{name}={raw} no es válido; se usa el valor por defecto.");
            default
        }),
        _ => default,
    }
}
