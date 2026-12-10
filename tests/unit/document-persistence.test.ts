import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDocumentSaveQueue, restoreDocumentTabs } from "../../src/services/documentPersistence";
import { useAppStore } from "../../src/stores/appStore";
import type { FileContent } from "../../src/types/domain";

function file(path: string, content = "original"): FileContent {
  return { path, relativePath: path.split("/").at(-1)!, content, size: content.length, modified: 1, encoding: "UTF-8", lineEnding: "LF" };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

describe("Markdown save queue", () => {
  it("deduplicates identical writes and queues later edits for the same file", async () => {
    const first = deferred<FileContent>();
    const write = vi.fn((path: string, content: string) =>
      content === "first" ? first.promise : Promise.resolve(file(path, content)),
    );
    const save = createDocumentSaveQueue(write);
    const pending = save("/A.md", "first");
    expect(save("/A.md", "first")).toBe(pending);
    const next = save("/A.md", "next");
    await save("/B.md", "other file");
    expect(write.mock.calls).toEqual([["/A.md", "first"], ["/B.md", "other file"]]);
    first.resolve(file("/A.md", "first"));
    expect((await next).content).toBe("next");
    expect(write).toHaveBeenLastCalledWith("/A.md", "next");
  });

  it("does not block a newer save when the previous write fails", async () => {
    const first = deferred<FileContent>();
    const save = createDocumentSaveQueue((path, content) =>
      content === "first" ? first.promise : Promise.resolve(file(path, content)),
    );
    const pending = save("/A.md", "first");
    const next = save("/A.md", "next");
    const failure = expect(pending).rejects.toThrow("disk unavailable");
    first.reject(new Error("disk unavailable"));
    await failure;
    await expect(next).resolves.toMatchObject({ content: "next" });
  });
});

describe("restoreDocumentTabs", () => {
  it("restores saved ordering, skips unusable paths and returns the previous active path", async () => {
    const paths: string[] = [];
    const open = vi.fn(async (path: string) => {
      if (path === "/missing.md") throw new Error("missing");
      return file(path === "/alias.md" ? "/A.md" : path);
    });
    const active = await restoreDocumentTabs(
      { openTabs: ["/alias.md", "/missing.md", "/alias.md", "/B.md"], activePath: "/alias.md" },
      open, (entry) => paths.push(entry.path), () => false,
    );
    expect(open).toHaveBeenCalledTimes(3);
    expect(paths).toEqual(["/A.md", "/B.md"]);
    expect(active).toBe("/A.md");
  });

  it("does not publish a tab after the app unmounts", async () => {
    const pending = deferred<FileContent>();
    let cancelled = false;
    const addTab = vi.fn();
    const restoring = restoreDocumentTabs({ openTabs: ["/A.md"] }, () => pending.promise, addTab, () => cancelled);
    cancelled = true;
    pending.resolve(file("/A.md"));
    await expect(restoring).resolves.toBeUndefined();
    expect(addTab).not.toHaveBeenCalled();
  });
});

describe("tab edits", () => {
  beforeEach(() => useAppStore.setState(useAppStore.getInitialState(), true));

  it("keeps edits typed after a save started, including after switching tabs", () => {
    const store = useAppStore.getState();
    store.openTab(file("/A.md"));
    store.updateActiveContent("sent to disk");
    store.updateActiveContent("typed while saving");
    store.openTab(file("/B.md"));
    store.markSaved(file("/A.md", "sent to disk"));
    expect(useAppStore.getState().activePath).toBe("/B.md");
    expect(useAppStore.getState().tabs[0]).toMatchObject({
      content: "typed while saving", originalContent: "sent to disk",
    });
    store.markSaved(file("/A.md", "typed while saving"));
    expect(useAppStore.getState().tabs[0].originalContent).toBe("typed while saving");
  });

  it("does not discard dirty text when opening the same file a second time", () => {
    const store = useAppStore.getState();
    store.openTab(file("/A.md"));
    store.updateActiveContent("not saved yet");
    store.openTab(file("/A.md", "other version on disk"));
    expect(useAppStore.getState().tabs).toHaveLength(1);
    expect(useAppStore.getState().tabs[0].content).toBe("not saved yet");
  });
});
