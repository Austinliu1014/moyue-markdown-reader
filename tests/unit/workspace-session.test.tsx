import { act, fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MoyueApp } from "../../src/app/MoyueApp";
import { useAppStore } from "../../src/stores/appStore";
import type { FileContent } from "../../src/types/domain";

const mocks = vi.hoisted(() => ({
  loadSession: vi.fn(), openFile: vi.fn(), startupFiles: vi.fn(), saveMarkdown: vi.fn(), saveSession: vi.fn(),
}));
vi.mock("../../src/services/tauri", () => ({
  api: {
    ...mocks,
    getBacklinks: vi.fn(async () => []),
    listWorkspaces: vi.fn(async () => []),
    recentFiles: vi.fn(async () => []),
  },
  chooseDocumentFile: vi.fn(),
  chooseWorkspaceFolder: vi.fn(),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: vi.fn(async () => () => {}) }),
}));
vi.mock("../../src/features/graph/GraphPanel", () => ({ GraphPanel: () => null }));
vi.mock("../../src/features/settings/SettingsDialog", () => ({ SettingsDialog: () => null, ReadingModeSelect: () => null }));

function file(path: string, content = "original"): FileContent {
  return { path, relativePath: path.split("/").at(-1)!, content, size: content.length, modified: 1, encoding: "UTF-8", lineEnding: "LF" };
}

describe("Moyue desktop session", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    useAppStore.setState(useAppStore.getInitialState(), true);
    mocks.loadSession.mockResolvedValue({ openTabs: ["/A.md", "/B.md"], activePath: "/A.md", mode: "edit" });
    mocks.openFile.mockImplementation(async (path: string) => file(path));
    mocks.startupFiles.mockResolvedValue([]);
    mocks.saveSession.mockResolvedValue(undefined);
    mocks.saveMarkdown.mockImplementation(async (path: string, content: string) => file(path, content));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("restores tabs, saves a background edit and supports Cmd/Ctrl+S", async () => {
    await act(async () => { render(<MoyueApp />); });
    expect(useAppStore.getState().activePath).toBe("/A.md");
    act(() => useAppStore.getState().updateActiveContent("background edit"));
    fireEvent.click(screen.getByRole("button", { name: "B.md" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
    expect(mocks.saveMarkdown).toHaveBeenCalledWith("/A.md", "background edit");
    expect(mocks.saveSession).toHaveBeenLastCalledWith(expect.objectContaining({ activePath: "/B.md" }));

    act(() => useAppStore.getState().updateActiveContent("shortcut edit"));
    await act(async () => { fireEvent.keyDown(window, { key: "s", metaKey: true }); });
    expect(mocks.saveMarkdown).toHaveBeenCalledWith("/B.md", "shortcut edit");
  });

  it("keeps the previous library and saves Markdown edits while reading a Finder document", async () => {
    mocks.loadSession.mockResolvedValueOnce({ workspaceRoot: "/vault", openTabs: ["/vault/A.md"], mode: "edit" });
    mocks.startupFiles.mockResolvedValueOnce(["/notes.txt"]);
    mocks.openFile.mockImplementation(async (path: string) =>
      path.endsWith(".txt") ? { ...file(path), reader: { kind: "txt" } } : file(path),
    );
    await act(async () => { render(<MoyueApp />); });
    expect(useAppStore.getState().activePath).toBe("/notes.txt");
    fireEvent.click(screen.getByRole("button", { name: "A.md" }));
    act(() => useAppStore.getState().updateActiveContent("edited"));
    fireEvent.click(screen.getByRole("button", { name: "notes.txt" }));
    await act(async () => {
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      await vi.advanceTimersByTimeAsync(1300);
    });
    expect(mocks.saveMarkdown).toHaveBeenCalledTimes(1);
    expect(mocks.saveMarkdown).toHaveBeenCalledWith("/vault/A.md", "edited");
    expect(mocks.saveSession).toHaveBeenLastCalledWith(expect.objectContaining({
      workspaceRoot: "/vault", activePath: "/notes.txt", openTabs: ["/vault/A.md", "/notes.txt"],
    }));
  });

  it("gives a file opened from Finder priority over the restored active tab", async () => {
    mocks.startupFiles.mockResolvedValueOnce(["/Finder.md"]);
    await act(async () => { render(<MoyueApp />); });
    expect(useAppStore.getState().tabs.map((tab) => tab.path)).toEqual(["/A.md", "/B.md", "/Finder.md"]);
    expect(useAppStore.getState().activePath).toBe("/Finder.md");
  });
});
