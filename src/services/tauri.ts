import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { extensions, isMarkdown, parseDocument } from "./documents";
import {
  FileContent,
  GraphData,
  RecentFile,
  SearchResult,
  SessionState,
  WorkspaceData,
  WorkspaceRecord,
} from "../types/domain";

export const isTauri = () => Boolean(window.__TAURI_INTERNALS__);

export async function chooseDocumentFile() {
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "墨阅 · Documents", extensions }],
  });
  return typeof selected === "string" ? selected : undefined;
}

export async function chooseWorkspaceFolder() {
  const selected = await open({ multiple: false, directory: true });
  return typeof selected === "string" ? selected : undefined;
}

export const api = {
  openFile(path: string) {
    if (!isMarkdown(path)) {
      return invoke<ArrayBuffer>("open_document", { path }).then((data) => parseDocument(path, data));
    }
    return invoke<FileContent>("open_file", { path });
  },
  readMarkdown(path: string) {
    return invoke<FileContent>("read_markdown", { path });
  },
  saveMarkdown(path: string, content: string) {
    return invoke<FileContent>("save_markdown", { path, content });
  },
  openWorkspace(path: string) {
    return invoke<WorkspaceData>("open_workspace", { path });
  },
  reindexWorkspace(root: string) {
    return invoke<WorkspaceData>("reindex_workspace", { root });
  },
  searchWorkspace(root: string, query: string) {
    return invoke<SearchResult[]>("search_workspace", { root, query });
  },
  getBacklinks(path: string) {
    return invoke("get_backlinks", { path });
  },
  createMarkdownFile(root: string, relativePath: string, content = "") {
    return invoke<FileContent>("create_markdown_file", {
      root,
      relativePath,
      content,
    });
  },
  createFolder(root: string, relativePath: string) {
    return invoke("create_folder", { root, relativePath });
  },
  renamePath(path: string, newName: string) {
    return invoke("rename_path", { path, newName });
  },
  trashPath(path: string) {
    return invoke("trash_path", { path });
  },
  setFavorite(path: string, favorite: boolean) {
    return invoke("set_favorite", { path, favorite });
  },
  exportHtml(path: string, html: string) {
    return invoke<string>("export_html", { path, html });
  },
  loadSession() {
    return invoke<Partial<SessionState>>("load_session");
  },
  saveSession(session: SessionState) {
    return invoke("save_session", { session });
  },
  listWorkspaces() {
    return invoke<WorkspaceRecord[]>("list_workspaces");
  },
  recentFiles() {
    return invoke<RecentFile[]>("recent_files");
  },
  graphFor(root: string, currentPath?: string) {
    return invoke<GraphData>("graph_for", { root, currentPath });
  },
  startupFiles() {
    return invoke<string[]>("startup_files");
  },
};
