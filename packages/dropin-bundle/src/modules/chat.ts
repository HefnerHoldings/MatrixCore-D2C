// Chat-modul. Modul-fasade over storefront-chat-widget (#2501). I stedet
// for å duplisere widget-koden laster vi den eksisterende, ferdig-
// hostede `widget.js` fra admin-API-et som en <script>-tag. Det gir
// CSP-vennlig lasting (samme origin som API-base) og betyr at vi
// arver oppdateringer i widgeten automatisk.

import type { ModuleContext } from "../core/module-loader";

export interface ChatApi {
  open(): void;
  close(): void;
  ready(): Promise<void>;
}

const WIDGET_ID = "matrixcore-helpdesk-widget";

function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") return reject(new Error("no document"));
    const existing = document.querySelector(`script[data-mc-chat-loader]`);
    if (existing) { resolve(); return; }
    const s = document.createElement("script");
    s.src = url; s.async = true; s.setAttribute("data-mc-chat-loader", "1");
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("chat-widget load failed"));
    document.head.appendChild(s);
  });
}

function clickWidgetButton(): void {
  const root = document.getElementById(WIDGET_ID);
  const btn = root?.querySelector("button");
  if (btn instanceof HTMLElement) btn.click();
}

export function install(ctx: ModuleContext): ChatApi {
  const url = `${ctx.config.apiBase}/api/storefront/v1/chat/widget.js?frontId=${encodeURIComponent(ctx.config.frontId)}`;
  const loading = loadScript(url).catch((err) => {
    // eslint-disable-next-line no-console
    console.warn("[MatrixCORE] chat-widget kunne ikke lastes", err);
  });

  ctx.bus.emit("chat:loading", { url });

  return {
    ready: () => loading,
    async open() { await loading; clickWidgetButton(); ctx.bus.emit("chat:opened", {}); },
    close() {
      const root = document.getElementById(WIDGET_ID);
      const closeBtn = root?.querySelector("div > button");
      if (closeBtn instanceof HTMLElement) closeBtn.click();
      ctx.bus.emit("chat:closed", {});
    },
  };
}
