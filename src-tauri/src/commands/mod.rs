use crate::database::{self, GraphData, LinkInfo, RecentFile, SearchResult, TagInfo, WorkspaceRecord};
use crate::filesystem::{self, FileContent, FileNode};
use crate::file_open::PendingFileOpens;
use crate::indexer::{self, WorkspaceSummary};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceData {
    pub workspace: WorkspaceSummary,
    pub tree: Vec<FileNode>,
    pub tags: Vec<TagInfo>,
    pub links: Vec<LinkInfo>,
    pub graph: GraphData,
}

#[tauri::command]
pub fn open_file(path: String, state: State<AppState>) -> Result<FileContent, String> {
    let path = {
        let mut security = state.security.lock().map_err(to_string)?;
        security.authorize_file(path).map_err(to_string)?
    };
    let root = path.parent().map(Path::to_path_buf);
    let file = filesystem::read_markdown_file(&path, root.as_deref()).map_err(to_string)?;
    {
        let conn = state.db.lock().map_err(to_string)?;
        let root = root.as_deref().unwrap_or_else(|| path.parent().unwrap_or(&path));
        let _ = indexer::index_single_file(&conn, root, &path);
        let _ = database::remember_recent(&conn, &file.path);
    }
    Ok(file)
}

#[tauri::command]
pub async fn open_document(path: String, state: State<'_, AppState>) -> Result<tauri::ipc::Response, String> {
    let path = state.security.lock().map_err(to_string)?.authorize_file(path).map_err(to_string)?;
    let bytes = filesystem::read_document(&path).map_err(to_string)?;
    let conn = state.db.lock().map_err(to_string)?;
    let _ = database::remember_recent(&conn, &path.to_string_lossy());
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn read_markdown(path: String, state: State<AppState>) -> Result<FileContent, String> {
    let path = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(path)
        .map_err(to_string)?;
    filesystem::read_markdown_file(&path, path.parent()).map_err(to_string)
}

#[tauri::command]
pub fn save_markdown(path: String, content: String, state: State<AppState>) -> Result<FileContent, String> {
    let path = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_for_write(&path)
        .map_err(to_string)?;
    filesystem::require_markdown(&path).map_err(to_string)?;
    filesystem::safe_write(&path, &content).map_err(to_string)?;
    let root = path.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("/"));
    let file = filesystem::read_markdown_file(&path, Some(&root)).map_err(to_string)?;
    if let Ok(conn) = state.db.lock() {
        let _ = indexer::index_single_file(&conn, &root, &path);
    }
    Ok(file)
}

#[tauri::command]
pub fn open_workspace(path: String, state: State<AppState>) -> Result<WorkspaceData, String> {
    let root = {
        let mut security = state.security.lock().map_err(to_string)?;
        security.authorize_root(path).map_err(to_string)?
    };
    workspace_data(&root, &state)
}

#[tauri::command]
pub fn reindex_workspace(root: String, state: State<AppState>) -> Result<WorkspaceData, String> {
    let root = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(root)
        .map_err(to_string)?;
    workspace_data(&root, &state)
}

#[tauri::command]
pub fn search_workspace(root: String, query: String, state: State<AppState>) -> Result<Vec<SearchResult>, String> {
    let root = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(root)
        .map_err(to_string)?;
    let conn = state.db.lock().map_err(to_string)?;
    database::search(&conn, &root.to_string_lossy(), &query).map_err(to_string)
}

#[tauri::command]
pub fn get_backlinks(path: String, state: State<AppState>) -> Result<Vec<LinkInfo>, String> {
    let path = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(path)
        .map_err(to_string)?;
    let conn = state.db.lock().map_err(to_string)?;
    database::backlinks(&conn, &path.to_string_lossy()).map_err(to_string)
}

#[tauri::command]
pub fn create_markdown_file(
    root: String,
    relative_path: String,
    content: String,
    state: State<AppState>,
) -> Result<FileContent, String> {
    let root = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(root)
        .map_err(to_string)?;
    let path = filesystem::create_markdown(&root, &relative_path, &content).map_err(to_string)?;
    if let Ok(conn) = state.db.lock() {
        let _ = indexer::index_single_file(&conn, &root, &path);
    }
    filesystem::read_markdown_file(&path, Some(&root)).map_err(to_string)
}

