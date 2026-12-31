use crate::filesystem::is_readable;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct PendingFileOpens(Mutex<Vec<String>>);

impl PendingFileOpens {
    pub fn new(paths: impl IntoIterator<Item = PathBuf>) -> Self {
        let requests = Self::default();
        requests.enqueue(paths).expect("Cannot initialize file open queue");
        requests
    }

    pub fn enqueue(&self, paths: impl IntoIterator<Item = PathBuf>) -> Result<bool, String> {
        let mut files = self.0.lock().map_err(|error| error.to_string())?;
        let mut added = false;
        for path in paths.into_iter().filter(|path| is_readable(path)) {
            let path = path.to_string_lossy().into_owned();
            if !files.contains(&path) {
                files.push(path);
                added = true;
            }
        }
        Ok(added)
    }

    pub fn take(&self) -> Result<Vec<String>, String> {
        let mut files = self.0.lock().map_err(|error| error.to_string())?;
        Ok(std::mem::take(&mut *files))
    }
}

pub fn receive(app: &AppHandle, paths: impl IntoIterator<Item = PathBuf>) {
    match app.state::<PendingFileOpens>().enqueue(paths) {
        Ok(true) => { let _ = app.emit("moyue-open-file", ()); }
        Ok(false) => {}
        Err(error) => eprintln!("Cannot queue file open request: {error}"),
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queues_all_viewer_extensions_and_skips_unsupported_files() {
        let names = ["书.EPUB", "报告.Pdf", "笔记.txt", "资料.docx", "表.csv", "图.xmind", "网页.html", "页.HTM"];
        let requests = PendingFileOpens::new(names.into_iter().map(PathBuf::from));
        assert!(!requests.enqueue([PathBuf::from("program.exe")]).unwrap());
        assert_eq!(requests.take().unwrap(), names);
    }

    #[test]
    fn retains_os_requests_before_database_and_webview_initialization() {
        let requests = PendingFileOpens::default();
        requests.enqueue([PathBuf::from("/vault/首次打开 含空格.md")]).unwrap();
        assert_eq!(requests.take().unwrap(), ["/vault/首次打开 含空格.md"]);
        assert!(requests.take().unwrap().is_empty());
    }

    #[test]
    fn merges_launch_arguments_and_os_events_in_order_without_pending_duplicates() {
        let requests = PendingFileOpens::new([PathBuf::from("/vault/first.md")]);
        requests.enqueue([
            PathBuf::from("/vault/first.md"),
            PathBuf::from("/vault/second.MARKDOWN"),
            PathBuf::from("/vault/image.png"),
        ]).unwrap();
        assert_eq!(requests.take().unwrap(), ["/vault/first.md", "/vault/second.MARKDOWN"]);
    }

    #[test]
    fn accepts_reopening_the_same_file_after_the_previous_request_was_consumed() {
        let requests = PendingFileOpens::new([PathBuf::from("/vault/reopen.MD")]);
        requests.take().unwrap();
        assert!(requests.enqueue([PathBuf::from("/vault/reopen.MD")]).unwrap());
        assert_eq!(requests.take().unwrap(), ["/vault/reopen.MD"]);
    }
}
