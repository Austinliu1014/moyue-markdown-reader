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
  X,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { createDocumentSaveQueue, restoreDocumentTabs } from "../services/documentPersistence";
import { api, chooseDocumentFile, chooseWorkspaceFolder } from "../services/tauri";
import { extensions, isReadable, openBrowserFile } from "../services/documents";
import { selectActiveTab, useAppStore, type AppStoreState } from "../stores/appStore";
import { documentStats } from "../markdown/renderer/markdown";
import type { FileNode, LinkInfo, RecentFile, SidebarPanel, WorkspaceRecord } from "../types/domain";
import { TooltipButton } from "../components/TooltipButton";
import { FileTree } from "../features/explorer/FileTree";
import { SearchPanel } from "../features/search/SearchPanel";
import { EditorPane } from "../features/editor/EditorPane";
import { PreviewPane } from "../features/reader/PreviewPane";
import { DocumentPane } from "../features/reader/DocumentPane";
import { RightPanel } from "../features/properties/RightPanel";
import { GraphPanel } from "../features/graph/GraphPanel";
import { readingPreferences, readingStyle } from "../features/reader/reading";
import { ReadingModeSelect, SettingsDialog } from "../features/settings/SettingsDialog";
import { version as APP_VERSION } from "../../package.json";

const saveDocument = createDocumentSaveQueue(api.saveMarkdown);

