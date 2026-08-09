mod commands;
mod database;
mod filesystem;
mod indexer;
mod security;
mod state;

use commands::*;
use std::path::PathBuf;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_files = collect_startup_markdown_files();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            for argument in argv.into_iter().skip(1) {
                let path = PathBuf::from(argument);
                if is_markdown_path(&path) {
                    let path = path.to_string_lossy().to_string();
                    if let Some(state) = app.try_state::<state::AppState>() {
                        if let Ok(mut files) = state.startup_files.lock() {
                            files.push(path.clone());
                        }
                    }
                    let _ = app.emit("moyue-open-file", path);
                }
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .setup(move |app| {
            let app_state = state::AppState::new(app.handle(), initial_files.clone())?;
            app.manage(app_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_file,
            read_markdown,
            save_markdown,
            open_workspace,
            reindex_workspace,
            search_workspace,
            get_backlinks,
            create_markdown_file,
            create_folder,
            rename_path,
            trash_path,
            set_favorite,
            export_html,
            load_session,
            save_session,
            list_workspaces,
            recent_files,
            graph_for,
            startup_files
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        #[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
        if let tauri::RunEvent::Opened { urls } = event {
            for path in urls.into_iter().filter_map(|url| url.to_file_path().ok()) {
                if is_markdown_path(&path) {
                    let path = path.to_string_lossy().to_string();
                    if let Some(state) = app_handle.try_state::<state::AppState>() {
                        if let Ok(mut files) = state.startup_files.lock() {
                            files.push(path.clone());
                        }
                    }
                    let _ = app_handle.emit("moyue-open-file", path);
                }
            }
        }
    });
}

fn collect_startup_markdown_files() -> Vec<String> {
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .filter(|path| is_markdown_path(path))
        .map(|path| path.to_string_lossy().to_string())
        .collect()
}

fn is_markdown_path(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|extension| matches!(extension.to_ascii_lowercase().as_str(), "md" | "markdown"))
        .unwrap_or(false)
}
