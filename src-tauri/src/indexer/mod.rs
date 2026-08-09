use crate::database::{self, IndexedDocument, LinkInfo};
use crate::filesystem;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSummary {
    pub id: String,
    pub name: String,
    pub root: String,
    pub created_at: String,
    pub last_opened_at: String,
    pub file_count: i64,
    pub attachment_count: i64,
    pub index_status: String,
    pub html_trusted: bool,
}

pub fn index_workspace(conn: &Connection, root: &Path) -> anyhow::Result<WorkspaceSummary> {
    let root_str = root.to_string_lossy().to_string();
    let name = root
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("Workspace")
        .to_string();
    database::upsert_workspace(conn, &root_str, &name)?;
    let files = filesystem::collect_indexable_files(root);
    let mut existing = HashSet::new();
    for path in files {
        let document = index_document(root, &path)?;
        existing.insert(document.path.clone());
        database::replace_document(conn, &root_str, &document)?;
    }
    database::remove_missing(conn, &root_str, &existing)?;
    let (file_count, attachment_count, html_trusted) = database::workspace_counts(conn, &root_str)?;
    Ok(WorkspaceSummary {
        id: format!("workspace-{}", stable_id(&root_str)),
        name,
        root: root_str,
        created_at: chrono::Utc::now().to_rfc3339(),
        last_opened_at: chrono::Utc::now().to_rfc3339(),
        file_count,
        attachment_count,
        index_status: "ready".to_string(),
        html_trusted,
    })
}

pub fn index_single_file(conn: &Connection, root: &Path, path: &Path) -> anyhow::Result<()> {
    let root_str = root.to_string_lossy().to_string();
    let document = index_document(root, path)?;
    database::replace_document(conn, &root_str, &document)
}

fn index_document(root: &Path, path: &Path) -> anyhow::Result<IndexedDocument> {
    let file = filesystem::read_markdown_file(path, Some(root))?;
    let frontmatter = parse_frontmatter(&file.content);
    let title = frontmatter
        .get("title")
        .and_then(|value| value.as_str())
        .map(ToString::to_string)
        .or_else(|| first_heading(&file.content))
        .unwrap_or_else(|| {
            path.file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or("Untitled")
                .to_string()
        });
    let tags = extract_tags(&file.content, &frontmatter);
    let links = extract_links(&file.content, &file.path);
    Ok(IndexedDocument {
        path: file.path,
        relative_path: file.relative_path,
        title,
        content: file.content,
        modified: file.modified,
        size: file.size,
        tags,
        links,
    })
}

fn first_heading(content: &str) -> Option<String> {
    content.lines().find_map(|line| {
        let trimmed = line.trim_start();
        if trimmed.starts_with('#') {
            Some(trimmed.trim_start_matches('#').trim().trim_end_matches('#').trim().to_string())
        } else {
            None
        }
    })
}

fn parse_frontmatter(content: &str) -> serde_yaml::Mapping {
    if !content.starts_with("---") {
        return serde_yaml::Mapping::new();
    }
    let mut lines = content.lines();
    let _ = lines.next();
    let mut yaml = String::new();
    for line in lines {
        if line.trim() == "---" {
            break;
        }
        yaml.push_str(line);
        yaml.push('\n');
    }
    serde_yaml::from_str::<serde_yaml::Mapping>(&yaml).unwrap_or_default()
}

fn extract_tags(content: &str, frontmatter: &serde_yaml::Mapping) -> Vec<String> {
    let mut tags = HashSet::new();
    for line in content.lines() {
        for token in line.split_whitespace() {
            if let Some(tag) = token.strip_prefix('#') {
                let tag = tag.trim_matches(|character: char| {
                    !(character.is_alphanumeric() || character == '/' || character == '_' || character == '-')
                });
                if !tag.is_empty() {
                    tags.insert(tag.to_string());
                }
            }
        }
    }
    let tags_key = serde_yaml::Value::String("tags".to_string());
    if let Some(value) = frontmatter.get(&tags_key) {
        match value {
            serde_yaml::Value::Sequence(items) => {
                for item in items {
                    if let Some(tag) = item.as_str() {
                        tags.insert(tag.trim_start_matches('#').to_string());
                    }
                }
            }
            serde_yaml::Value::String(text) => {
                for tag in text.split([',', ' ']).filter(|tag| !tag.trim().is_empty()) {
                    tags.insert(tag.trim_start_matches('#').to_string());
                }
            }
            _ => {}
        }
    }
    let mut tags = tags.into_iter().collect::<Vec<_>>();
    tags.sort();
    tags
}

