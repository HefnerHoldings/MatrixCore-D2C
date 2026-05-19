// Cart-modul. Holder en lokal cart i localStorage og synker mot
// `/api/storefront/v1/cart` ved hver mutasjon. Emitter events på
// event-bussen slik at tracking-modulen kan lytte uavhengig.

import type { ModuleContext } from "../core/module-loader";

export interface CartLine { sku: string; qty: number; meta?: Record<string, unknown>; }
export interface CartState { lines: CartLine[]; updatedAt: number; }

export interface CartApi {
  add(sku: string, qty?: number, meta?: Record<string, unknown>): Promise<CartState>;
  remove(sku: string): Promise<CartState>;
  setQty(sku: string, qty: number): Promise<CartState>;
  clear(): Promise<CartState>;
  state(): CartState;
}

const KEY = "matrixcore_cart_v1";

function load(): CartState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { lines: [], updatedAt: 0 };
    const parsed = JSON.parse(raw) as CartState;
    return { lines: Array.isArray(parsed.lines) ? parsed.lines : [], updatedAt: parsed.updatedAt ?? 0 };
  } catch { return { lines: [], updatedAt: 0 }; }
}

function save(state: CartState): void {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota / private mode */ }
}

export function install(ctx: ModuleContext): CartApi {
  let state = load();

  async function commit(reason: string): Promise<CartState> {
    state = { lines: state.lines.filter((l) => l.qty > 0), updatedAt: Date.now() };
    save(state);
    ctx.bus.emit(`cart:${reason}`, { lines: state.lines });
    ctx.bus.emit("cart:changed", { lines: state.lines, reason });
    try {
      await ctx.transport.post("/api/storefront/v1/cart/sync", { lines: state.lines });
    } catch { /* offline-tolerant — vi har localStorage som sannhet */ }
    return state;
  }

  return {
    state: () => state,
    async add(sku, qty = 1, meta) {
      if (!sku || qty <= 0) return state;
      const existing = state.lines.find((l) => l.sku === sku);
      if (existing) existing.qty += qty; else state.lines.push({ sku, qty, meta });
      return commit("item-added");
    },
    async remove(sku) {
      state.lines = state.lines.filter((l) => l.sku !== sku);
      return commit("item-removed");
    },
    async setQty(sku, qty) {
      const line = state.lines.find((l) => l.sku === sku);
      if (line) line.qty = qty;
      return commit("qty-changed");
    },
    async clear() {
      state.lines = [];
      return commit("cleared");
    },
  };
}
