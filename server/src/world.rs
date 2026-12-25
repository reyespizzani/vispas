//! Geometría de la sala y constantes de juego. Funciones puras, sin red ni estado.
//!
//! El cliente recibe todo esto en `WELCOME` (`WorldLayout`), de modo que esta es
//! la única fuente de verdad y ambos lados predicen con los mismos números.

use serde::Serialize;

pub const PLAYER_RADIUS: f32 = 18.0;
pub const MOVE_SPEED: f32 = 260.0;
pub const SIT_RANGE: f32 = 105.0;
pub const PUNCH_RANGE: f32 = 85.0;
/// Coseno del semiángulo del cono frontal del golpe (~66°).
pub const PUNCH_CONE_COS: f32 = 0.4;
pub const KNOCKBACK_DISTANCE: f32 = 110.0;
pub const STREAM_VIEW_RANGE: f32 = 190.0;
pub const PUNCH_COOLDOWN_MS: u64 = 600;
pub const STUN_MS: u64 = 300;

const ROOM_WIDTH: f32 = 1200.0;
const ROOM_HEIGHT: f32 = 800.0;
/// Suelo caminable (la franja superior es la pared del fondo).
const FLOOR: Rect = Rect { x: 40.0, y: 180.0, w: 1120.0, h: 590.0 };
/// Huella del sillón en el suelo.
const SOFA: Rect = Rect { x: 405.0, y: 410.0, w: 390.0, h: 100.0 };
pub const SEATS: [Vec2; 4] = [
    Vec2 { x: 480.0, y: 470.0 },
    Vec2 { x: 560.0, y: 470.0 },
    Vec2 { x: 640.0, y: 470.0 },
    Vec2 { x: 720.0, y: 470.0 },
];

const SPAWN_MIN_RADIUS: f32 = 150.0;
const SPAWN_MAX_RADIUS: f32 = 320.0;
const SPAWN_CLEARANCE: f32 = PLAYER_RADIUS * 3.0;
const SWEEP_STEP: f32 = 8.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Vec2 {
    pub x: f32,
    pub y: f32,
}

impl Vec2 {
    pub const DOWN: Vec2 = Vec2 { x: 0.0, y: 1.0 };

    pub fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }

    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
    }

    pub fn length(self) -> f32 {
        self.x.hypot(self.y)
    }

    pub fn distance(self, other: Vec2) -> f32 {
        (self - other).length()
    }

    pub fn dot(self, other: Vec2) -> f32 {
        self.x * other.x + self.y * other.y
    }

    /// `None` si el vector es casi nulo y no tiene dirección útil.
    pub fn normalized(self) -> Option<Vec2> {
        let len = self.length();
        (len.is_finite() && len > 1e-3).then(|| self * (1.0 / len))
    }
}

impl std::ops::Add for Vec2 {
    type Output = Vec2;
    fn add(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x + o.x, self.y + o.y)
    }
}

impl std::ops::Sub for Vec2 {
    type Output = Vec2;
    fn sub(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x - o.x, self.y - o.y)
    }
}

