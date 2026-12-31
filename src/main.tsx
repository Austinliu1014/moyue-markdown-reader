import React from "react";
import ReactDOM from "react-dom/client";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { isTauri } from "./services/tauri";
import "./styles/index.css";

const rootElement = document.getElementById("root");

function renderStartupError(error: unknown) {
  if (!rootElement) return;
  rootElement.innerHTML = `
    <main class="startup-error">
      <h1>墨阅启动失败</h1>
      <p>前端初始化时发生错误，下面是可复制的诊断信息。</p>
      <pre>${escapeHtml(error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ""}` : String(error))}</pre>
    </main>
  `;
}

window.addEventListener("error", (event) => renderStartupError(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => renderStartupError(event.reason));

if (!rootElement) {
  renderStartupError("Missing #root element");
} else {
  import("./app/MoyueApp")
    .then(({ MoyueApp }) => {
      ReactDOM.createRoot(rootElement).render(
        <React.StrictMode>
          <AppErrorBoundary>
            <MoyueApp desktop={isTauri()} />
          </AppErrorBoundary>
        </React.StrictMode>,
      );
    })
    .catch(renderStartupError);
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
