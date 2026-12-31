mod commands;
mod database;
mod file_open;
mod filesystem;
mod indexer;
mod security;
mod state;

use commands::*;
use std::path::PathBuf;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_files = std::env::args_os().skip(1).map(PathBuf::from);
    let app = tauri::Builder::default()
        // macOS can deliver Opened before setup runs on the Ready event.
        .manage(file_open::PendingFileOpens::new(initial_files))
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            file_open::receive(app, argv.into_iter().skip(1).map(|argument| {
                let path = PathBuf::from(argument);
                if path.is_absolute() { path } else { PathBuf::from(&cwd).join(path) }
            }));
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .setup(|app| {
            let app_state = state::AppState::new(app.handle())?;
            app.manage(app_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_file,
            open_document,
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
            file_open::receive(app_handle, urls.into_iter().filter_map(|url| url.to_file_path().ok()));
        }
    });
}
