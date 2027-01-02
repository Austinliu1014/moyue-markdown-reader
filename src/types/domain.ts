import type { ReadingPreferences } from "../features/reader/reading";

export type Locale = "zh-CN" | "en";
export type EditorMode = "read" | "edit" | "split";
export type SidebarPanel =
  | "files"
  | "search"
  | "tags"
  | "favorites"
  | "recent"
  | "workspaces"
  | "graph";

export interface FileNode {
  name: string;
  path: string;
  relativePath: string;
  isDir: boolean;
  extension?: string;
  size: number;
  modified: number;
  favorite: boolean;
  children: FileNode[];
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  root: string;
  createdAt: string;
  lastOpenedAt: string;
  fileCount: number;
  attachmentCount: number;
  indexStatus: string;
  htmlTrusted: boolean;
}

export interface WorkspaceRecord {
  root: string;
  name: string;
  createdAt: string;
  lastOpenedAt: string;
  fileCount: number;
}

export interface RecentFile {
  path: string;
  relativePath: string;
  title: string;
  openedAt: string;
}

export interface WorkspaceData {
  workspace: WorkspaceSummary;
  tree: FileNode[];
  tags: TagInfo[];
  links: LinkInfo[];
  graph: GraphData;
}

export interface Topic {
  title: string;
  children: Topic[];
}

export type ReaderDocument =
  | { kind: "txt" }
  | { kind: "csv"; rows: string[][] }
  | { kind: "pdf"; bytes: Uint8Array }
  | { kind: "html" | "docx"; html: string }
  | { kind: "epub"; chapters: { title: string; html: string }[] }
  | { kind: "xmind"; sheets: Topic[] };

export interface FileContent {
  reader?: ReaderDocument;
  path: string;
  relativePath: string;
  content: string;
  size: number;
  modified: number;
  encoding: string;
  lineEnding: string;
}

export interface SearchResult {
  path: string;
  relativePath: string;
  title: string;
  snippet: string;
  rank: number;
  modified: number;
}

export interface TagInfo {
  tag: string;
  count: number;
}

export interface LinkInfo {
  sourcePath: string;
  target: string;
  kind: "wiki" | "embed" | "markdown" | "url";
  line: number;
  context: string;
}

export interface GraphNode {
  id: string;
  label: string;
  path: string;
  relativePath: string;
  group: string;
  tags: string[];
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface DocumentStats {
  words: number;
  characters: number;
  lines: number;
  readingMinutes: number;
}

export interface OutlineItem {
  id: string;
  text: string;
  level: number;
  line: number;
}

export interface DocumentMetadata {
  title: string;
  frontmatter: Record<string, unknown>;
  tags: string[];
  aliases: string[];
  links: LinkInfo[];
  outline: OutlineItem[];
}

export interface SessionState extends ReadingPreferences {
  workspaceRoot?: string;
  openTabs: string[];
  activePath?: string;
  mode: EditorMode;
  sidebarPanel: SidebarPanel;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  locale: Locale;
  theme: "light" | "dark" | "system" | "sepia" | "contrast";
}
