import Papa from "papaparse";
import type { FileContent, ReaderDocument } from "../types/domain";

export const extensions = ["md", "markdown", "epub", "pdf", "txt", "docx", "csv", "xmind", "html", "htm"];
export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);
export const isReadable = (path: string) => extensions.includes(extension(path));
const fileLimit = 128 * 1024 * 1024;

function extension(path: string) {
  return /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? "";
}

function decodeText(bytes: Uint8Array) {
  const bom = (bytes[0] << 8) | bytes[1];
  const encodings = bom === 0xfffe ? ["utf-16le"] : bom === 0xfeff ? ["utf-16be"] : ["utf-8", "gb18030"];
  for (const encoding of encodings) {
    try {
      const content = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      return { content, encoding: encoding.toUpperCase() };
    } catch {
      // Older Chinese text and spreadsheets often use GBK/GB18030.
    }
  }
  throw new Error("无法识别文本编码，请转换为 UTF-8 后重试。");
}

export async function openBrowserFile(file: File): Promise<FileContent> {
  if (!isReadable(file.name)) throw new Error(`不支持该文件格式 · ${file.name}`);
  if (file.size > fileLimit) throw new Error("文件超过 128 MiB 阅读上限");
  return parseDocument(file.name, await file.arrayBuffer(), file.lastModified);
}

export async function parseDocument(path: string, data: ArrayBuffer, modified = Date.now()): Promise<FileContent> {
  const ext = extension(path);
  const bytes = new Uint8Array(data);
  const relativePath = path.split(/[\\/]/).at(-1)!;
  const file = { path, relativePath, size: bytes.length, modified, lineEnding: "", encoding: "", content: "" };
  if (!isReadable(path)) throw new Error(`不支持该文件格式 · ${relativePath}`);
  if (["epub", "docx", "xmind"].includes(ext)) {
    const { parseArchive } = await import("./archives");
    return { ...file, reader: await parseArchive(ext, bytes) };
  }
  if (ext === "pdf") {
    if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-")) {
      throw new Error("无法识别 PDF 文件，请检查文件是否完整。");
    }
    return { ...file, reader: { kind: "pdf", bytes } };
  }
  const { content, encoding } = decodeText(bytes);
  if (isMarkdown(path)) return { ...file, encoding, content };
  let reader: ReaderDocument;
  if (ext === "csv") {
    const parsed = Papa.parse<string[]>(content, { skipEmptyLines: true, delimitersToGuess: [",", "\t", ";", "|"] });
    if (parsed.errors.some((error) => error.type === "Quotes")) throw new Error("CSV 引号不匹配，请检查文件。");
    reader = { kind: "csv", rows: parsed.data };
  } else if (ext === "txt") {
    return { ...file, encoding, content, reader: { kind: "txt" } };
  } else {
    reader = { kind: "html", html: pageBody(content) };
  }
  return { ...file, encoding, reader };
}

// Parse in an inert template. The result is only rendered in a sandboxed, offline srcdoc frame.
export function pageBody(source: string) {
  const template = document.createElement("template");
  template.innerHTML = source;
  const body = template.content;
  body.querySelectorAll("script,iframe,frame,object,embed,base,link,meta,title,template,portal").forEach((node) => node.remove());
  for (const node of body.querySelectorAll("*")) {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.localName.toLowerCase();
      if (name.startsWith("on") || ["ping", "target", "srcset", "action", "formaction", "srcdoc"].includes(name)
        || (name === "href" && !attr.value.startsWith("#"))
        || (name === "src" && !/^data:image\//i.test(attr.value))) {
        node.removeAttributeNode(attr);
      }
    }
  }
  return template.innerHTML;
}
