/// <reference types="vite/client" />

declare module "markdown-it-task-lists";
declare module "markdown-it-deflist";
declare module "markdown-it-container";
declare module "markdown-it-attrs";
declare module "mammoth/mammoth.browser.min.js" {
  import mammoth from "mammoth";
  export default mammoth;
}

interface Window {
  __TAURI_INTERNALS__?: unknown;
}
