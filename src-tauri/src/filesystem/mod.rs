use crate::database::FavoriteLookup;
use anyhow::{bail, Context};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use uuid::Uuid;
use walkdir::{DirEntry, WalkDir};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub extension: Option<String>,
    pub size: u64,
    pub modified: i64,
    pub favorite: bool,
    pub children: Vec<FileNode>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    pub path: String,
    pub relative_path: String,
    pub content: String,
    pub size: u64,
    pub modified: i64,
    pub encoding: String,
    pub line_ending: String,
}

pub fn read_markdown_file(path: &Path, root: Option<&Path>) -> anyhow::Result<FileContent> {
    if !is_markdown(path) {
        bail!("Only .md and .markdown files can be opened in the editor");
    }
    let bytes = fs::read(path).with_context(|| format!("Cannot read file: {}", path.display()))?;
    let content = String::from_utf8(bytes).context("File is not valid UTF-8")?;
    let metadata = fs::metadata(path)?;
    Ok(FileContent {
        path: path.to_string_lossy().to_string(),
        relative_path: relative_path(root.unwrap_or_else(|| path.parent().unwrap_or(path)), path),
        size: metadata.len(),
        modified: modified(&metadata),
        encoding: "UTF-8".to_string(),
        line_ending: if content.contains("\r\n") { "CRLF" } else { "LF" }.to_string(),
        content,
    })
}

pub fn safe_write(path: &Path, content: &str) -> anyhow::Result<()> {
    let parent = path.parent().context("Cannot resolve target parent")?;
    fs::create_dir_all(parent)?;
    let temp = parent.join(format!(".moyue-{}.tmp", Uuid::new_v4()));
    fs::write(&temp, content)?;
    fs::rename(&temp, path).or_else(|error| {
        let _ = fs::remove_file(&temp);
        Err(error)
    })?;
    Ok(())
}

pub fn create_markdown(root: &Path, relative_path: &str, content: &str) -> anyhow::Result<PathBuf> {
    let path = normalize_inside(root, relative_path)?;
    if path.exists() {
        bail!("File already exists: {}", path.display());
    }
    safe_write(&path, content)?;
    Ok(path)
}

pub fn create_folder(root: &Path, relative_path: &str) -> anyhow::Result<PathBuf> {
    let path = normalize_inside(root, relative_path)?;
    fs::create_dir_all(&path)?;
    Ok(path)
}

pub fn rename_path(path: &Path, new_name: &str) -> anyhow::Result<PathBuf> {
    if new_name.contains('/') || new_name.contains('\\') || new_name.trim().is_empty() {
        bail!("Invalid file name");
    }
    let target = path
        .parent()
        .context("Cannot resolve parent directory")?
        .join(new_name);
    fs::rename(path, &target)?;
    Ok(target)
}

pub fn scan_tree(root: &Path, favorites: &FavoriteLookup) -> anyhow::Result<Vec<FileNode>> {
    let mut nodes = read_dir_nodes(root, root, favorites)?;
    sort_nodes(&mut nodes);
    Ok(nodes)
}

pub fn collect_indexable_files(root: &Path) -> Vec<PathBuf> {
    WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(should_enter)
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_file() && is_markdown(entry.path()))
        .map(DirEntry::into_path)
        .collect()
}

pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| matches!(extension.to_ascii_lowercase().as_str(), "md" | "markdown"))
        .unwrap_or(false)
}

pub fn is_attachment(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "pdf" | "mp3" | "wav" | "mp4" | "mov"
            )
        })
        .unwrap_or(false)
}

pub fn relative_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

fn read_dir_nodes(root: &Path, dir: &Path, favorites: &FavoriteLookup) -> anyhow::Result<Vec<FileNode>> {
    let mut nodes = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if should_skip_name(&name) {
            continue;
        }
        let metadata = entry.metadata()?;
        let is_dir = metadata.is_dir();
        let include = is_dir || is_markdown(&path) || is_attachment(&path);
        if !include {
            continue;
        }
        let mut node = FileNode {
            name,
            path: path.to_string_lossy().to_string(),
            relative_path: relative_path(root, &path),
            is_dir,
            extension: path.extension().and_then(|value| value.to_str()).map(ToString::to_string),
            size: metadata.len(),
            modified: modified(&metadata),
            favorite: favorites.contains(path.to_string_lossy().as_ref()),
            children: Vec::new(),
        };
        if is_dir {
            node.children = read_dir_nodes(root, &path, favorites)?;
            sort_nodes(&mut node.children);
        }
        nodes.push(node);
    }
    Ok(nodes)
}

fn sort_nodes(nodes: &mut [FileNode]) {
    nodes.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
}

fn should_enter(entry: &DirEntry) -> bool {
    entry
        .file_name()
        .to_str()
        .map(|name| !should_skip_name(name))
        .unwrap_or(true)
}

fn should_skip_name(name: &str) -> bool {
    matches!(name, ".git" | "node_modules" | ".next" | "target" | "dist" | ".DS_Store")
        || name.starts_with(".moyue-")
}

fn modified(metadata: &fs::Metadata) -> i64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or_default()
}

fn normalize_inside(root: &Path, relative_path: &str) -> anyhow::Result<PathBuf> {
    let mut path = root.to_path_buf();
    for segment in relative_path.replace('\\', "/").split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            bail!("Path cannot escape the workspace");
        }
        path.push(segment);
    }
    Ok(path)
}
