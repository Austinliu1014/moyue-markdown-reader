# 墨阅 Moyue Reader

墨阅 0.3.0 提供桌面应用和可离线使用的单文件网页版。两端共用文档阅读器，文件在本机处理。桌面版保留 Markdown 编辑、自动保存、知识库和 HTML 导出。

## 下载安装

已发布版本可从 [GitHub Releases](https://github.com/Austinliu1014/moyue-markdown-reader/releases/latest) 下载。请核对发行页的版本号，开发版可按下方步骤从源码构建。

- **Apple 芯片 Mac**　打开 DMG，把墨阅拖入「应用程序」。升级前请先保存文件并退出旧版。本机测试包使用临时签名，未经过 Apple 公证。
- **离线网页版**　用浏览器直接打开单文件 HTML。无需安装或启动本地服务。
- 其他平台可参考下方源码构建说明。

## 浏览和排版

打开文档后，可在右上角切换浏览方式。点击「Aa」进入阅读设置，可实时预览、关闭护眼底色或恢复默认排版。

- Markdown 预览、TXT、EPUB、DOCX、HTML 和 PDF 支持上下滑动、单页、双页与覆盖翻页。翻页可用页面按钮、左右方向键、Page Up / Page Down 或横向滑动。系统启用减少动态效果时跳过覆盖动画。
- EPUB 可以按章显示，也可上下滚动跨章阅读。Word 和本地网页可以切回原版。重排时保留正文、表格与内嵌图片，忽略原页面自定义样式。原版仍使用隔离框架。
- 字号可调至 12–40 px，字距 0–6 px，行距 1.2–2.6 倍，段距 0–2.5 em，阅读宽度 420–1440 px。护眼底色可选米纸、杏仁、豆绿、雾蓝、浅藤和夜墨，也可以自定义颜色。阅读设置不会改写文档。
- PDF 保持固定版面，用缩放调整大小，护眼底色可能改变图片显示颜色。CSV 和 XMind 在分页与连续浏览之间切换。表格单元格、代码和固定版式不按普通段落重排。
- 桌面版将偏好存入会话。网页版仅在浏览器允许时本地保留显示偏好，刷新后需重新选择文件。

## 打开文档

桌面版可选择文件、拖入窗口、从知识库文件树或最近记录中打开，也可以在 Finder 中选「打开方式 → 墨阅」。新增类型以可选阅读器身份注册。知识库的正文索引、标签、反向链接和图谱仍以 Markdown 为范围。为保护本地网页，导出同名 HTML 遇到现有文件时会停止并提示。

网页版可以选择多个本地文件或拖入网页，点击标签切换文档。网页版提供只读预览、字体大小、阅读宽度和主题设置，关闭或刷新后需重新选择文件。桌面端的文件夹授权、知识库、写入与自动保存仅在桌面版提供。

| 格式 | 阅读方式 |
| --- | --- |
| Markdown（.md、.markdown） | 桌面端可编辑和分屏，网页版只读 |
| EPUB | 按书脊顺序切换章节，显示正文和常见内嵌图片 |
| PDF | 按页显示、页码跳转、缩放，内置字符映射和解码资源 |
| TXT | 保留原有换行与标记，按纯文本显示 |
| DOCX | 显示正文、标题、列表、表格和常见内嵌图片，复杂版式会重排 |
| CSV | 表格阅读，每页 100 行，支持引号、字段内换行和常见分隔符 |
| XMind | 读取新旧两种文件内的 JSON 或 XML，按可折叠主题树显示，支持切换画布，不还原原图布局 |
| HTML（.html、.htm） | 隔离显示静态内容和内嵌样式，禁用脚本、表单提交和外部资源。相邻文件夹中的图片与样式表不会自动读入 |

新增格式和浏览器选取的文件限制为单个 128 MiB。压缩文档按目录声明的展开大小限制为 256 MiB、最多 10,000 项。TXT、CSV、HTML 可读取 UTF-8、带 BOM 的 UTF-16 和常见 GBK/GB18030 文本。暂不支持加密或受 DRM 保护的内容。PDF 浏览器端可能退回主线程渲染，复杂页面会需要更多时间。文件较多时可关闭不需要的只读标签，释放文档数据。

## 构建离线网页版

```bash
npm ci
npm run build:web
```

构建生成 `dist-web/index.html`，可单独复制、重命名或直接用浏览器打开，无需本地服务。开发时运行 `npm run dev`，在浏览器访问 Vite 输出的地址。

## 桌面版日常使用

- 打开一个 Markdown 文件，或选择一个文件夹作为本地知识库。
- 编辑后可以直接切换标签。墨阅会自动保存仍打开的 Markdown 文档，也可以用 `Cmd+S`（macOS）或 `Ctrl+S`（Windows/Linux）立即保存当前文档。
- 重新打开墨阅时会尝试恢复上一次的标签和活动文件。已移动或删除的文件会跳过。

## 功能截图位置

运行 `npm run tauri dev` 后可在应用首页、三栏阅读界面、图谱视图和设置中心截图。建议保存到 `docs/screenshots/`。

## 技术架构

- `src/app`：应用壳、三栏布局、命令入口和会话串联。
- `src/features`：编辑器、阅读器、文件树、搜索、图谱、属性面板和设置。
- `src/markdown`：Markdown-it 渲染器、Obsidian WikiLink/嵌入/Callout 扩展、路径解析和 DOMPurify 安全过滤。
- `src/stores`：Zustand 状态与会话快照。
- `src-tauri/src`：Tauri 命令、授权边界、文件系统、安全写入、SQLite FTS5 索引和图谱数据。

## 环境要求

- Node.js 22 或更新版本。
- npm 11 或更新版本。
- Rust 1.96 或更新版本。
- macOS 12+ 推荐，Apple Silicon 已作为优先开发目标。
- Windows 10/11 需要 WebView2。

## 安装依赖

```bash
npm install
```

## macOS 开发步骤

```bash
npm run tauri dev
```

## Windows 开发步骤

```bash
npm install
npm run tauri dev
```

## 开发启动

前端独立调试：

```bash
npm run dev
```

桌面应用调试：

```bash
npm run tauri dev
```

## 运行测试

```bash
npm test
cd src-tauri && cargo test
```

## 构建安装包

macOS 本地未签名构建：

```bash
npm run tauri build
```

构建产物位于 `src-tauri/target/release/bundle/`。没有开发者证书时，`.app` 和 `.dmg` 可以本地运行但不会通过 Gatekeeper 公证。正式发布需要 Apple Developer ID 证书，并按 Tauri 官方流程配置签名、公证和 staple。

Windows 构建使用同一命令：

```bash
npm run tauri build
```

配置中已包含文档文件关联、安装包目标和 WebView2 下载引导。

## Markdown 兼容范围

已实现：标题、段落、强调、删除线、列表、引用、分割线、链接、自动链接、代码块、表格、任务列表、脚注、定义列表、图片、KaTeX 数学公式、Mermaid 安全渲染、Frontmatter 解析和 HTML 安全过滤。

## Obsidian 语法兼容范围

已实现：`[[WikiLink]]`、`[[目标|别名]]`、`[[目标#标题]]`、`![[嵌入]]`、Callout、Frontmatter tags/aliases、标签识别、反向链接和图谱关系。循环嵌入会以嵌入卡片呈现来源标记，不会递归读取任意本地文件。

## 安全设计

- Tauri Capability 只启用核心、对话框、文件、剪贴板、打开外部链接和本地 store 所需权限。
- Rust 文件命令只允许访问用户主动选择的文件或知识库目录。
- Markdown 默认不执行脚本，DOMPurify 过滤 `script`、事件属性、危险 URL 和默认 iframe。
- 外部链接交给系统浏览器。
- 保存 Markdown 使用临时文件加原子替换。
- SQLite 只保存路径、元数据、索引、链接、标签、收藏、最近打开和会话状态，不把数据库作为正文唯一来源。
- 日志目录存在，但当前实现不记录 Markdown 正文。

## 数据保存位置

应用配置保存在系统应用数据目录：

- `settings.json`：预留设置导入导出。
- `workspaces.json`：预留多知识库清单。
- `session.json`：当前会话。
- `themes/`：自定义主题目录。
- `cache/`：缓存目录。
- `indexes/moyue.sqlite3`：SQLite/FTS5 索引。
- `logs/`：日志目录。

## 常见问题

如果打开文件提示无权限，请通过应用内“打开文件”或“打开文件夹”重新授权路径。墨阅不会默认申请全磁盘访问。

如果 Mermaid 图表显示错误，卡片中会显示 Mermaid 返回的错误信息，源文件不会被修改。

如果 Markdown 文件不是 UTF-8，当前版本会提示编码错误。后续版本可增加编码选择保存。

## 已知限制

- 第一版关系图谱使用轻量 SVG 环形布局，适合本地快速查看；超大知识库会限制节点数量。
- Frontmatter 属性面板当前可查看，编辑属性建议在源码模式完成。
- Git 状态、拖放移动、快捷键自定义冲突检测和差异查看已有结构入口，后续可继续增强。

## 发布流程

1. `npm test`
2. `npm run typecheck`
3. `npm run build` 和 `npm run build:web`
4. `cd src-tauri && cargo test`
5. `npm run tauri build`
6. 使用平台证书签名并发布。

## 许可证说明

项目代码采用 [MIT 许可证](LICENSE)。[第三方许可说明](THIRD_PARTY_LICENSES.md)列出了安装包和网页版依赖的许可文件位置。
