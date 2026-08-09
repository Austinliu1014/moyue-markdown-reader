import { convertFileSrc } from "@tauri-apps/api/core";

export function dirname(path: string) {
  const normalized = path.replaceAll("\\", "/");
  const index = normalized.lastIndexOf("/");
  return index <= 0 ? "/" : normalized.slice(0, index);
}

export function basename(path: string) {
  return path.replaceAll("\\", "/").split("/").filter(Boolean).pop() ?? path;
}

export function normalizeRelativePath(path: string) {
  const segments: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") segments.pop();
    else segments.push(part);
  }
  return segments.join("/");
}

export function resolveMarkdownAsset(src: string, currentFilePath?: string) {
  if (!src || /^(https?:|mailto:|tel:|#)/i.test(src)) return src;
  if (/^(javascript:|data:text\/html)/i.test(src)) return "";
  const decoded = decodeURI(src);
  const absolute =
    decoded.startsWith("/") || /^[A-Za-z]:[\\/]/.test(decoded)
      ? decoded
      : `${dirname(currentFilePath ?? "")}/${decoded}`;
  return convertFileSrc(absolute);
}

export function makeRelativePath(root: string, path: string) {
  const cleanRoot = root.replaceAll("\\", "/").replace(/\/$/, "");
  const cleanPath = path.replaceAll("\\", "/");
  return cleanPath.startsWith(cleanRoot)
    ? cleanPath.slice(cleanRoot.length).replace(/^\//, "")
    : cleanPath;
}
