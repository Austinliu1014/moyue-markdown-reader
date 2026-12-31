import { unzipSync, type Unzipped } from "fflate";
import type { ReaderDocument, Topic } from "../types/domain";
import { pageBody } from "./documents";

const decoder = new TextDecoder();

export async function parseArchive(ext: string, bytes: Uint8Array): Promise<ReaderDocument> {
  let total = 0;
  let entries = 0;
  try {
    const files = unzipSync(bytes, {
      filter: ({ name, size, originalSize }) => {
        total += Math.max(size, originalSize);
        if (++entries > 10000 || total > 256 * 1024 * 1024) {
          throw new RangeError("压缩包展开后过大，已停止读取。");
        }
        // Mammoth reads the original package. XMind needs only the topic tree.
        return ext === "epub" || (ext === "xmind" && /^content\.(json|xml)$/.test(name));
      },
    });
    if (ext === "epub") return { kind: "epub", chapters: epubChapters(files) };
    if (ext === "xmind") return { kind: "xmind", sheets: xmindSheets(files) };
    const { default: mammoth } = await import("mammoth/mammoth.browser.min.js");
    const result = await mammoth.convertToHtml(
      { arrayBuffer: bytes.slice().buffer },
      { externalFileAccess: false, includeEmbeddedStyleMap: false },
    );
    return { kind: "docx", html: pageBody(result.value) };
  } catch (error) {
    if (error instanceof RangeError) throw error;
    throw new Error(`无法读取 ${ext.toUpperCase()}，请检查文件是否完整、已加密或受版权保护。`);
  }
}

function xml(bytes: Uint8Array) {
  const doc = new DOMParser().parseFromString(decoder.decode(bytes), "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Invalid XML");
  return doc;
}

function elements(node: Document | Element, name: string) {
  return Array.from(node.getElementsByTagNameNS("*", name));
}

function packagePath(base: string, ref: string) {
  const url = new URL(ref, "https://book.invalid/" + base);
  if (url.origin !== "https://book.invalid") return "";
  return decodeURIComponent(url.pathname.slice(1));
}

function imageSource(path: string, data: Uint8Array) {
  const kind = path.split(".").pop()?.toLowerCase();
  if (!kind || !["jpg", "jpeg", "png", "webp", "gif", "avif", "svg"].includes(kind)) return "";
  let encoded = "";
  // Non-final chunks must be multiples of three for independent Base64 encoding.
  for (let i = 0; i < data.length; i += 24576) {
    encoded += btoa(String.fromCharCode(...data.subarray(i, i + 24576)));
  }
  const mime = kind === "jpg" ? "jpeg" : kind === "svg" ? "svg+xml" : kind;
  return `data:image/${mime};base64,${encoded}`;
}

function epubChapters(files: Unzipped) {
  const container = xml(files["META-INF/container.xml"]);
  const root = elements(container, "rootfile")[0].getAttribute("full-path")!;
  const opf = xml(files[root]);
  const manifest = new Map(elements(opf, "item").map((item) => [
    item.getAttribute("id"), packagePath(root, item.getAttribute("href")!),
  ]));
  const chapters: { title: string; html: string }[] = [];
  let expanded = 0;
  for (const ref of elements(opf, "itemref")) {
    const path = manifest.get(ref.getAttribute("idref"));
    if (!path || !files[path]) throw new Error("Missing chapter");
    expanded += files[path].length;
    if (expanded > 256 * 1024 * 1024) throw new RangeError("书籍内容过大，已停止读取。");
    const page = document.createElement("template");
    page.innerHTML = decoder.decode(files[path]);
    const body = page.content;
    const title = body.querySelector("h1,h2,h3")?.textContent?.trim()
      || body.querySelector("title")?.textContent?.trim() || String(chapters.length + 1);
    for (const img of body.querySelectorAll("img, image")) {
      const src = img.getAttribute("src") || img.getAttribute("href") || img.getAttribute("xlink:href");
      if (!src || src.startsWith("data:")) continue;
      const key = packagePath(path, src);
      if (!files[key]) continue;
      expanded += files[key].length;
      if (expanded > 256 * 1024 * 1024) throw new RangeError("书籍插图过大，已停止读取。");
      const image = document.createElement("img");
      image.alt = img.getAttribute("alt") || "";
      image.src = imageSource(key, files[key]);
      if (img.localName === "image" && img.closest("svg")) img.closest("svg")!.replaceWith(image);
      else img.replaceWith(image);
    }
    chapters.push({ title, html: pageBody(page.innerHTML) });
  }
  if (!chapters.length) throw new Error("Empty spine");
  return chapters;
}

interface JsonTopic {
  title?: string;
  children?: Record<string, JsonTopic[]>;
}

function jsonTopic(topic: JsonTopic, depth = 0): Topic {
  if (depth > 100) throw new RangeError("主题层级超过 100 层。");
  const children = Object.values(topic.children ?? {}).flat();
  return { title: String(topic.title || "…"), children: children.map((child) => jsonTopic(child, depth + 1)) };
}

function childrenOf(node: Element, name: string) {
  return Array.from(node.children).filter((child) => child.localName === name);
}

function xmlTopic(node: Element, depth = 0): Topic {
  if (depth > 100) throw new RangeError("主题层级超过 100 层。");
  const children = childrenOf(node, "children")
    .flatMap((child) => childrenOf(child, "topics"))
    .flatMap((group) => childrenOf(group, "topic"));
  return {
    title: childrenOf(node, "title")[0]?.textContent || "…",
    children: children.map((child) => xmlTopic(child, depth + 1)),
  };
}

function xmindSheets(files: Unzipped): Topic[] {
  const sheets: Topic[] = files["content.json"]
    ? JSON.parse(decoder.decode(files["content.json"])).map((sheet: { rootTopic: JsonTopic }) => jsonTopic(sheet.rootTopic))
    : elements(xml(files["content.xml"]), "sheet").map((sheet) => xmlTopic(childrenOf(sheet, "topic")[0]));
  if (!sheets.length) throw new Error("Missing topics");
  return sheets;
}
