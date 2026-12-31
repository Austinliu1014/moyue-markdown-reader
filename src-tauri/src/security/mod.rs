use anyhow::{bail, Context};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct SecurityState {
    roots: HashSet<PathBuf>,
}

impl SecurityState {
    pub fn authorize_root(&mut self, path: impl AsRef<Path>) -> anyhow::Result<PathBuf> {
        let canonical = canonical_existing(path.as_ref())?;
        if !canonical.is_dir() {
            bail!("不支持该文件格式 · {}", canonical.display());
        }
        self.roots.insert(canonical.clone());
        Ok(canonical)
    }

    pub fn authorize_file(&mut self, path: impl AsRef<Path>) -> anyhow::Result<PathBuf> {
        let canonical = canonical_existing(path.as_ref())?;
        self.roots.insert(canonical.clone());
        Ok(canonical)
    }

    pub fn assert_allowed_existing(&self, path: impl AsRef<Path>) -> anyhow::Result<PathBuf> {
        let canonical = canonical_existing(path.as_ref())?;
        self.assert_canonical_allowed(&canonical)?;
        Ok(canonical)
    }

    pub fn assert_allowed_for_write(&self, path: impl AsRef<Path>) -> anyhow::Result<PathBuf> {
        let path = path.as_ref();
        if path.exists() {
            return self.assert_allowed_existing(path);
        }
        let parent = path.parent().context("Target path has no parent")?;
        let parent = canonical_existing(parent)?;
        self.assert_canonical_allowed(&parent)?;
        Ok(parent.join(path.file_name().context("Target path has no file name")?))
    }

    fn assert_canonical_allowed(&self, path: &Path) -> anyhow::Result<()> {
        if self.roots.iter().any(|root| path == root || path.starts_with(root)) {
            Ok(())
        } else {
            bail!("Path is outside user-authorized files or workspaces: {}", path.display())
        }
    }
}

fn canonical_existing(path: &Path) -> anyhow::Result<PathBuf> {
    path.canonicalize()
        .with_context(|| format!("Cannot access path: {}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opening_one_document_does_not_grant_its_parent_directory() {
        let mut state = SecurityState::default();
        let dir = std::env::temp_dir().join(format!("moyue-scope-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("book.epub");
        std::fs::write(&path, b"test").unwrap();
        assert!(state.authorize_root(&path).is_err());
        state.authorize_file(&path).unwrap();
        assert!(state.assert_allowed_existing(&path).is_ok());
        assert!(state.assert_allowed_existing(&dir).is_err());
        assert!(state.assert_allowed_for_write(dir.join("other.md")).is_err());
        state.authorize_root(&dir).unwrap();
        assert!(state.assert_allowed_for_write(dir.join("other.md")).is_ok());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
