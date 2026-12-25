//! Repositorio de usuarios en SQLite. Es el único módulo que conoce la base de datos.

use std::{
    path::Path,
    sync::{Arc, Mutex, PoisonError},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use rusqlite::{params, Connection, ErrorCode as SqlCode, OptionalExtension, Row};
use uuid::Uuid;

use crate::error::ErrorCode;

/// `username` va en minúsculas ("Ana" y "ana" son la misma cuenta);
/// `display_name` conserva cómo lo escribió su dueño.
const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS users (
        id            TEXT PRIMARY KEY,
        username      TEXT NOT NULL UNIQUE,
        display_name  TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at    INTEGER NOT NULL -- segundos Unix
    ) STRICT;
";

#[derive(Debug, Clone)]
pub struct User {
    pub id: Uuid,
    /// Tal como se muestra en el juego.
    pub username: String,
    pub password_hash: String,
}

pub struct UserStore {
    // Una sola conexión: las consultas duran microsegundos.
    db: Arc<Mutex<Connection>>,
}

impl UserStore {
    /// Abre la base de datos y crea la carpeta, el archivo y la tabla si no existen.
    pub fn open(path: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        if let Some(folder) = path.parent().filter(|folder| !folder.as_os_str().is_empty()) {
            std::fs::create_dir_all(folder)?;
        }
        let db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.execute_batch(SCHEMA)?;
        Ok(Self { db: Arc::new(Mutex::new(db)) })
    }

    pub async fn create(&self, username: &str, password_hash: String) -> Result<User, ErrorCode> {
        let user = User { id: Uuid::new_v4(), username: username.to_owned(), password_hash };
        self.query(move |db| {
            db.execute(
                "INSERT INTO users (id, username, display_name, password_hash, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    user.id.to_string(),
                    user.username.to_lowercase(),
                    user.username,
                    user.password_hash,
                    unix_now(),
                ],
            )?;
            Ok(user)
        })
        .await
    }

    pub async fn find_by_name(&self, username: &str) -> Result<Option<User>, ErrorCode> {
        let username = username.to_lowercase();
        self.query(move |db| {
            db.query_row(
                "SELECT id, display_name, password_hash FROM users WHERE username = ?1",
                [username],
                read_user,
            )
            .optional()
        })
        .await
    }

    pub async fn find_by_id(&self, id: Uuid) -> Result<Option<User>, ErrorCode> {
        self.query(move |db| {
            db.query_row(
                "SELECT id, display_name, password_hash FROM users WHERE id = ?1",
                [id.to_string()],
                read_user,
            )
            .optional()
        })
        .await
    }

    /// Ejecuta `work` fuera del runtime async: escribir en disco bloquea el hilo.
    async fn query<T: Send + 'static>(
        &self,
        work: impl FnOnce(&Connection) -> rusqlite::Result<T> + Send + 'static,
    ) -> Result<T, ErrorCode> {
        let db = self.db.clone();
        tokio::task::spawn_blocking(move || {
            work(&db.lock().unwrap_or_else(PoisonError::into_inner))
        })
        .await
        .map_err(|_| ErrorCode::Internal)?
        .map_err(|error| {
            // La única restricción que puede fallar es el nombre repetido.
            if error.sqlite_error_code() == Some(SqlCode::ConstraintViolation) {
                return ErrorCode::UsernameTaken;
            }
            eprintln!("Error de base de datos: {error}");
            ErrorCode::Internal
        })
    }
}

fn read_user(row: &Row) -> rusqlite::Result<User> {
    let id: String = row.get(0)?;
    let id = Uuid::parse_str(&id).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(error))
    })?;
    Ok(User { id, username: row.get(1)?, password_hash: row.get(2)? })
}

fn unix_now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |now| now.as_secs() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Carpeta propia para cada prueba, borrada al terminar.
    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new() -> Self {
            Self(std::env::temp_dir().join(format!("vispas-test-{}", Uuid::new_v4())))
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[tokio::test]
    async fn users_survive_reopening_the_database() {
        let dir = TempDir::new();
        let path = dir.0.join("carpeta/nueva/vispas.db");

        let store = UserStore::open(&path).unwrap();
        let ana = store.create("Ana", "hash".into()).await.unwrap();
        drop(store);

        let store = UserStore::open(&path).unwrap();
        let found = store.find_by_name("aNA").await.unwrap().unwrap();
        assert_eq!((found.id, found.username.as_str()), (ana.id, "Ana"));
        assert_eq!(found.password_hash, "hash");
        assert_eq!(store.find_by_id(ana.id).await.unwrap().unwrap().username, "Ana");
        assert!(store.find_by_id(Uuid::new_v4()).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn names_are_unique_ignoring_case() {
        let dir = TempDir::new();
        let store = UserStore::open(&dir.0.join("vispas.db")).unwrap();
        store.create("Ñandú", "a".into()).await.unwrap();
        let repeated = store.create("ñANDÚ", "b".into()).await;
        assert_eq!(repeated.unwrap_err(), ErrorCode::UsernameTaken);
    }
}
