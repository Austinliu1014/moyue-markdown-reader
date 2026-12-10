import { create } from "zustand";
import type {
  EditorMode,
  FileContent,
  FileNode,
  GraphData,
  Locale,
  RecentFile,
  SearchResult,
  SessionState,
  SidebarPanel,
  TagInfo,
  WorkspaceRecord,
  WorkspaceSummary,
} from "../types/domain";
import { detectLocale } from "../i18n";

export interface OpenTab {
  path: string;
  relativePath: string;
  title: string;
  content: string;
  originalContent: string;
  modified: number;
  cursorLine: number;
  cursorColumn: number;
}

export interface AppStoreState {
  locale: Locale;
  theme: SessionState["theme"];
  mode: EditorMode;
  sidebarPanel: SidebarPanel;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  leftWidth: number;
  rightWidth: number;
  fontSize: number;
  readingWidth: number;
  workspace?: WorkspaceSummary;
  tree: FileNode[];
  tags: TagInfo[];
  graph: GraphData;
  searchResults: SearchResult[];
  workspaces: WorkspaceRecord[];
  recentFiles: RecentFile[];
  tabs: OpenTab[];
  activePath?: string;
  indexStatus: string;
  autoSaveState: "idle" | "saving" | "saved" | "error";
  error?: string;
  setLocale(locale: Locale): void;
  setTheme(theme: SessionState["theme"]): void;
  setMode(mode: EditorMode): void;
  setSidebarPanel(panel: SidebarPanel): void;
  setWorkspace(data: Pick<AppStoreState, "workspace" | "tree" | "tags" | "graph">): void;
  setSearchResults(results: SearchResult[]): void;
  setWorkspaces(workspaces: WorkspaceRecord[]): void;
  setRecentFiles(recentFiles: RecentFile[]): void;
  setGraph(graph: GraphData): void;
  openTab(file: FileContent): void;
  closeTab(path: string): void;
  updateActiveContent(content: string): void;
  markSaved(file: FileContent): void;
  setCursor(line: number, column: number): void;
  setError(error?: string): void;
  setAutoSaveState(state: AppStoreState["autoSaveState"]): void;
  toggleFavorite(path: string): void;
  session(): SessionState;
  hydrateSession(session: Partial<SessionState>): void;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  locale: detectLocale(),
  theme: "system",
  mode: "read",
  sidebarPanel: "files",
  leftCollapsed: false,
  rightCollapsed: false,
  leftWidth: 280,
  rightWidth: 300,
  fontSize: 16,
  readingWidth: 860,
  tree: [],
  tags: [],
  graph: { nodes: [], edges: [] },
  searchResults: [],
  workspaces: [],
  recentFiles: [],
  tabs: [],
  indexStatus: "idle",
  autoSaveState: "idle",
  setLocale: (locale) => set({ locale }),
  setTheme: (theme) => set({ theme }),
  setMode: (mode) => set({ mode }),
  setSidebarPanel: (sidebarPanel) => set({ sidebarPanel }),
  setWorkspace: ({ workspace, tree, tags, graph }) =>
    set({ workspace, tree, tags, graph, indexStatus: workspace?.indexStatus ?? "ready" }),
  setSearchResults: (searchResults) => set({ searchResults }),
  setWorkspaces: (workspaces) => set({ workspaces }),
  setRecentFiles: (recentFiles) => set({ recentFiles }),
  setGraph: (graph) => set({ graph }),
  openTab: (file) =>
    set((state) => {
      const existing = state.tabs.find((tab) => tab.path === file.path);
      const title = file.relativePath.split("/").pop() ?? file.relativePath;
      const nextTab: OpenTab = existing
        ? existing.content !== existing.originalContent
          ? existing
          : { ...existing, content: file.content, originalContent: file.content, modified: file.modified }
        : {
            path: file.path,
            relativePath: file.relativePath,
            title,
            content: file.content,
            originalContent: file.content,
            modified: file.modified,
            cursorLine: 1,
            cursorColumn: 1,
          };
      return {
        tabs: existing
          ? state.tabs.map((tab) => (tab.path === file.path ? nextTab : tab))
          : [...state.tabs, nextTab],
        activePath: file.path,
      };
    }),
  closeTab: (path) =>
    set((state) => {
      const tabs = state.tabs.filter((tab) => tab.path !== path);
      const activePath = state.activePath === path ? tabs.at(-1)?.path : state.activePath;
      return { tabs, activePath };
    }),
  updateActiveContent: (content) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.path === state.activePath ? { ...tab, content } : tab)),
    })),
  markSaved: (file) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.path === file.path
          ? { ...tab, originalContent: file.content, modified: file.modified }
          : tab,
      ),
      autoSaveState: "saved",
    })),
  setCursor: (cursorLine, cursorColumn) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.path === state.activePath ? { ...tab, cursorLine, cursorColumn } : tab,
      ),
    })),
  setError: (error) => set({ error }),
  setAutoSaveState: (autoSaveState) => set({ autoSaveState }),
  toggleFavorite: (path) =>
    set((state) => ({
      tree: toggleFavoriteNode(state.tree, path),
    })),
  session: () => {
    const state = get();
    return {
      workspaceRoot: state.workspace?.root,
      openTabs: state.tabs.map((tab) => tab.path),
      activePath: state.activePath,
      mode: state.mode,
      sidebarPanel: state.sidebarPanel,
      leftCollapsed: state.leftCollapsed,
      rightCollapsed: state.rightCollapsed,
      locale: state.locale,
      theme: state.theme,
      readingWidth: state.readingWidth,
      fontSize: state.fontSize,
    };
  },
  hydrateSession: (session) =>
    set((state) => ({
      locale: isLocale(session.locale) ? session.locale : state.locale,
      theme: isTheme(session.theme) ? session.theme : state.theme,
      mode: isEditorMode(session.mode) ? session.mode : state.mode,
      sidebarPanel: isSidebarPanel(session.sidebarPanel) ? session.sidebarPanel : state.sidebarPanel,
      leftCollapsed: session.leftCollapsed ?? state.leftCollapsed,
      rightCollapsed: session.rightCollapsed ?? state.rightCollapsed,
      readingWidth: session.readingWidth ?? state.readingWidth,
      fontSize: session.fontSize ?? state.fontSize,
    })),
}));

export const selectActiveTab = (state: AppStoreState) =>
  state.tabs.find((tab) => tab.path === state.activePath);

function toggleFavoriteNode(nodes: FileNode[], path: string): FileNode[] {
  return nodes.map((node) => ({
    ...node,
    favorite: node.path === path ? !node.favorite : node.favorite,
    children: toggleFavoriteNode(node.children, path),
  }));
}

function isLocale(value: unknown): value is Locale {
  return value === "zh-CN" || value === "en";
}

function isEditorMode(value: unknown): value is EditorMode {
  return value === "read" || value === "edit" || value === "split";
}

function isSidebarPanel(value: unknown): value is SidebarPanel {
  return (
    value === "files" ||
    value === "search" ||
    value === "tags" ||
    value === "favorites" ||
    value === "recent" ||
    value === "workspaces" ||
    value === "graph"
  );
}

function isTheme(value: unknown): value is SessionState["theme"] {
  return value === "light" || value === "dark" || value === "system" || value === "sepia" || value === "contrast";
}
