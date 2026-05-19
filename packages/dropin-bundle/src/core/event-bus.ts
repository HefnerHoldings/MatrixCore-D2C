// Minimal pub/sub for cross-modul-kommunikasjon. Lar f.eks. cart-modul
// emitte "cart:item-added" og tracking-modul lytte uten å være lastet
// først. Lytter på samme navn fungerer også som ready-promise.

type Handler = (payload: unknown) => void;

export interface EventBus {
  emit(name: string, payload?: unknown): void;
  on(name: string, fn: Handler): () => void;
  once(name: string, fn: Handler): () => void;
}

export function createEventBus(): EventBus {
  const handlers = new Map<string, Set<Handler>>();
  return {
    emit(name, payload) {
      const set = handlers.get(name);
      if (!set) return;
      for (const fn of Array.from(set)) {
        try { fn(payload); } catch (err) {
          // eslint-disable-next-line no-console
          console.warn("[MatrixCORE] handler feilet for", name, err);
        }
      }
    },
    on(name, fn) {
      let set = handlers.get(name);
      if (!set) { set = new Set(); handlers.set(name, set); }
      set.add(fn);
      return () => { set!.delete(fn); };
    },
    once(name, fn) {
      const off = this.on(name, (payload) => { off(); fn(payload); });
      return off;
    },
  };
}
