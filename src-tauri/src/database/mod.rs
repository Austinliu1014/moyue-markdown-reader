use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub type FavoriteLookup = HashSet<String>;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TagInfo {
    pub tag: String,
    pub count: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LinkInfo {
    pub source_path: String,
    pub target: String,
    pub kind: String,
    pub line: i64,
    pub context: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub path: String,
    pub relative_path: String,
    pub title: String,
    pub snippet: String,
    pub rank: f64,
    pub modified: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRecord {
    pub root: String,
    pub name: String,
    pub created_at: String,
    pub last_opened_at: String,
    pub file_count: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RecentFile {
    pub path: String,
    pub relative_path: String,
    pub title: String,
    pub opened_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    pub path: String,
    pub relative_path: String,
    pub group: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
    pub kind: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

pub struct IndexedDocument {
    pub path: String,
    pub relative_path: String,
    pub title: String,
    pub content: String,
    pub modified: i64,
    pub size: u64,
    pub tags: Vec<String>,
    pub links: Vec<LinkInfo>,
}

pub fn migrate(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS workspaces (
          root TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_opened_at TEXT NOT NULL,
          html_trusted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS files (
          path TEXT PRIMARY KEY,
          root TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          title TEXT NOT NULL,
          modified INTEGER NOT NULL,
          size INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tags (
          path TEXT NOT NULL,
          tag TEXT NOT NULL,
          PRIMARY KEY(path, tag)
        );
        CREATE TABLE IF NOT EXISTS links (
          source_path TEXT NOT NULL,
          target TEXT NOT NULL,
          kind TEXT NOT NULL,
          line INTEGER NOT NULL,
          context TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS favorites (
          path TEXT PRIMARY KEY,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS recent (
          path TEXT PRIMARY KEY,
          opened_at TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
          path UNINDEXED,
          relative_path,
          title,
          content,
          tags
        );
        "#,
    )?;
    Ok(())
}

pub fn upsert_workspace(conn: &Connection, root: &str, name: &str) -> anyhow::Result<()> {
    conn.execute(
        r#"
        INSERT INTO workspaces(root, name, created_at, last_opened_at)
        VALUES (?1, ?2, datetime('now'), datetime('now'))
        ON CONFLICT(root) DO UPDATE SET name = excluded.name, last_opened_at = datetime('now')
        "#,
        params![root, name],
    )?;
    Ok(())
}

pub fn replace_document(conn: &Connection, root: &str, document: &IndexedDocument) -> anyhow::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        r#"
        INSERT INTO files(path, root, relative_path, title, modified, size)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(path) DO UPDATE SET
          root = excluded.root,
          relative_path = excluded.relative_path,
          title = excluded.title,
          modified = excluded.modified,
          size = excluded.size
        "#,
        params![
            document.path,
            root,
            document.relative_path,
            document.title,
            document.modified,
            document.size
        ],
    )?;
    tx.execute("DELETE FROM tags WHERE path = ?1", params![document.path])?;
    for tag in &document.tags {
        tx.execute("INSERT OR IGNORE INTO tags(path, tag) VALUES (?1, ?2)", params![document.path, tag])?;
    }
    tx.execute("DELETE FROM links WHERE source_path = ?1", params![document.path])?;
    for link in &document.links {
        tx.execute(
            "INSERT INTO links(source_path, target, kind, line, context) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![link.source_path, link.target, link.kind, link.line, link.context],
        )?;
    }
    tx.execute("DELETE FROM search_index WHERE path = ?1", params![document.path])?;
    tx.execute(
        "INSERT INTO search_index(path, relative_path, title, content, tags) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            document.path,
            document.relative_path,
            document.title,
            document.content,
            document.tags.join(" ")
        ],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn remove_missing(conn: &Connection, root: &str, existing_paths: &HashSet<String>) -> anyhow::Result<()> {
    let mut stmt = conn.prepare("SELECT path FROM files WHERE root = ?1")?;
    let indexed = stmt
        .query_map(params![root], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    for path in indexed {
        if !existing_paths.contains(&path) {
            conn.execute("DELETE FROM files WHERE path = ?1", params![path])?;
            conn.execute("DELETE FROM tags WHERE path = ?1", params![path])?;
            conn.execute("DELETE FROM links WHERE source_path = ?1", params![path])?;
            conn.execute("DELETE FROM search_index WHERE path = ?1", params![path])?;
        }
    }
    Ok(())
}

pub fn search(conn: &Connection, root: &str, query: &str) -> anyhow::Result<Vec<SearchResult>> {
    let Some(fts_query) = build_fts_query(query) else {
        return Ok(Vec::new());
    };
    let mut stmt = conn.prepare(
        r#"
        SELECT s.path, s.relative_path, s.title,
               snippet(search_index, 3, '<mark>', '</mark>', '...', 12) AS snippet,
               bm25(search_index) AS rank,
               f.modified
        FROM search_index s
        JOIN files f ON f.path = s.path
        WHERE f.root = ?1 AND search_index MATCH ?2
        ORDER BY rank
        LIMIT 100
        "#,
    )?;
    let rows = stmt.query_map(params![root, fts_query], |row| {
        Ok(SearchResult {
            path: row.get(0)?,
            relative_path: row.get(1)?,
            title: row.get(2)?,
            snippet: row.get(3)?,
            rank: row.get(4)?,
            modified: row.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn build_fts_query(query: &str) -> Option<String> {
    let normalized = query
        .chars()
        .map(|character| {
            if character.is_alphanumeric() || character == '_' {
                character
            } else {
                ' '
            }
        })
        .collect::<String>();
    let tokens = normalized
        .split_whitespace()
        .filter(|token| !token.is_empty())
        .map(|token| format!("\"{}\"*", token.replace('"', "\"\"")))
        .collect::<Vec<_>>();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" AND "))
    }
}

pub fn tags(conn: &Connection, root: &str) -> anyhow::Result<Vec<TagInfo>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT t.tag, count(*)
        FROM tags t
        JOIN files f ON f.path = t.path
        WHERE f.root = ?1
        GROUP BY t.tag
        ORDER BY count(*) DESC, t.tag
        "#,
    )?;
    let rows = stmt
        .query_map(params![root], |row| {
            Ok(TagInfo {
                tag: row.get(0)?,
                count: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn links(conn: &Connection, root: &str) -> anyhow::Result<Vec<LinkInfo>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT l.source_path, l.target, l.kind, l.line, l.context
        FROM links l
        JOIN files f ON f.path = l.source_path
        WHERE f.root = ?1
        ORDER BY l.source_path, l.line
        "#,
    )?;
    let rows = stmt
        .query_map(params![root], |row| {
            Ok(LinkInfo {
                source_path: row.get(0)?,
                target: row.get(1)?,
                kind: row.get(2)?,
                line: row.get(3)?,
                context: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn backlinks(conn: &Connection, path: &str) -> anyhow::Result<Vec<LinkInfo>> {
    let path_obj = std::path::Path::new(path);
    let file_name = path_obj.file_name().and_then(|value| value.to_str()).unwrap_or(path);
    let file_stem = path_obj
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or(path);
    let relative_path = conn
        .query_row("SELECT relative_path FROM files WHERE path = ?1", params![path], |row| row.get::<_, String>(0))
        .optional()?
        .unwrap_or_else(|| file_name.to_string());
    let relative_stem = relative_path
        .trim_end_matches(".md")
        .trim_end_matches(".markdown")
        .to_string();
    let mut stmt = conn.prepare(
        r#"
        SELECT source_path, target, kind, line, context
        FROM links
        WHERE lower(target) IN (?1, ?2, ?3, ?4, ?5)
           OR lower(target) LIKE ?6
           OR lower(target) LIKE ?7
        ORDER BY source_path, line
        "#,
    )?;
    let rows = stmt
        .query_map(params![
            path.to_lowercase(),
            file_name.to_lowercase(),
            file_stem.to_lowercase(),
            relative_path.to_lowercase(),
            relative_stem.to_lowercase(),
            format!("{}#%", file_stem.to_lowercase()),
            format!("{}#%", relative_stem.to_lowercase()),
        ], |row| {
            Ok(LinkInfo {
                source_path: row.get(0)?,
                target: row.get(1)?,
                kind: row.get(2)?,
                line: row.get(3)?,
                context: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn favorites(conn: &Connection) -> anyhow::Result<FavoriteLookup> {
    let mut stmt = conn.prepare("SELECT path FROM favorites")?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<HashSet<_>, _>>()?;
    Ok(rows)
}

pub fn set_favorite(conn: &Connection, path: &str, favorite: bool) -> anyhow::Result<()> {
    if favorite {
        conn.execute(
            "INSERT OR IGNORE INTO favorites(path, created_at) VALUES (?1, datetime('now'))",
            params![path],
        )?;
    } else {
        conn.execute("DELETE FROM favorites WHERE path = ?1", params![path])?;
    }
    Ok(())
}

pub fn remember_recent(conn: &Connection, path: &str) -> anyhow::Result<()> {
    conn.execute(
        "INSERT INTO recent(path, opened_at) VALUES (?1, datetime('now')) ON CONFLICT(path) DO UPDATE SET opened_at = datetime('now')",
        params![path],
    )?;
    Ok(())
}

pub fn workspaces(conn: &Connection) -> anyhow::Result<Vec<WorkspaceRecord>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT w.root, w.name, w.created_at, w.last_opened_at, count(f.path)
        FROM workspaces w
        LEFT JOIN files f ON f.root = w.root
        GROUP BY w.root
        ORDER BY w.last_opened_at DESC, w.name
        "#,
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok(WorkspaceRecord {
                root: row.get(0)?,
                name: row.get(1)?,
                created_at: row.get(2)?,
                last_opened_at: row.get(3)?,
                file_count: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn recent_files(conn: &Connection) -> anyhow::Result<Vec<RecentFile>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT r.path,
               COALESCE(f.relative_path, r.path),
               COALESCE(f.title, r.path),
               r.opened_at
        FROM recent r
        LEFT JOIN files f ON f.path = r.path
        ORDER BY r.opened_at DESC
        LIMIT 80
        "#,
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok(RecentFile {
                path: row.get(0)?,
                relative_path: row.get(1)?,
                title: row.get(2)?,
                opened_at: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn workspace_counts(conn: &Connection, root: &str) -> anyhow::Result<(i64, i64, bool)> {
    let file_count = conn.query_row("SELECT count(*) FROM files WHERE root = ?1", params![root], |row| row.get(0))?;
    let html_trusted = conn
        .query_row(
            "SELECT html_trusted FROM workspaces WHERE root = ?1",
            params![root],
            |row| row.get::<_, i64>(0),
        )
        .optional()?
        .unwrap_or(0)
        == 1;
    Ok((file_count, 0, html_trusted))
}

pub fn graph(conn: &Connection, root: &str, current_path: Option<String>) -> anyhow::Result<GraphData> {
    let mut files_stmt = conn.prepare(
        r#"
        SELECT f.path, f.relative_path, f.title, COALESCE(group_concat(t.tag), '')
        FROM files f
        LEFT JOIN tags t ON t.path = f.path
        WHERE f.root = ?1
        GROUP BY f.path
        ORDER BY f.relative_path
        LIMIT 1200
        "#,
    )?;
    let file_rows = files_stmt.query_map(params![root], |row| {
        let path: String = row.get(0)?;
        let relative_path: String = row.get(1)?;
        let tags: String = row.get(3)?;
        Ok(GraphNode {
            id: path.clone(),
            label: row.get::<_, String>(2).unwrap_or_default().if_empty_then(|| {
                relative_path
                    .clone()
                    .rsplit('/')
                    .next()
                    .unwrap_or("Untitled")
                    .to_string()
            }),
            path,
            relative_path: relative_path.clone(),
            group: relative_path.split('/').next().unwrap_or("").to_string(),
            tags: tags.split(',').filter(|tag| !tag.is_empty()).map(ToString::to_string).collect(),
        })
    })?;
    let mut nodes = file_rows.collect::<Result<Vec<_>, _>>()?;
    let mut node_lookup = HashMap::new();
    for node in &nodes {
        index_node_aliases(&mut node_lookup, node);
    }
    let mut edges = Vec::new();
    for link in links(conn, root)? {
        if link.kind == "url" {
            continue;
        }
        let target_key = normalize_link_target(&link.target);
        if let Some(target) = node_lookup.get(&target_key) {
            edges.push(GraphEdge {
                source: link.source_path,
                target: target.clone(),
                kind: link.kind,
            });
        }
    }
    if let Some(current) = current_path {
        let connected: HashSet<String> = edges
            .iter()
            .filter(|edge| edge.source == current || edge.target == current)
            .flat_map(|edge| [edge.source.clone(), edge.target.clone()])
            .collect();
        if !connected.is_empty() {
            nodes.retain(|node| connected.contains(&node.path));
            edges.retain(|edge| connected.contains(&edge.source) && connected.contains(&edge.target));
        }
    }
    Ok(GraphData { nodes, edges })
}

fn index_node_aliases(lookup: &mut HashMap<String, String>, node: &GraphNode) {
    let path = std::path::Path::new(&node.path);
    if let Some(file_name) = path.file_name().and_then(|value| value.to_str()) {
        lookup.entry(normalize_link_target(file_name)).or_insert_with(|| node.path.clone());
    }
    if let Some(stem) = path.file_stem().and_then(|value| value.to_str()) {
        lookup.entry(normalize_link_target(stem)).or_insert_with(|| node.path.clone());
    }
    lookup
        .entry(normalize_link_target(&node.relative_path))
        .or_insert_with(|| node.path.clone());
    lookup
        .entry(normalize_link_target(&node.relative_label()))
        .or_insert_with(|| node.path.clone());
}

fn normalize_link_target(target: &str) -> String {
    let without_anchor = target.split(['#', '|']).next().unwrap_or(target).trim();
    let without_query = without_anchor.split('?').next().unwrap_or(without_anchor);
    let normalized = without_query
        .trim_end_matches(".md")
        .trim_end_matches(".markdown")
        .replace('\\', "/")
        .trim_start_matches("./")
        .to_lowercase();
    urlencoding_like_decode(&normalized)
}

fn urlencoding_like_decode(value: &str) -> String {
    let mut raw = Vec::with_capacity(value.len());
    let mut bytes = value.as_bytes().iter().copied().peekable();
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let hi = bytes.next();
            let lo = bytes.next();
            if let (Some(hi), Some(lo)) = (hi, lo) {
                let hex = [hi, lo];
                if let Ok(text) = std::str::from_utf8(&hex) {
                    if let Ok(decoded) = u8::from_str_radix(text, 16) {
                        raw.push(decoded);
                        continue;
                    }
                }
            }
            raw.push(b'%');
            if let Some(hi) = hi {
                raw.push(hi);
            }
            if let Some(lo) = lo {
                raw.push(lo);
            }
        } else {
            raw.push(if byte == b'+' { b' ' } else { byte });
        }
    }
    String::from_utf8(raw).unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).to_string())
}

trait GraphNodeRelativeLabel {
    fn relative_label(&self) -> String;
}

impl GraphNodeRelativeLabel for GraphNode {
    fn relative_label(&self) -> String {
        self.relative_path
            .rsplit('/')
            .next()
            .unwrap_or(&self.relative_path)
            .trim_end_matches(".md")
            .trim_end_matches(".markdown")
            .to_string()
    }
}

trait IfEmpty {
    fn if_empty_then(self, fallback: impl FnOnce() -> String) -> String;
}

impl IfEmpty for String {
    fn if_empty_then(self, fallback: impl FnOnce() -> String) -> String {
        if self.trim().is_empty() {
            fallback()
        } else {
            self
        }
    }
}
