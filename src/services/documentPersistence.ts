import type { FileContent, SessionState } from "../types/domain";

type WriteFile = (path: string, content: string) => Promise<FileContent>;

// Save requests for different files may run together, but a slower request
// for the same path must never finish after (and overwrite) a newer write.
export function createDocumentSaveQueue(write: WriteFile) {
  const pending = new Map<string, { content: string; promise: Promise<FileContent> }>();

  return (path: string, content: string): Promise<FileContent> => {
    const previous = pending.get(path);
    if (previous?.content === content) return previous.promise;

    const promise = (previous ? previous.promise.catch(() => undefined) : Promise.resolve())
      .then(() => write(path, content))
      .finally(() => {
        if (pending.get(path)?.promise === promise) pending.delete(path);
      });
    pending.set(path, { content, promise });
    return promise;
  };
}

export async function restoreDocumentTabs(
  session: Partial<SessionState> | undefined,
  open: (path: string) => Promise<FileContent>,
  addTab: (file: FileContent) => void,
  isCancelled: () => boolean,
): Promise<string | undefined> {
  const paths = Array.isArray(session?.openTabs) ? session.openTabs : [];
  const restored = new Map<string, string>();
  for (const path of new Set(paths)) {
    if (isCancelled()) return;
    if (typeof path !== "string" || !path) continue;
    try {
      const file = await open(path);
      if (isCancelled()) return;
      addTab(file);
      restored.set(path, file.path);
    } catch {
      // A moved or deleted document should not prevent the others reopening.
    }
  }
  return restored.get(session?.activePath ?? "") ?? Array.from(restored.values()).at(-1);
}
