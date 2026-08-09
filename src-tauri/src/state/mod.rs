use crate::database;
use crate::security::SecurityState;
use anyhow::Context;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub struct AppState {
    pub db: Mutex<Connection>,
    pub security: Mutex<SecurityState>,
    pub startup_files: Mutex<Vec<String>>,
    pub config_dir: PathBuf,
}

impl AppState {
    pub fn new(app: &AppHandle, startup_files: Vec<String>) -> anyhow::Result<Self> {
        let config_dir = app
            .path()
            .app_data_dir()
            .context("Cannot resolve application data directory")?;
        std::fs::create_dir_all(config_dir.join("indexes"))?;
        std::fs::create_dir_all(config_dir.join("logs"))?;
        std::fs::create_dir_all(config_dir.join("cache"))?;
        std::fs::create_dir_all(config_dir.join("themes"))?;
        let db_path = config_dir.join("indexes").join("moyue.sqlite3");
        let conn = Connection::open(db_path)?;
        database::migrate(&conn)?;
        Ok(Self {
            db: Mutex::new(conn),
            security: Mutex::new(SecurityState::default()),
            startup_files: Mutex::new(startup_files),
            config_dir,
        })
    }

    pub fn session_path(&self) -> PathBuf {
        self.config_dir.join("session.json")
    }
}
