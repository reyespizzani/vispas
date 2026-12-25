//! Directorio de hubs: crear, buscar y eliminar los que llevan un rato vacíos.

use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use dashmap::{mapref::entry::Entry, DashMap};
use serde::Serialize;

use crate::{
    error::ErrorCode,
    hub::{Hub, MAX_USERS},
};

#[derive(Debug, Serialize)]
pub struct HubSummary {
    pub name: String,
    pub current_users: usize,
    pub max_users: usize,
    pub has_password: bool,
    pub is_full: bool,
}

impl From<&Hub> for HubSummary {
    fn from(hub: &Hub) -> Self {
        let current_users = hub.player_count();
        Self {
            name: hub.name.clone(),
            current_users,
            max_users: MAX_USERS,
            has_password: hub.password_hash.is_some(),
            is_full: current_users >= MAX_USERS,
        }
    }
}

#[derive(Default)]
pub struct HubRegistry {
    /// Clave: nombre en minúsculas.
    hubs: DashMap<String, Arc<Hub>>,
}

impl HubRegistry {
    pub fn create(&self, hub: Hub) -> Result<Arc<Hub>, ErrorCode> {
        match self.hubs.entry(hub.key()) {
            Entry::Occupied(_) => Err(ErrorCode::HubNameTaken),
            Entry::Vacant(slot) => {
                let hub = Arc::new(hub);
                slot.insert(hub.clone());
                Ok(hub)
            }
        }
    }

    pub fn find(&self, name: &str) -> Option<Arc<Hub>> {
        self.hubs.get(&name.trim().to_lowercase()).map(|hub| hub.clone())
    }

    /// Hubs públicos cuyo nombre contiene `query`, con los más concurridos primero.
    pub fn search(&self, query: &str) -> Vec<HubSummary> {
        let query = query.trim().to_lowercase();
        let mut found: Vec<HubSummary> = self
            .hubs
            .iter()
            .filter(|entry| entry.is_public && entry.key().contains(&query))
            .map(|entry| HubSummary::from(entry.value().as_ref()))
            .collect();
        found.sort_by(|a, b| {
            b.current_users.cmp(&a.current_users).then_with(|| a.name.cmp(&b.name))
        });
        found
    }

    /// Elimina los hubs que llevan al menos `ttl` sin jugadores.
    pub fn remove_idle(&self, now: Instant, ttl: Duration) {
        self.hubs.retain(|_, hub| !hub.close_if_idle(now, ttl));
    }
}
