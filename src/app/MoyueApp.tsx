import {
  BookOpen,
  Clock,
  Columns2,
  Command,
  FilePlus,
  FolderOpen,
  Globe2,
  PanelLeft,
  PanelRight,
  Printer,
  RefreshCw,
  Save,
  Search,
  Settings,
  SplitSquareVertical,
  Star,
  Tags,
  Upload,
  Waypoints,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { createDocumentSaveQueue, restoreDocumentTabs } from "../services/documentPersistence";
import { api, chooseMarkdownFile, chooseWorkspaceFolder } from "../services/tauri";
import { selectActiveTab, useAppStore, type AppStoreState } from "../stores/appStore";
import { documentStats } from "../markdown/renderer/markdown";
import type { FileNode, LinkInfo, RecentFile, SidebarPanel, WorkspaceRecord } from "../types/domain";
import { TooltipButton } from "../components/TooltipButton";
import { FileTree } from "../features/explorer/FileTree";
import { SearchPanel } from "../features/search/SearchPanel";
import { EditorPane } from "../features/editor/EditorPane";
import { PreviewPane } from "../features/reader/PreviewPane";
import { RightPanel } from "../features/properties/RightPanel";
import { GraphPanel } from "../features/graph/GraphPanel";
import { SettingsDialog } from "../features/settings/SettingsDialog";
import { version as APP_VERSION } from "../../package.json";

const saveDocument = createDocumentSaveQueue(api.saveMarkdown);

export function MoyueApp() {
  const store = useAppStore();
  const activeTab = useAppStore(selectActiveTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const sessionWrites = useRef<Promise<unknown>>(Promise.resolve());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [backlinks, setBacklinks] = useState<LinkInfo[]>([]);
  const locale = store.locale;

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;
    let sessionRestored = false;
    let drainingStartupFiles = false;
    let startupDrainRequested = false;

    listen("moyue-open-file", () => {
      // The native side queues the path before emitting so this also handles
      // events that arrive while the WebView is still mounting.
      if (sessionRestored && !disposed) void consumeStartupFiles();
    })
      .then((dispose) => {
        if (disposed) dispose();
        else unlisten = dispose;
      })
      .catch(() => undefined);

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "over") {
          setDragActive(true);
          return;
        }
        setDragActive(false);
        if (event.payload.type !== "drop") return;
        for (const path of event.payload.paths) {
          if (isMarkdownPath(path)) {
            void openFile(path);
          } else {
            void openWorkspace(path);
          }
        }
      })
      .then((dispose) => {
        if (disposed) dispose();
        else unlistenDrop = dispose;
      })
      .catch(() => undefined);

    void initialize();

    return () => {
      disposed = true;
      unlisten?.();
      unlistenDrop?.();
    };

    async function initialize() {
      try {
        const session = await api.loadSession().catch(() => undefined);
        if (disposed) return;
        if (session) store.hydrateSession(session);
        if (session?.workspaceRoot && !useAppStore.getState().workspace) {
          await openWorkspace(session.workspaceRoot);
        }
        if (disposed) return;
        const activePath = await restoreDocumentTabs(session, api.openFile, store.openTab, () => disposed);
        if (disposed) return;
        if (activePath) useAppStore.setState({ activePath });
        sessionRestored = true;
        await consumeStartupFiles();
        if (!disposed) void refreshLibraryLists();
      } finally {
        if (!disposed) setSessionReady(true);
      }
    }

    async function consumeStartupFiles() {
      if (drainingStartupFiles) {
        startupDrainRequested = true;
        return false;
      }

      drainingStartupFiles = true;
      let opened = false;
      try {
        do {
          startupDrainRequested = false;
          const startupPaths = await api.startupFiles().catch(() => []);
          for (const path of startupPaths) {
            opened = true;
            await openFile(path);
          }
        } while (startupDrainRequested && !disposed);
      } finally {
        drainingStartupFiles = false;
      }
      return opened;
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", store.theme === "dark");
    root.dataset.theme = store.theme;
  }, [store.theme]);

  useEffect(() => {
    if (!sessionReady) return;
    const timer = window.setTimeout(() => {
      const session = useAppStore.getState().session();
      sessionWrites.current = sessionWrites.current
        .then(() => api.saveSession(session))
        .catch(() => undefined);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    sessionReady,
    store.workspace?.root,
    store.activePath,
    store.mode,
    store.sidebarPanel,
    store.leftCollapsed,
    store.rightCollapsed,
    store.locale,
    store.theme,
    store.tabs.length,
    store.fontSize,
    store.readingWidth,
  ]);

  useEffect(() => {
    if (!activeTab) return;
    api.getBacklinks(activeTab.path).then((data) => setBacklinks(data as LinkInfo[])).catch(() => setBacklinks([]));
  }, [activeTab?.path]);

  useEffect(() => {
    if (!store.workspace) return;
    api.graphFor(store.workspace.root).then(store.setGraph).catch(() => undefined);
  }, [activeTab?.path, store.workspace?.root, store.tabs.length]);

  useEffect(() => {
    if (!store.tabs.some((tab) => tab.content !== tab.originalContent)) return;
    const timer = window.setTimeout(() => {
      const dirtyTabs = useAppStore.getState().tabs.filter((tab) => tab.content !== tab.originalContent);
      if (dirtyTabs.length) void persistTabs(dirtyTabs);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [store.tabs]);

  const stats = useMemo(() => (activeTab ? documentStats(activeTab.content) : undefined), [activeTab?.content]);

  async function openFile(path?: string) {
    const selected = path ?? (await chooseMarkdownFile());
    if (!selected) return;
    try {
      const file = await api.openFile(selected);
      store.openTab(file);
      await refreshLibraryLists();
    } catch (error) {
      store.setError(String(error));
    }
  }

  async function openWorkspace(path?: string) {
    const selected = path ?? (await chooseWorkspaceFolder());
    if (!selected) return;
    try {
      const data = await api.openWorkspace(selected);
      store.setWorkspace({
        workspace: data.workspace,
        tree: data.tree,
        tags: data.tags,
        graph: data.graph,
      });
      await refreshLibraryLists();
    } catch (error) {
      store.setError(String(error));
    }
  }

  async function refreshWorkspace() {
    if (!store.workspace) return;
    try {
      useAppStore.setState({ indexStatus: "indexing" });
      const data = await api.reindexWorkspace(store.workspace.root);
      store.setWorkspace({
        workspace: data.workspace,
        tree: data.tree,
        tags: data.tags,
        graph: data.graph,
      });
      await refreshLibraryLists();
    } catch (error) {
      store.setError(String(error));
    }
  }

  async function refreshLibraryLists() {
    const [workspaces, recentFiles] = await Promise.all([
      api.listWorkspaces().catch(() => []),
      api.recentFiles().catch(() => []),
    ]);
    store.setWorkspaces(workspaces);
    store.setRecentFiles(recentFiles);
  }

  async function runSearch(query: string) {
    setSearchQuery(query);
    if (!store.workspace || query.trim().length < 2) {
      store.setSearchResults([]);
      return;
    }
    try {
      store.setSearchResults(await api.searchWorkspace(store.workspace.root, query));
    } catch (error) {
      store.setSearchResults([]);
      store.setError(String(error));
    }
  }

  async function persistTabs(tabs: ReadonlyArray<{ path: string; content: string }>) {
    store.setAutoSaveState("saving");
    const results = await Promise.allSettled(
      tabs.map(async (tab) => store.markSaved(await saveDocument(tab.path, tab.content))),
    );
    const failure = results.find((result) => result.status === "rejected");
    if (failure) {
      store.setAutoSaveState("error");
      store.setError(String(failure.reason));
    }
    const root = useAppStore.getState().workspace?.root;
    if (root && results.some((result) => result.status === "fulfilled")) {
      void api.graphFor(root).then((graph) => {
        if (useAppStore.getState().workspace?.root === root) store.setGraph(graph);
      }).catch(() => undefined);
    }
  }

  async function saveActive() {
    const tab = selectActiveTab(useAppStore.getState());
    if (tab && tab.content !== tab.originalContent) await persistTabs([tab]);
  }

  useEffect(() => {
    function onSaveShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveActive();
      }
    }
    window.addEventListener("keydown", onSaveShortcut);
    return () => window.removeEventListener("keydown", onSaveShortcut);
  }, []);

  async function exportActiveHtml() {
    if (!activeTab) return;
    const html = document.querySelector(".markdown-body")?.outerHTML ?? activeTab.content;
    await api.exportHtml(activeTab.path, html);
  }

  const sidebarItems: Array<[SidebarPanel, ReactNode, string]> = [
    ["files", <FolderOpen size={17} />, t(locale, "files")],
    ["search", <Search size={17} />, t(locale, "search")],
    ["tags", <Tags size={17} />, t(locale, "tags")],
    ["favorites", <Star size={17} />, t(locale, "favorites")],
    ["recent", <Clock size={17} />, t(locale, "recent")],
    ["graph", <Waypoints size={17} />, t(locale, "graph")],
    ["workspaces", <Globe2 size={17} />, t(locale, "workspaces")],
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-mark">墨</div>
        <div className="brand-copy">
          <strong>{t(locale, "appName")}</strong>
          <span>{store.workspace?.name ?? t(locale, "appSubtitle")}</span>
        </div>
        <nav className="toolbar">
          <TooltipButton label={t(locale, "openFile")} onClick={() => openFile()}>
            <BookOpen size={17} />
          </TooltipButton>
          <TooltipButton label={t(locale, "importFile")} onClick={() => openFile()}>
            <Upload size={17} />
          </TooltipButton>
          <TooltipButton label={t(locale, "openWorkspace")} onClick={() => openWorkspace()}>
            <FolderOpen size={17} />
          </TooltipButton>
          <TooltipButton label="New file" onClick={() => createNewFile(store.workspace?.root, openFile, refreshWorkspace)}>
            <FilePlus size={17} />
          </TooltipButton>
          <TooltipButton label={t(locale, "save")} onClick={saveActive}>
            <Save size={17} />
          </TooltipButton>
          <TooltipButton active={store.mode === "read"} label={t(locale, "read")} onClick={() => store.setMode("read")}>
            <BookOpen size={17} />
          </TooltipButton>
          <TooltipButton active={store.mode === "edit"} label={t(locale, "edit")} onClick={() => store.setMode("edit")}>
            <Columns2 size={17} />
          </TooltipButton>
          <TooltipButton active={store.mode === "split"} label={t(locale, "split")} onClick={() => store.setMode("split")}>
            <SplitSquareVertical size={17} />
          </TooltipButton>
          <TooltipButton label={t(locale, "exportHtml")} onClick={exportActiveHtml}>
            <Command size={17} />
          </TooltipButton>
          <TooltipButton label={t(locale, "print")} onClick={() => window.print()}>
            <Printer size={17} />
          </TooltipButton>
          <TooltipButton label={t(locale, "settings")} onClick={() => setSettingsOpen(true)}>
            <Settings size={17} />
          </TooltipButton>
        </nav>
      </header>

      <div className="workspace-grid">
        <aside className="activity-bar">
          <TooltipButton label="Toggle left panel" onClick={() => useAppStore.setState({ leftCollapsed: !store.leftCollapsed })}>
            <PanelLeft size={17} />
          </TooltipButton>
          {sidebarItems.map(([panel, icon, label]) => (
            <TooltipButton active={store.sidebarPanel === panel} key={panel} label={label} onClick={() => store.setSidebarPanel(panel)}>
              {icon}
            </TooltipButton>
          ))}
        </aside>

        {!store.leftCollapsed && (
          <aside className="left-sidebar" style={{ width: store.leftWidth }}>
            <SidebarContent
              activePath={store.activePath}
              locale={locale}
              onFavorite={(path) => {
                const favorite = !isFavoritePath(store.tree, path);
                store.toggleFavorite(path);
                api.setFavorite(path, favorite).catch(() => undefined);
              }}
              onOpen={openFile}
              onOpenWorkspace={openWorkspace}
              onQuery={runSearch}
              onRefresh={refreshWorkspace}
              panel={store.sidebarPanel}
              query={searchQuery}
              store={store}
            />
          </aside>
        )}

        <main className="main-area">
          {store.tabs.length === 0 ? (
            <WelcomeScreen
              locale={locale}
              onImportFile={() => openFile()}
              onOpenFile={() => openFile()}
              onOpenWorkspace={() => openWorkspace()}
            />
          ) : (
            <>
              <div className="tab-strip">
                {store.tabs.map((tab) => (
                  <button
                    className={tab.path === store.activePath ? "tab tab--active" : "tab"}
                    key={tab.path}
                    onClick={() => useAppStore.setState({ activePath: tab.path })}
                    type="button"
                  >
                    <span>{tab.title}</span>
                    {tab.content !== tab.originalContent && <i />}
                  </button>
                ))}
              </div>
              {activeTab && (
                <div className={`document-surface document-surface--${store.mode}`}>
                  {(store.mode === "edit" || store.mode === "split") && (
                    <EditorPane
                      lineNumbersEnabled
                      onChange={store.updateActiveContent}
                      onCursor={store.setCursor}
                      softWrap
                      tab={activeTab}
                    />
                  )}
                  {(store.mode === "read" || store.mode === "split") && (
                    <PreviewPane
                      fontSize={store.fontSize}
                      readingWidth={store.readingWidth}
                      tab={activeTab}
                      trustedHtml={store.workspace?.htmlTrusted ?? false}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </main>

        {!store.rightCollapsed && (
          <aside className="right-sidebar" style={{ width: store.rightWidth }}>
            {store.sidebarPanel === "graph" ? (
              <GraphPanel currentPath={store.activePath} graph={store.graph} onOpen={openFile} />
            ) : (
              <RightPanel backlinks={backlinks} emptyText={t(locale, "emptyPanel")} onOpen={openFile} tab={activeTab} />
            )}
          </aside>
        )}

        <TooltipButton
          className="right-toggle"
          label="Toggle right panel"
          onClick={() => useAppStore.setState({ rightCollapsed: !store.rightCollapsed })}
        >
          <PanelRight size={17} />
        </TooltipButton>
      </div>

      <footer className="statusbar">
        <span>{store.workspace?.name ?? t(locale, "localOnly")}</span>
        <span>{activeTab?.relativePath ?? t(locale, "noFile")}</span>
        <span>{stats ? `${stats.words} words / ${stats.characters} chars / ${stats.lines} lines` : ""}</span>
        <span>{activeTab ? `${t(locale, "line")} ${activeTab.cursorLine} ${t(locale, "column")} ${activeTab.cursorColumn}` : ""}</span>
        <span>UTF-8</span>
        <span>{store.autoSaveState === "saving" ? t(locale, "saving") : store.autoSaveState === "error" ? t(locale, "saveFailed") : activeTab?.content !== activeTab?.originalContent ? t(locale, "unsaved") : activeTab ? t(locale, "autoSaved") : ""}</span>
        <span>{store.indexStatus === "ready" ? t(locale, "indexReady") : t(locale, "indexing")}</span>
        <span>{t(locale, "version")} {APP_VERSION}</span>
      </footer>

      {dragActive && (
        <div className="drop-overlay">
          <div>
            <Upload size={28} />
            <strong>{t(locale, "dropToOpen")}</strong>
          </div>
        </div>
      )}

      {store.error && (
        <div className="error-toast">
          <strong>Problem</strong>
          <p>{store.error}</p>
          <button onClick={() => store.setError(undefined)} type="button">Dismiss</button>
        </div>
      )}

      <SettingsDialog
        fontSize={store.fontSize}
        locale={store.locale}
        onFontSize={(fontSize) => useAppStore.setState({ fontSize })}
        onLocale={store.setLocale}
        onOpenChange={setSettingsOpen}
        onReadingWidth={(readingWidth) => useAppStore.setState({ readingWidth })}
        onTheme={store.setTheme}
        open={settingsOpen}
        readingWidth={store.readingWidth}
        theme={store.theme}
      />
    </div>
  );
}

function SidebarContent({
  panel,
  store,
  locale,
  query,
  activePath,
  onOpen,
  onOpenWorkspace,
  onFavorite,
  onQuery,
  onRefresh,
}: {
  panel: SidebarPanel;
  store: AppStoreState;
  locale: AppStoreState["locale"];
  query: string;
  activePath?: string;
  onOpen(path?: string): void;
  onOpenWorkspace(path?: string): void;
  onFavorite(path: string): void;
  onQuery(query: string): void;
  onRefresh(): void;
}) {
  if (panel === "search") {
    return (
      <SearchPanel
        onOpen={onOpen}
        onQuery={onQuery}
        placeholder={t(locale, "searchPlaceholder")}
        query={query}
        results={store.searchResults}
      />
    );
  }
  if (panel === "tags") {
    return (
      <div className="panel-stack">
        <PanelHeader count={store.tags.length} label={t(locale, "tags")} onRefresh={onRefresh} />
        {store.tags.length === 0 ? (
          <EmptyPanel text="当前知识库暂无标签" />
        ) : (
          store.tags.map((tag) => (
            <button
              className="tag-row"
              key={tag.tag}
              onClick={() => {
                useAppStore.setState({ sidebarPanel: "search" });
                onQuery(tag.tag);
              }}
              type="button"
            >
              <span>#{tag.tag}</span>
              <b>{tag.count}</b>
            </button>
          ))
        )}
      </div>
    );
  }
  if (panel === "favorites") {
    const favorites = filterFavorites(store.tree);
    return (
      <div className="panel-stack">
        <PanelHeader count={countFiles(favorites)} label={t(locale, "favorites")} onRefresh={onRefresh} />
        {favorites.length === 0 ? (
          <EmptyPanel text="暂无收藏文件" />
        ) : (
          <FileTree activePath={activePath} nodes={favorites} onFavorite={onFavorite} onOpen={onOpen} />
        )}
      </div>
    );
  }
  if (panel === "recent") {
    return (
      <RecentPanel files={store.recentFiles} onOpen={onOpen} onRefresh={() => void api.recentFiles().then(store.setRecentFiles)} />
    );
  }
  if (panel === "workspaces") {
    return (
      <WorkspacesPanel
        activeRoot={store.workspace?.root}
        onOpen={onOpenWorkspace}
        onRefresh={() => void api.listWorkspaces().then(store.setWorkspaces)}
        workspaces={store.workspaces}
      />
    );
  }
  if (panel === "graph") {
    return <GraphPanel currentPath={activePath} graph={store.graph} onOpen={onOpen} />;
  }
  return (
    <div className="panel-stack">
      <PanelHeader count={countFiles(store.tree)} label={t(locale, "files")} onRefresh={onRefresh} />
      {store.tree.length === 0 ? (
        <EmptyPanel text="请先打开一个文件夹作为知识库" />
      ) : (
        <FileTree activePath={activePath} nodes={store.tree} onFavorite={onFavorite} onOpen={onOpen} />
      )}
    </div>
  );
}

function PanelHeader({ label, count, onRefresh }: { label: string; count: number; onRefresh(): void }) {
  return (
    <div className="panel-header">
      <div>
        <strong>{label}</strong>
        <span>{count}</span>
      </div>
      <TooltipButton label="刷新" onClick={onRefresh}>
        <RefreshCw size={15} />
      </TooltipButton>
    </div>
  );
}

function EmptyPanel({ text }: { text: string }) {
  return <div className="empty-state">{text}</div>;
}

function RecentPanel({
  files,
  onOpen,
  onRefresh,
}: {
  files: RecentFile[];
  onOpen(path?: string): void;
  onRefresh(): void;
}) {
  return (
    <div className="panel-stack">
      <PanelHeader count={files.length} label="最近打开" onRefresh={onRefresh} />
      {files.length === 0 ? (
        <EmptyPanel text="暂无最近打开文件" />
      ) : (
        <div className="list-panel">
          {files.map((file) => (
            <button className="library-row" key={file.path} onClick={() => onOpen(file.path)} type="button">
              <FileTextIcon />
              <span>
                <strong>{file.title.split("/").pop()}</strong>
                <small>{file.relativePath}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function WorkspacesPanel({
  activeRoot,
  workspaces,
  onOpen,
  onRefresh,
}: {
  activeRoot?: string;
  workspaces: WorkspaceRecord[];
  onOpen(path?: string): void;
  onRefresh(): void;
}) {
  return (
    <div className="panel-stack">
      <PanelHeader count={workspaces.length} label="知识库" onRefresh={onRefresh} />
      <button className="command-row" onClick={() => onOpen()} type="button">
        <FolderOpen size={16} />
        打开本地文件夹
      </button>
      {workspaces.length === 0 ? (
        <EmptyPanel text="还没有打开过知识库" />
      ) : (
        <div className="list-panel">
          {workspaces.map((workspace) => (
            <button
              className={workspace.root === activeRoot ? "library-row library-row--active" : "library-row"}
              key={workspace.root}
              onClick={() => onOpen(workspace.root)}
              type="button"
            >
              <Globe2 size={16} />
              <span>
                <strong>{workspace.name}</strong>
                <small>{workspace.fileCount} 个文件 · {workspace.root}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FileTextIcon() {
  return <BookOpen size={16} />;
}

function WelcomeScreen({
  locale,
  onImportFile,
  onOpenFile,
  onOpenWorkspace,
}: {
  locale: AppStoreState["locale"];
  onImportFile(): void;
  onOpenFile(): void;
  onOpenWorkspace(): void;
}) {
  return (
    <section className="welcome">
      <div className="welcome-mark">墨</div>
      <h1>{t(locale, "appName")}</h1>
      <p>{t(locale, "noWorkspace")}</p>
      <div className="welcome-actions">
        <button onClick={onOpenFile} type="button">
          <BookOpen size={18} />
          {t(locale, "openFile")}
        </button>
        <button onClick={onImportFile} type="button">
          <Upload size={18} />
          {t(locale, "importFile")}
        </button>
        <button onClick={onOpenWorkspace} type="button">
          <FolderOpen size={18} />
          {t(locale, "openWorkspace")}
        </button>
      </div>
      <small>{t(locale, "privacy")}</small>
    </section>
  );
}

async function createNewFile(root: string | undefined, openFile: (path?: string) => Promise<void>, refreshWorkspace: () => Promise<void>) {
  if (!root) return;
  const name = `Untitled-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.md`;
  const file = await api.createMarkdownFile(root, name, "# Untitled\n");
  await openFile(file.path);
  await refreshWorkspace();
}

function filterFavorites(nodes: AppStoreState["tree"]): FileNode[] {
  return nodes.flatMap((node) => {
    const children = filterFavorites(node.children);
    if (node.favorite || children.length) return [{ ...node, children }];
    return [];
  });
}

function countFiles(nodes: FileNode[]): number {
  return nodes.reduce((count, node) => count + (node.isDir ? countFiles(node.children) : 1), 0);
}

function isFavoritePath(nodes: FileNode[], path: string): boolean {
  return nodes.some((node) => node.path === path ? node.favorite : isFavoritePath(node.children, path));
}

function isMarkdownPath(path: string) {
  return /\.(md|markdown)$/i.test(path);
}