export function MoyueApp({ desktop = true }: { desktop?: boolean }) {
  const store = useAppStore();
  const activeTab = useAppStore(selectActiveTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const deferredWorkspace = useRef<string | undefined>(undefined);
  const sessionWrites = useRef<Promise<unknown>>(Promise.resolve());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [opening, setOpening] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const webFileId = useRef(0);
  const [backlinks, setBacklinks] = useState<LinkInfo[]>([]);
  const locale = store.locale;
  const editable = desktop && !!activeTab && !activeTab.reader;
  const mode = editable ? store.mode : "read";

  useEffect(() => {
    if (!desktop) {
      const key = "moyue.reading.v1";
      try {
        const saved = localStorage.getItem(key);
        if (saved) store.hydrateSession(JSON.parse(saved));
      } catch { /* Some browsers disable storage for local files. */ }
      return useAppStore.subscribe((next, previous) => {
        const prefs = { ...readingPreferences(next), locale: next.locale, theme: next.theme };
        if (Object.keys(prefs).every((k) => next[k as keyof typeof prefs] === previous[k as keyof typeof prefs])) return;
        try {
          localStorage.setItem(key, JSON.stringify(prefs));
        } catch { /* Preferences remain available for this window. */ }
      });
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;
    let sessionRestored = false;
    let drainingStartupFiles = false;
    let startupDrainRequested = false;

    const fileListenerReady = listen("moyue-open-file", () => {
      void consumeStartupFiles();
    }).catch(() => undefined);

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "over") {
          setDragActive(true);
          return;
        }
        setDragActive(false);
        if (event.payload.type !== "drop") return;
        for (const path of event.payload.paths) {
          if (isReadable(path)) {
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

    void initialize().catch((error) => {
      if (!disposed) store.setError(String(error));
    });

    return () => {
      disposed = true;
      unlisten?.();
      unlistenDrop?.();
    };

    async function initialize() {
      try {
        // Listen before draining the native queue, including during session restore.
        const dispose = await fileListenerReady;
        if (disposed) {
          dispose?.();
          return;
        }
        unlisten = dispose;
        const session = await api.loadSession().catch(() => undefined);
        if (disposed) return;
        if (session) store.hydrateSession(session);
        const activePath = await restoreDocumentTabs(session, api.openFile, store.openTab, () => disposed);
        if (disposed) return;
        if (activePath) useAppStore.setState({ activePath });
        sessionRestored = true;
        const openedStartupFile = await consumeStartupFiles();
        if (disposed) return;
        if (session?.workspaceRoot && !useAppStore.getState().workspace) {
          // Opening a file from Finder skips indexing, but keeps the previous library for next launch.
          if (openedStartupFile) deferredWorkspace.current = session.workspaceRoot;
          else await openWorkspace(session.workspaceRoot);
        }
        if (!disposed) void refreshLibraryLists();
      } finally {
        if (!disposed) setSessionReady(true);
      }
    }

    async function consumeStartupFiles() {
      if (disposed || !sessionRestored) return false;
      if (drainingStartupFiles) {
        startupDrainRequested = true;
        return false;
      }

      drainingStartupFiles = true;
      let opened = false;
      try {
        do {
          startupDrainRequested = false;
          const startupPaths = await api.startupFiles();
          if (disposed) return opened;
          for (const path of startupPaths) {
            opened = true;
            await openFile(path);
          }
        } while (startupDrainRequested && !disposed);
      } catch (error) {
        if (!disposed) store.setError(String(error));
      } finally {
        drainingStartupFiles = false;
      }
      return opened;
    }
  }, []);

  useEffect(() => {
    document.querySelector(".tab--active")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [store.activePath]);

  useEffect(() => {
    const root = document.documentElement;
    const system = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () => root.classList.toggle("dark", store.theme === "dark" || (store.theme === "system" && !!system?.matches));
    root.dataset.theme = store.theme;
    apply();
    system?.addEventListener("change", apply);
    return () => system?.removeEventListener("change", apply);
  }, [store.theme]);

  useEffect(() => {
    if (!desktop || !sessionReady) return;
    const timer = window.setTimeout(() => {
      const session = useAppStore.getState().session();
      session.workspaceRoot ??= deferredWorkspace.current;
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
    store.layout,
    store.eyeCare,
    store.paperColor,
    store.letterSpacing,
    store.lineHeight,
    store.paragraphSpacing,
  ]);

  useEffect(() => {
    if (!editable || !activeTab) return;
    api.getBacklinks(activeTab.path).then((data) => setBacklinks(data as LinkInfo[])).catch(() => setBacklinks([]));
  }, [activeTab?.path]);

  useEffect(() => {
    if (!desktop || !store.workspace) return;
    api.graphFor(store.workspace.root).then(store.setGraph).catch(() => undefined);
  }, [activeTab?.path, store.workspace?.root, store.tabs.length]);

  useEffect(() => {
    if (!desktop || !store.tabs.some((tab) => !tab.reader && tab.content !== tab.originalContent)) return;
    const timer = window.setTimeout(() => {
      const dirtyTabs = useAppStore.getState().tabs.filter((tab) => !tab.reader && tab.content !== tab.originalContent);
      if (dirtyTabs.length) void persistTabs(dirtyTabs);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [store.tabs]);

  const stats = useMemo(() => (activeTab && !activeTab.reader ? documentStats(activeTab.content) : undefined),
    [activeTab?.content, activeTab?.reader]);

  async function openWebFiles(files: File[]) {
    store.setError();
    setOpening(true);
    for (const file of files) {
      try {
        const doc = await openBrowserFile(file);
        store.openTab({ ...doc, path: `web/${++webFileId.current}/${doc.relativePath}` });
      } catch (error) {
        store.setError(String(error));
      }
    }
    setOpening(false);
  }

  async function openFile(path?: string) {
    if (!desktop) {
      picker.current?.click();
      return;
    }
    try {
      const selected = path ?? (await chooseDocumentFile());
      if (!selected) return;
      setOpening(true);
      store.setError();
      const file = await api.openFile(selected);
      store.openTab(file);
      await refreshLibraryLists();
    } catch (error) {
      store.setError(String(error));
    } finally {
      setOpening(false);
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
    if (desktop && tab && !tab.reader && tab.content !== tab.originalContent) await persistTabs([tab]);
  }

  useEffect(() => {
    if (!desktop) return;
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
    if (!activeTab || !editable) return;
    try {
      const html = document.querySelector(".markdown-body")?.outerHTML ?? activeTab.content;
      await api.exportHtml(activeTab.path, html);
    } catch (error) {
      store.setError(String(error));
    }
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
    <div className={desktop ? "app-shell" : "app-shell web-reader"}
      onDragOver={desktop ? undefined : (event) => { event.preventDefault(); setDragActive(true); }}
      onDragLeave={desktop ? undefined : (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragActive(false); }}
      onDrop={desktop ? undefined : (event) => {
        event.preventDefault();
        setDragActive(false);
        void openWebFiles(Array.from(event.dataTransfer.files));
      }}
    >
      {!desktop && <input ref={picker} hidden type="file" multiple
        accept={extensions.map((ext) => "." + ext).join(",")}
        onChange={(event) => {
          void openWebFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />}
      <header className="topbar">
        <div className="brand-mark">墨</div>
        <div className="brand-copy">
          <strong>{t(locale, "appName")}</strong>
          <span>{desktop ? store.workspace?.name ?? t(locale, "appSubtitle") : t(locale, "webReader")}</span>
        </div>
        <nav className="toolbar">
          <TooltipButton label={t(locale, "openFile")} onClick={() => openFile()}>
            <BookOpen size={17} />
          </TooltipButton>
          {desktop && <>
            <TooltipButton label={t(locale, "importFile")} onClick={() => openFile()}>
              <Upload size={17} />
            </TooltipButton>
            <TooltipButton label={t(locale, "openWorkspace")} onClick={() => openWorkspace()}>
              <FolderOpen size={17} />
            </TooltipButton>
            <TooltipButton label="New file" onClick={() => createNewFile(store.workspace?.root, openFile, refreshWorkspace)}>
              <FilePlus size={17} />
            </TooltipButton>
          </>}
          {editable && <>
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
          </>}
          {activeTab && (!activeTab.reader || activeTab.reader.kind === "txt") && <TooltipButton label={t(locale, "print")} onClick={() => window.print()}>
            <Printer size={17} />
          </TooltipButton>}
          {activeTab && mode !== "edit" && <ReadingModeSelect />}
          <TooltipButton className="reading-settings-button" label={t(locale, "settings")} onClick={() => setSettingsOpen(true)}>
            <span aria-hidden>Aa</span><Settings size={16} />
          </TooltipButton>
        </nav>
      </header>

      <div className="workspace-grid">
        {desktop && <aside className="activity-bar">
          <TooltipButton label="Toggle left panel" onClick={() => useAppStore.setState({ leftCollapsed: !store.leftCollapsed })}>
            <PanelLeft size={17} />
          </TooltipButton>
          {sidebarItems.map(([panel, icon, label]) => (
            <TooltipButton active={store.sidebarPanel === panel} key={panel} label={label} onClick={() => store.setSidebarPanel(panel)}>
              {icon}
            </TooltipButton>
          ))}
        </aside>}

        {desktop && !store.leftCollapsed && (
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
              onOpenFile={() => openFile()}
              onOpenWorkspace={desktop ? () => openWorkspace() : undefined}
            />
          ) : (
            <>
              <div className="tab-strip">
                {store.tabs.map((tab) => (
                  <div
                    className={tab.path === store.activePath ? "tab tab--active" : "tab"}
                    key={tab.path}
                  >
                    <button type="button" className="tab-title" title={tab.title}
                      onClick={() => useAppStore.setState({ activePath: tab.path })}>{tab.title}</button>
                    {tab.content !== tab.originalContent && <i />}
                    {(!desktop || tab.reader) && <button className="tab-close" aria-label={`${t(locale, "close")} ${tab.title}`}
                      onClick={() => store.closeTab(tab.path)} type="button"><X size={14} /></button>}
                  </div>
                ))}
              </div>
              {activeTab && (
                <div key={activeTab.path} style={readingStyle(store)} data-paper={store.eyeCare} className={`document-surface document-surface--${mode}`}>
                  {(mode === "edit" || mode === "split") && (
                    <EditorPane
                      lineNumbersEnabled
                      onChange={store.updateActiveContent}
                      onCursor={store.setCursor}
                      softWrap
                      tab={activeTab}
                    />
                  )}
                  {activeTab.reader ? (
                    <DocumentPane key={activeTab.modified} tab={activeTab} reader={activeTab.reader} />
                  ) : (mode === "read" || mode === "split") && (
                    <PreviewPane
                      tab={activeTab}
                      trustedHtml={store.workspace?.htmlTrusted ?? false}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </main>

        {desktop && !store.rightCollapsed && (
          <aside className="right-sidebar" style={{ width: store.rightWidth }}>
            {store.sidebarPanel === "graph" ? (
              <GraphPanel currentPath={store.activePath} graph={store.graph} onOpen={openFile} />
            ) : (
              <RightPanel backlinks={backlinks} emptyText={t(locale, "emptyPanel")} onOpen={openFile} tab={activeTab} />
            )}
          </aside>
        )}

        {desktop && <TooltipButton
          className="right-toggle"
          label="Toggle right panel"
          onClick={() => useAppStore.setState({ rightCollapsed: !store.rightCollapsed })}
        >
          <PanelRight size={17} />
        </TooltipButton>}
      </div>

      <footer className="statusbar">
        <span>{store.workspace?.name ?? t(locale, "localOnly")}</span>
        <span>{activeTab?.relativePath ?? t(locale, "noFile")}</span>
        <span>{stats ? `${stats.words} words / ${stats.characters} chars / ${stats.lines} lines` : ""}</span>
        {activeTab && editable && <span>{t(locale, "line")} {activeTab.cursorLine} {t(locale, "column")} {activeTab.cursorColumn}</span>}
        {activeTab?.encoding && <span>{activeTab.encoding}</span>}
        {activeTab && <span>{!editable ? t(locale, "readOnly") : store.autoSaveState === "saving" ? t(locale, "saving") : store.autoSaveState === "error" ? t(locale, "saveFailed") : activeTab.content !== activeTab.originalContent ? t(locale, "unsaved") : t(locale, "autoSaved")}</span>}
        {store.workspace && <span>{store.indexStatus === "ready" ? t(locale, "indexReady") : t(locale, "indexing")}</span>}
        <span>{t(locale, "version")} {APP_VERSION}</span>
      </footer>

      {opening && <div role="status" className="opening-message">{t(locale, "opening")}</div>}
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
          <strong>{t(locale, "appName")}</strong>
          <p>{store.error}</p>
          <button onClick={() => store.setError(undefined)} type="button">{t(locale, "close")}</button>
        </div>
      )}

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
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
  onOpenFile,
  onOpenWorkspace,
}: {
  locale: AppStoreState["locale"];
  onOpenFile(): void;
  onOpenWorkspace?(): void;
}) {
  return (
    <section className="welcome">
      <div className="welcome-mark">墨</div>
      <h1>{t(locale, "appName")}</h1>
      <p>{t(locale, onOpenWorkspace ? "noWorkspace" : "openHint")}</p>
      <div className="welcome-actions">
        <button onClick={onOpenFile} type="button">
          <BookOpen size={18} />
          {t(locale, "openFile")}
        </button>
        {onOpenWorkspace && <button onClick={onOpenWorkspace} type="button">
          <FolderOpen size={18} />
          {t(locale, "openWorkspace")}
        </button>}
      </div>
      <div className="supported-formats">Markdown · EPUB · PDF · TXT · DOCX · CSV · XMind · HTML</div>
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