fn extract_links(content: &str, source_path: &str) -> Vec<LinkInfo> {
    let mut links = Vec::new();
    for (line_index, line) in content.lines().enumerate() {
        let mut cursor = 0;
        while let Some(start) = line[cursor..].find("[[") {
            let start = cursor + start;
            if let Some(end) = line[start + 2..].find("]]") {
                let end = start + 2 + end;
                let raw = &line[start + 2..end];
                links.push(LinkInfo {
                    source_path: source_path.to_string(),
                    target: raw.split('|').next().unwrap_or(raw).trim().to_string(),
                    kind: if start > 0 && &line[start - 1..start] == "!" { "embed" } else { "wiki" }.to_string(),
                    line: (line_index + 1) as i64,
                    context: line.trim().to_string(),
                });
                cursor = end + 2;
            } else {
                break;
            }
        }
        let mut link_cursor = 0;
        while let Some(start) = line[link_cursor..].find("](") {
            let start = link_cursor + start + 2;
            if let Some(end) = line[start..].find(')') {
                let target = &line[start..start + end];
                links.push(LinkInfo {
                    source_path: source_path.to_string(),
                    target: target.to_string(),
                    kind: if target.starts_with("http://") || target.starts_with("https://") {
                        "url"
                    } else {
                        "markdown"
                    }
                    .to_string(),
                    line: (line_index + 1) as i64,
                    context: line.trim().to_string(),
                });
                link_cursor = start + end + 1;
            } else {
                break;
            }
        }
    }
    links
}

fn stable_id(value: &str) -> u64 {
    value
        .bytes()
        .fold(14695981039346656037_u64, |hash, byte| (hash ^ byte as u64).wrapping_mul(1099511628211))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database;
    use rusqlite::Connection;
    use std::fs;

    #[test]
    fn indexes_workspace_search_tags_links_and_graph() {
        let root = std::env::temp_dir().join(format!("moyue-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        fs::write(
            root.join("README.md"),
            r#"---
title: Demo Vault
tags:
  - AI
---

# Demo Vault

#项目/进行中 links to [[Project Plan]].
"#,
        )
        .unwrap();
        fs::write(root.join("Project Plan.md"), "# Project Plan\n\nBack to [[README]].").unwrap();
        fs::create_dir_all(root.join("docs")).unwrap();
        fs::write(root.join("docs").join("Deep Note.md"), "# Deep Note\n\n[[Project Plan]]").unwrap();
        fs::write(root.join("Relative.md"), "# Relative\n\nSee [[docs/Deep Note]].").unwrap();

        let conn = Connection::open_in_memory().unwrap();
        database::migrate(&conn).unwrap();
        let summary = index_workspace(&conn, &root).unwrap();
        assert_eq!(summary.file_count, 4);

        let results = database::search(&conn, &summary.root, "Demo").unwrap();
        assert!(!results.is_empty());

        let tags = database::tags(&conn, &summary.root).unwrap();
        assert!(tags.iter().any(|tag| tag.tag == "AI"));
        assert!(tags.iter().any(|tag| tag.tag == "项目/进行中"));

        let backlinks = database::backlinks(&conn, &root.join("Project Plan.md").to_string_lossy()).unwrap();
        assert_eq!(backlinks.len(), 2);

        let relative_backlinks = database::backlinks(&conn, &root.join("docs").join("Deep Note.md").to_string_lossy()).unwrap();
        assert_eq!(relative_backlinks.len(), 1);

        let graph = database::graph(&conn, &summary.root, None).unwrap();
        assert_eq!(graph.nodes.len(), 4);
        assert_eq!(graph.edges.len(), 4);

        database::remember_recent(&conn, &root.join("README.md").to_string_lossy()).unwrap();
        assert_eq!(database::recent_files(&conn).unwrap().len(), 1);
        let workspaces = database::workspaces(&conn).unwrap();
        assert_eq!(workspaces.len(), 1);
        assert_eq!(workspaces[0].file_count, 4);

        fs::remove_dir_all(root).unwrap();
    }
}
