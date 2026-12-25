// Evita la consola extra en Windows al compilar en release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::WebviewWindowBuilder;

/// Perfil local: permite abrir varias instancias con sesiones distintas en la
/// misma máquina (`--profile=2`). El frontend lo usa como prefijo en localStorage.
fn profile_from_args() -> String {
    std::env::args()
        .find_map(|arg| arg.strip_prefix("--profile=").map(str::to_owned))
        .filter(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or_else(|| "1".into())
}

fn main() {
    let profile = profile_from_args();

    tauri::Builder::default()
        .setup(move |app| {
            let config = app.config().app.windows[0].clone();
            let title = match profile.as_str() {
                "1" => config.title.clone(),
                other => format!("{} (perfil {other})", config.title),
            };
            // `profile` es alfanumérico, así que es seguro interpolarlo.
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                .title(title)
                .initialization_script(format!("window.__VISPAS_PROFILE__ = '{profile}';"))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Vispas");
}