#[tauri::command]
pub fn create_folder(root: String, relative_path: String, state: State<AppState>) -> Result<String, String> {
    let root = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(root)
        .map_err(to_string)?;
    filesystem::create_folder(&root, &relative_path)
        .map(|path| path.to_string_lossy().to_string())
        .map_err(to_string)
}

#[tauri::command]
pub fn rename_path(path: String, new_name: String, state: State<AppState>) -> Result<String, String> {
    let path = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(path)
        .map_err(to_string)?;
    filesystem::rename_path(&path, &new_name)
        .map(|path| path.to_string_lossy().to_string())
        .map_err(to_string)
}

#[tauri::command]
pub fn trash_path(path: String, state: State<AppState>) -> Result<(), String> {
    let path = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(path)
        .map_err(to_string)?;
    trash::delete(path).map_err(to_string)
}

#[tauri::command]
pub fn set_favorite(path: String, favorite: bool, state: State<AppState>) -> Result<(), String> {
    let path = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(path)
        .map_err(to_string)?;
    let conn = state.db.lock().map_err(to_string)?;
    database::set_favorite(&conn, &path.to_string_lossy(), favorite).map_err(to_string)
}

#[tauri::command]
pub fn export_html(path: String, html: String, state: State<AppState>) -> Result<String, String> {
    let source = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(path)
        .map_err(to_string)?;
    filesystem::require_markdown(&source).map_err(to_string)?;
    let target = source.with_extension("html");
    if target.exists() {
        return Err(format!("已存在同名 HTML，未覆盖原文件 {}", target.display()));
    }
    let document = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>Moyue Export</title><style>body{{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.7;max-width:860px;margin:48px auto;padding:0 24px}}table{{border-collapse:collapse;max-width:100%;overflow:auto}}td,th{{border:1px solid #ddd;padding:6px 8px}}pre{{overflow:auto;background:#f6f4ef;padding:12px}}</style></head><body>{}</body></html>",
        html
    );
    filesystem::safe_write(&target, &document).map_err(to_string)?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn load_session(state: State<AppState>) -> Result<serde_json::Value, String> {
    match fs::read_to_string(state.session_path()) {
        Ok(content) => serde_json::from_str(&content).map_err(to_string),
        Err(_) => Ok(serde_json::json!({})),
    }
}

#[tauri::command]
pub fn save_session(session: serde_json::Value, state: State<AppState>) -> Result<(), String> {
    let content = serde_json::to_string_pretty(&session).map_err(to_string)?;
    filesystem::safe_write(&state.session_path(), &content).map_err(to_string)
}

#[tauri::command]
pub fn list_workspaces(state: State<AppState>) -> Result<Vec<WorkspaceRecord>, String> {
    let conn = state.db.lock().map_err(to_string)?;
    database::workspaces(&conn).map_err(to_string)
}

#[tauri::command]
pub fn recent_files(state: State<AppState>) -> Result<Vec<RecentFile>, String> {
    let conn = state.db.lock().map_err(to_string)?;
    database::recent_files(&conn).map_err(to_string)
}

#[tauri::command]
pub fn graph_for(root: String, current_path: Option<String>, state: State<AppState>) -> Result<GraphData, String> {
    let root = state
        .security
        .lock()
        .map_err(to_string)?
        .assert_allowed_existing(root)
        .map_err(to_string)?;
    let conn = state.db.lock().map_err(to_string)?;
    database::graph(&conn, &root.to_string_lossy(), current_path).map_err(to_string)
}

#[tauri::command]
pub fn startup_files(state: State<PendingFileOpens>) -> Result<Vec<String>, String> {
    state.take()
}

fn workspace_data(root: &Path, state: &State<AppState>) -> Result<WorkspaceData, String> {
    let conn = state.db.lock().map_err(to_string)?;
    let workspace = indexer::index_workspace(&conn, root).map_err(to_string)?;
    let favorites = database::favorites(&conn).map_err(to_string)?;
    let tree = filesystem::scan_tree(root, &favorites).map_err(to_string)?;
    let tags = database::tags(&conn, &workspace.root).map_err(to_string)?;
    let links = database::links(&conn, &workspace.root).map_err(to_string)?;
    let graph = database::graph(&conn, &workspace.root, None).map_err(to_string)?;
    Ok(WorkspaceData {
        workspace,
        tree,
        tags,
        links,
        graph,
    })
}

fn to_string(error: impl std::fmt::Display) -> String {
    error.to_string()
}
