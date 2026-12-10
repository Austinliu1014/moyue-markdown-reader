# 墨阅 Markdown Reader

墨阅是一款本地优先的 Markdown 桌面应用，使用 Tauri 2、Rust、React、TypeScript、Vite、Zustand、Tailwind CSS、Radix UI 和 CodeMirror 6 构建。第一版聚焦高质量阅读，同时提供知识库文件树、源码编辑、自动保存、全文搜索、标签、反向链接、关系图谱、会话恢复、HTML 导出和打印。

## 安装与日常使用

从 [GitHub Releases](https://github.com/Austinliu1014/moyue-markdown-reader/releases/latest) 下载 Apple Silicon Mac 安装包。其他平台可参考下方源码构建说明。

- 打开一个 Markdown 文件，或选择一个文件夹作为本地知识库。
- 编辑后可以直接切换标签；墨阅会自动保存仍打开的文档，也可以用 `Cmd+S`（macOS）或 `Ctrl+S`（Windows/Linux）立即保存当前文档。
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

配置中已包含 Markdown 文件关联、安装包目标和 WebView2 下载引导。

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
3. `npm run build`
4. `cd src-tauri && cargo test`
5. `npm run tauri build`
6. 使用平台证书签名并发布。

## 许可证说明

项目代码默认采用 MIT 许可证。第三方依赖许可证请通过包管理器生成 `THIRD_PARTY_LICENSES.md` 后随安装包发布。
