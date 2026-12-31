import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listen, type EventCallback, type UnlistenFn } from "@tauri-apps/api/event";
import { MoyueApp } from "../../src/app/MoyueApp";
import { api } from "../../src/services/tauri";
import { useAppStore } from "../../src/stores/appStore";
import type { FileContent } from "../../src/types/domain";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: async () => vi.fn() }),
}));
vi.mock("../../src/services/tauri", () => ({
  api: {
    loadSession: vi.fn(), saveSession: vi.fn(), startupFiles: vi.fn(), openFile: vi.fn(),
    listWorkspaces: vi.fn(), recentFiles: vi.fn(), getBacklinks: vi.fn(), openWorkspace: vi.fn(), saveMarkdown: vi.fn(),
  },
  chooseDocumentFile: vi.fn(), chooseWorkspaceFolder: vi.fn(),
}));
vi.mock("../../src/features/editor/EditorPane", () => ({ EditorPane: () => null }));
vi.mock("../../src/features/reader/PreviewPane", () => ({
  PreviewPane: ({ tab }: { tab: FileContent }) => <article>{tab.content}</article>,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function file(path: string): FileContent {
  return { path, relativePath: path.split("/").at(-1)!, content: `Document: ${path}`, size: 32, modified: 0, encoding: "UTF-8", lineEnding: "LF" };
}

let pending: string[];
let notify: EventCallback<unknown> | undefined;

beforeEach(() => {
  vi.resetAllMocks();
  useAppStore.setState(useAppStore.getInitialState(), true);
  pending = [];
  notify = undefined;
  vi.mocked(listen).mockImplementation(async (_event, callback) => {
    notify = callback;
    return () => { notify = undefined; };
  });
  vi.mocked(api.loadSession).mockResolvedValue({});
  vi.mocked(api.saveSession).mockResolvedValue(undefined);
  vi.mocked(api.startupFiles).mockImplementation(async () => pending.splice(0));
  vi.mocked(api.openFile).mockImplementation(async (path) => file(path));
  vi.mocked(api.listWorkspaces).mockResolvedValue([]);
  vi.mocked(api.recentFiles).mockResolvedValue([]);
  vi.mocked(api.getBacklinks).mockResolvedValue([]);
});

afterEach(cleanup);

describe("OS file open requests", () => {
  it("forces incoming text documents to read-only even in edit mode and restores the Markdown controls", async () => {
    useAppStore.getState().openTab(file("/vault/笔记.md"));
    useAppStore.setState({ mode: "edit", locale: "zh-CN" });
    pending.push("/vault/报告.txt");
    vi.mocked(api.openFile).mockResolvedValueOnce({ ...file("/vault/报告.txt"), reader: { kind: "txt" } });
    render(<MoyueApp />);
    expect(await screen.findByText("Document: /vault/报告.txt")).toBeInTheDocument();
    expect(screen.queryByLabelText("保存")).toBeNull();
    expect(screen.queryByLabelText("源码")).toBeNull();
    expect(screen.queryByLabelText("导出 HTML")).toBeNull();
    act(() => useAppStore.getState().updateActiveContent("bad"));
    expect(screen.getByText("Document: /vault/报告.txt")).toBeInTheDocument();
    expect(api.saveMarkdown).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "笔记.md" }));
    expect(screen.getByLabelText("保存")).toBeInTheDocument();
    expect(screen.getByLabelText("源码")).toHaveClass("icon-button--active");
  });

  it("opens a cold-start request received before the listener is ready", async () => {
    const ready = deferred<UnlistenFn>();
    vi.mocked(listen).mockReturnValue(ready.promise);
    render(<MoyueApp />);
    await act(async () => {});

    pending.push("/vault/首次打开 含空格.md");
    await act(async () => { ready.resolve(vi.fn()); });

    expect(await screen.findByText("Document: /vault/首次打开 含空格.md")).toBeInTheDocument();
  });

  it("opens files already queued at startup without restoring the workspace first", async () => {
    pending.push("/vault/startup.md");
    vi.mocked(api.loadSession).mockResolvedValue({ workspaceRoot: "/old-vault" });
    render(<MoyueApp />);
    expect(await screen.findByText("Document: /vault/startup.md")).toBeInTheDocument();
    expect(api.openWorkspace).not.toHaveBeenCalled();
  });

  it("keeps requests received while the saved session is loading", async () => {
    const session = deferred<{}>();
    vi.mocked(api.loadSession).mockReturnValue(session.promise);
    render(<MoyueApp />);
    await waitFor(() => expect(api.loadSession).toHaveBeenCalled());
    await act(async () => {
      pending.push("/vault/during-session.markdown");
      notify?.({ event: "moyue-open-file", id: 1, payload: "/vault/during-session.markdown" });
      session.resolve({});
    });
    expect(await screen.findByText("Document: /vault/during-session.markdown")).toBeInTheDocument();
    expect(api.openFile).toHaveBeenCalledTimes(1);
  });

  it("opens a second request arriving while the first file is being read", async () => {
    const first = deferred<FileContent>();
    pending.push("/vault/first.md");
    vi.mocked(api.openFile).mockImplementation((path) => path === "/vault/first.md" ? first.promise : Promise.resolve(file(path)));
    render(<MoyueApp />);
    await waitFor(() => expect(api.openFile).toHaveBeenCalledWith("/vault/first.md"));
    await act(async () => {
      pending.push("/vault/second.md");
      notify?.({ event: "moyue-open-file", id: 2, payload: "/vault/second.md" });
      first.resolve(file("/vault/first.md"));
    });
    expect(await screen.findByText("Document: /vault/second.md")).toBeInTheDocument();
    expect(useAppStore.getState().tabs).toHaveLength(2);
  });

  it("opens later requests in the running app and continues after a failed file", async () => {
    render(<MoyueApp />);
    await waitFor(() => expect(api.startupFiles).toHaveBeenCalled());
    vi.mocked(api.openFile).mockRejectedValueOnce(new Error("File no longer exists"));
    await act(async () => {
      pending.push("/vault/missing.md", "/vault/next.md");
      notify?.({ event: "moyue-open-file", id: 3, payload: "/vault/next.md" });
    });
    expect(await screen.findByText("Document: /vault/next.md")).toBeInTheDocument();
  });

  it("does not lose startup requests during StrictMode setup and cleanup", async () => {
    pending.push("/vault/strict.md");
    render(<StrictMode><MoyueApp /></StrictMode>);
    expect(await screen.findByText("Document: /vault/strict.md")).toBeInTheDocument();
    expect(api.openFile).toHaveBeenCalledTimes(1);
  });
});