impl std::ops::Mul<f32> for Vec2 {
    type Output = Vec2;
    fn mul(self, k: f32) -> Vec2 {
        Vec2::new(self.x * k, self.y * k)
    }
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Descripción de la sala que se envía al cliente al entrar.
#[derive(Debug, Clone, Serialize)]
pub struct WorldLayout {
    width: f32,
    height: f32,
    floor: Rect,
    sofa: Rect,
    seats: [Vec2; 4],
    player_radius: f32,
    move_speed: f32,
    sit_range: f32,
    stream_view_range: f32,
    punch_cooldown_ms: u64,
    stun_ms: u64,
}

impl WorldLayout {
    pub fn current() -> Self {
        Self {
            width: ROOM_WIDTH,
            height: ROOM_HEIGHT,
            floor: FLOOR,
            sofa: SOFA,
            seats: SEATS,
            player_radius: PLAYER_RADIUS,
            move_speed: MOVE_SPEED,
            sit_range: SIT_RANGE,
            stream_view_range: STREAM_VIEW_RANGE,
            punch_cooldown_ms: PUNCH_COOLDOWN_MS,
            stun_ms: STUN_MS,
        }
    }
}

/// Corrige un punto para que el jugador quede dentro del suelo y fuera del sillón.
pub fn resolve(p: Vec2) -> Vec2 {
    let r = PLAYER_RADIUS;
    let mut p = Vec2::new(
        p.x.clamp(FLOOR.x + r, FLOOR.x + FLOOR.w - r),
        p.y.clamp(FLOOR.y + r, FLOOR.y + FLOOR.h - r),
    );

    let (left, right) = (SOFA.x - r, SOFA.x + SOFA.w + r);
    let (top, bottom) = (SOFA.y - r, SOFA.y + SOFA.h + r);
    if p.x > left && p.x < right && p.y > top && p.y < bottom {
        // Empuja hacia el borde más cercano: así se resbala por los lados.
        let (dl, dr, dt, db) = (p.x - left, right - p.x, p.y - top, bottom - p.y);
        let min = dl.min(dr).min(dt).min(db);
        if min == dl {
            p.x = left;
        } else if min == dr {
            p.x = right;
        } else if min == dt {
            p.y = top;
        } else {
            p.y = bottom;
        }
    }
    p
}

pub fn is_free(p: Vec2) -> bool {
    resolve(p) == p
}

/// Desplaza de `from` a `to` en pasos cortos para no atravesar obstáculos.
pub fn sweep(from: Vec2, to: Vec2) -> Vec2 {
    let delta = to - from;
    let steps = (delta.length() / SWEEP_STEP).ceil().max(1.0);
    let step = delta * (1.0 / steps);
    let mut p = from;
    for _ in 0..steps as u32 {
        p = resolve(p + step);
    }
    p
}

/// Punto donde queda de pie quien se levanta del asiento.
pub fn seat_exit(seat: usize) -> Vec2 {
    resolve(Vec2::new(SEATS[seat].x, SOFA.y + SOFA.h + PLAYER_RADIUS + 4.0))
}

/// Punto aleatorio alrededor del sillón, libre de obstáculos y de otros jugadores.
pub fn random_spawn(occupied: &[Vec2]) -> Vec2 {
    let center = Vec2::new(SOFA.x + SOFA.w / 2.0, SOFA.y + SOFA.h / 2.0);
    let clearance = |p: Vec2| {
        occupied.iter().map(|o| o.distance(p)).fold(f32::INFINITY, f32::min)
    };

    let mut best = (f32::NEG_INFINITY, seat_exit(0));
    for _ in 0..64 {
        let angle = fastrand::f32() * std::f32::consts::TAU;
        let radius = SPAWN_MIN_RADIUS + fastrand::f32() * (SPAWN_MAX_RADIUS - SPAWN_MIN_RADIUS);
        let p = center + Vec2::new(angle.cos(), angle.sin()) * radius;
        if !is_free(p) {
            continue;
        }
        let space = clearance(p);
        if space >= SPAWN_CLEARANCE {
            return p;
        }
        if space > best.0 {
            best = (space, p);
        }
    }
    // Con 10 jugadores siempre hay hueco; si no, el candidato más despejado.
    best.1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn walls_and_sofa_are_solid() {
        let corner = resolve(Vec2::new(-500.0, 9_999.0));
        assert_eq!(corner, Vec2::new(FLOOR.x + PLAYER_RADIUS, FLOOR.y + FLOOR.h - PLAYER_RADIUS));

        // Caminar de frente contra el sillón no lo atraviesa.
        let end = sweep(Vec2::new(600.0, 640.0), Vec2::new(600.0, 250.0));
        assert!(end.y >= SOFA.y + SOFA.h + PLAYER_RADIUS, "atravesó el sillón: {end:?}");
    }

    #[test]
    fn spawns_are_free_and_do_not_overlap() {
        for _ in 0..300 {
            let mut taken = Vec::new();
            for _ in 0..10 {
                let p = random_spawn(&taken);
                assert!(is_free(p));
                assert!(taken.iter().all(|o: &Vec2| o.distance(p) >= PLAYER_RADIUS * 2.0));
                taken.push(p);
            }
        }
    }

    #[test]
    fn seat_exits_are_walkable() {
        for seat in 0..SEATS.len() {
            assert!(is_free(seat_exit(seat)));
        }
    }
}
