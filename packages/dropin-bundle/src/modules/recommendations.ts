// Recommendations-modul. Henter en liste anbefalte produkter for en
// gitt slot (f.eks. `homepage-hero`, `pdp-related`, `cart-upsell`) og
// rendrer dem inn i et `data-matrixcore-recommendations`-element.

import type { ModuleContext } from "../core/module-loader";
import { loadModule } from "../core/module-loader";
import type { CartApi } from "./cart";

export interface RecProduct {
  sku: string;
  title: string;
  priceFormatted: string;
  imageUrl?: string | null;
  url?: string;
}

export interface RecApi {
  fetch(slot: string, opts?: Record<string, unknown>): Promise<RecProduct[]>;
  mount(el: HTMLElement, opts: { slot: string } & Record<string, unknown>): Promise<void>;
}

function escHtml(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function install(ctx: ModuleContext): RecApi {
  async function fetchSlot(slot: string, opts: Record<string, unknown> = {}): Promise<RecProduct[]> {
    const qs = new URLSearchParams({ slot, ...Object.fromEntries(
      Object.entries(opts).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]),
    )}).toString();
    try {
      const res = await ctx.transport.get<{ items: RecProduct[] }>(`/api/storefront/v1/recommendations?${qs}`);
      return Array.isArray(res?.items) ? res.items : [];
    } catch { return []; }
  }

  async function mount(el: HTMLElement, opts: { slot: string } & Record<string, unknown>) {
    const items = await fetchSlot(opts.slot, opts);
    if (items.length === 0) { el.setAttribute("data-matrixcore-empty", "1"); return; }
    el.setAttribute("data-matrixcore-ready", "1");
    el.innerHTML = items.map((p) => `
      <article class="mc-rec-item" data-sku="${escHtml(p.sku)}">
        ${p.imageUrl ? `<img src="${escHtml(p.imageUrl)}" alt="${escHtml(p.title)}" loading="lazy">` : ""}
        <h4>${escHtml(p.title)}</h4>
        <p class="mc-rec-price">${escHtml(p.priceFormatted)}</p>
        <button type="button" data-matrixcore-rec-add="${escHtml(p.sku)}">Legg i kurv</button>
      </article>`).join("");
    el.addEventListener("click", async (e) => {
      const t = e.target as HTMLElement | null;
      const sku = t?.getAttribute?.("data-matrixcore-rec-add");
      if (!sku) return;
      const cart = await loadModule<CartApi>("cart", ctx);
      await cart.add(sku, 1, { source: opts.slot });
      ctx.bus.emit("recommendations:add-to-cart", { sku, slot: opts.slot });
    });
    ctx.bus.emit("recommendations:rendered", { slot: opts.slot, count: items.length });
  }

  return { fetch: fetchSlot, mount };
}
