// Dynamisk modul-loader. Bruker `import()` med en statisk dispatch slik
// at Vite kan code-splitte. Hver modul eksporterer en `install(ctx)`-
// funksjon som returnerer modulens public API.

import type { Transport } from "./transport";
import type { EventBus } from "./event-bus";
import type { MatrixCoreConfig } from "./config";

export interface ModuleContext {
  config: MatrixCoreConfig;
  transport: Transport;
  bus: EventBus;
}

export type ModuleName =
  | "chat"
  | "fraud"
  | "cart"
  | "checkout"
  | "membership"
  | "recommendations"
  | "tracking";

const cache = new Map<ModuleName, Promise<unknown>>();

export function loadModule<T = unknown>(name: ModuleName, ctx: ModuleContext): Promise<T> {
  const existing = cache.get(name);
  if (existing) return existing as Promise<T>;
  // Statisk dispatch — Vite genererer en chunk per `import()`.
  let loader: Promise<{ install: (ctx: ModuleContext) => unknown }>;
  switch (name) {
    case "chat":            loader = import("../modules/chat"); break;
    case "fraud":           loader = import("../modules/fraud"); break;
    case "cart":            loader = import("../modules/cart"); break;
    case "checkout":        loader = import("../modules/checkout"); break;
    case "membership":      loader = import("../modules/membership"); break;
    case "recommendations": loader = import("../modules/recommendations"); break;
    case "tracking":        loader = import("../modules/tracking"); break;
    default:
      return Promise.reject(new Error(`Ukjent MatrixCORE-modul: ${name}`));
  }
  const promise = loader.then((mod) => mod.install(ctx));
  cache.set(name, promise);
  return promise as Promise<T>;
}

export function resetModuleCacheForTests(): void {
  cache.clear();
}
