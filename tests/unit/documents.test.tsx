import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MoyueApp } from "../../src/app/MoyueApp";
import { extensions, isReadable, openBrowserFile, parseDocument } from "../../src/services/documents";
import { useAppStore } from "../../src/stores/appStore";
import config from "../../src-tauri/tauri.conf.json";

const bytes = (value: string) => strToU8(value).slice().buffer;
const archive = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strToU8(data)]))).slice().buffer;

beforeEach(() => {
  useAppStore.setState({ ...useAppStore.getInitialState(), locale: "zh-CN" }, true);
});
afterEach(cleanup);

describe("document formats", () => {
  it("keeps the picker, drop handler and OS associations aligned", () => {
    const associations = config.bundle.fileAssociations;
    expect(associations.flatMap((item) => item.ext).sort()).toEqual([...extensions].sort());
    expect(associations.filter((item) => item.role === "Editor").flatMap((item) => item.ext)).toEqual(["md", "markdown"]);
    for (const ext of extensions) expect(isReadable(`/中文/报告.${ext.toUpperCase()}`)).toBe(true);
    expect(isReadable("/vault.pdf/report.exe")).toBe(false);
  });

  it("reads GBK, UTF-16LE with BOM and unmodified plain text", async () => {
    const text = await parseDocument("书.TXT", new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]).buffer);
    expect(text).toMatchObject({ encoding: "GB18030", content: "中文", reader: { kind: "txt" } });
    const unicode = await parseDocument("书.txt", new Uint8Array([255, 254, 0x2d, 0x4e]).buffer);
    expect(unicode.content).toBe("中");
    const plain = await parseDocument("书.txt", bytes("# 标题\n<img src=x>"));
    expect(plain.content).toBe("# 标题\n<img src=x>");
  });

  it("parses CSV quoted newlines, separators and escaped quotes without evaluating cells", async () => {
    const file = await parseDocument("例.csv", bytes('\ufeff姓名,备注\r\n"甲,乙","两行\n""引号"""\r\n公式,=1+2\r\n'));
    expect(file.reader).toEqual({ kind: "csv", rows: [["姓名","备注"],["甲,乙",'两行\n"引号"'],["公式","=1+2"]] });
    await expect(parseDocument("坏.csv", bytes('a,b\n"broken,b'))).rejects.toThrow("引号");
  });

  it("preserves static HTML in an isolated frame without scripts, refresh, remote images or navigation", async () => {
    const file = await parseDocument("本地.HTM", bytes(
      '<style>h1{color:green}</style><meta http-equiv="refresh" content="0;url=https://example.invalid">' +
      '<h1 onclick="go()">标题</h1><img src="https://example.invalid/p"><script>go()</script>' +
      '<a href="javascript:go()">跳转</a><iframe srcdoc="bad"></iframe>',
    ));
    useAppStore.getState().openTab(file);
    render(<MoyueApp desktop={false} />);
    const frame = document.querySelector('iframe[title="本地.HTM"]')!;
    expect(frame.getAttribute("sandbox")).toBe("");
    const src = frame.getAttribute("srcdoc");
    expect(src).toContain("default-src 'none'");
    expect(src).toContain("<h1>标题</h1>");
    expect(src).toContain("h1{color:green}");
    expect(src).not.toMatch(/<script|onclick|refresh|example\.invalid|javascript:|<iframe/i);
    expect(screen.queryByLabelText("保存")).toBeNull();
  });

  it("uses the EPUB spine, resolves relative images and removes executable chapter markup", async () => {
    const doc = await parseDocument("book.epub", archive({
      "META-INF/container.xml": '<container><rootfile full-path="OPS/book.opf"/></container>',
      "OPS/book.opf": '<package xmlns="urn:test"><manifest><item id="b" href="b.xhtml"/><item id="a" href="dir/a.xhtml"/></manifest>' +
        '<spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
      "OPS/dir/a.xhtml": '<h1>开篇</h1><script>go()</script><img src="../pic%201.png">',
      "OPS/pic 1.png": "test",
      "OPS/b.xhtml": "<h2>结尾</h2>",
    }));
    expect(doc.reader).toMatchObject({ kind: "epub", chapters: [
      { title: "开篇", html: '<h1>开篇</h1><img alt="" src="data:image/png;base64,dGVzdA==">' }, { title: "结尾" },
    ] });
    useAppStore.getState().openTab(doc);
    render(<MoyueApp desktop={false} />);
    fireEvent.click(screen.getByLabelText("下一章"));
    expect(document.querySelector("iframe")?.srcdoc).toContain("<h2>结尾</h2>");
  });

  it("reads multiple XMind JSON sheets and namespaced XMind 8 XML", async () => {
    const modern = await parseDocument("导图.xmind", archive({
      "content.json": JSON.stringify([{ rootTopic: { title: "起点", children: { attached: [{ title: "目标" }] } } },
        { rootTopic: { title: "归档" } }]),
    }));
    expect(modern.reader).toMatchObject({ kind: "xmind", sheets: [
      { title: "起点", children: [{ title: "目标" }] }, { title: "归档" },
    ] });
    const old = await parseDocument("旧版.xmind", archive({
      "content.xml": '<xmap xmlns="urn:test"><sheet><topic><title>原图</title><children><topics>' +
        '<topic><title>子节点</title></topic></topics></children></topic></sheet></xmap>',
    }));
    expect(old.reader).toMatchObject({ kind: "xmind", sheets: [{ title: "原图", children: [{ title: "子节点" }] }] });
  });

  it("extracts formatted DOCX content from an OOXML package", async () => {
    const result = await parseDocument("test.docx", archive({
      "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>墨阅</w:t></w:r></w:p></w:body></w:document>',
    }));
    expect(result.reader).toMatchObject({ kind: "docx", html: "<p><strong>墨阅</strong></p>" });
  });

  it("keeps PDF bytes out of text and rejects bad packages and oversize files", async () => {
    const pdf = await parseDocument("file.pdf", bytes("%PDF-1.4"));
    expect(pdf.content).toBe("");
    expect(pdf.reader?.kind).toBe("pdf");
    expect(pdf.reader?.kind === "pdf" && Array.from(pdf.reader.bytes)).toEqual(Array.from(strToU8("%PDF-1.4")));
    for (const ext of ["docx", "epub", "xmind", "pdf", "exe"]) {
      await expect(parseDocument(`坏.${ext}`, bytes("bad"))).rejects.toThrow();
    }
    const read = vi.fn();
    await expect(openBrowserFile({ name: "大.pdf", size: 128 * 1024 * 1024 + 1, arrayBuffer: read } as File)).rejects.toThrow("128");
    expect(read).not.toHaveBeenCalled();
  });

  it("reads browser selections without the native bridge and recovers after a bad file", async () => {
    render(<MoyueApp desktop={false} />);
    const picker = document.querySelector("input[type=file]")!;
    const good = { name: "sample.txt", size: 7, arrayBuffer: async () => bytes("<b>文本</b>") };
    fireEvent.change(picker, { target: { files: [{ name: "坏.docx", size: 0, arrayBuffer: async () => bytes("") }, good] } });
    expect(await screen.findByText("<b>文本</b>")).toBeInTheDocument();
    expect(screen.getByText(/无法读取 DOCX/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("关闭 sample.txt"));
    fireEvent.drop(document.querySelector(".app-shell")!, { dataTransfer: { files: [good] } });
    expect(await screen.findByText("<b>文本</b>")).toBeInTheDocument();
    expect(screen.queryByText(/无法读取 DOCX/)).toBeNull();
    expect(screen.queryByLabelText("源码")).toBeNull();
  });
});
