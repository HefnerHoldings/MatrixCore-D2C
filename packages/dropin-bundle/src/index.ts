// matrixcore.js — konsolidert drop-in bundle for MatrixCORE (Task #2863).
//
// Bruk:
//   <script src="https://cdn.matrixcore.no/v1/matrixcore.js"
//           data-tenant="acme" data-front="acme-no" async></script>
//
// Filen leveres som en kjerne på <30 KB. Hver feature-modul lastes
// on-demand som egen ES-chunk (samme origin som matrixcore.js), enten
// fordi siden bruker tilhørende `data-matrixcore-*`-attributt eller
// fordi koden kaller `MatrixCORE.<modul>.*`.
//
// Eksponerer `window.MatrixCORE` med følgende public API:
//   MatrixCORE.cart.add(sku, qty?)
//   MatrixCORE.checkout.start(opts?)
//   MatrixCORE.membership.check()
//   MatrixCORE.orb.open() / .close()            (alias for chat)
//   MatrixCORE.track(kind, props?)
//   MatrixCORE.load(moduleName)                 (lazy-loader)
//   MatrixCORE.on(event, handler) / .emit(...)  (cross-modul event-buss)
//   MatrixCORE.ready                            (Promise når boot er ferdig)
//   MatrixCORE.config                           (read-only kopi)
//   MatrixCORE.version

import { readConfig, type MatrixCoreConfig } from "./core/config";
import { createTransport, type Transport } from "./core/transport";
import { createEventBus, type EventBus } from "./core/event-bus";
import { loadModule, type ModuleContext, type ModuleName } from "./core/module-loader";
import { runAutoInject, watchDom } from "./core/auto-inject";

import type { CartApi } from "./modules/cart";
import type { CheckoutApi } from "./modules/checkout";
import type { MembershipApi } from "./modules/membership";
import type { ChatApi } from "./modules/chat";
import type { TrackingApi } from "./modules/tracking";
import type { RecApi } from "./modules/recommendations";
import type { FraudApi } from "./modules/fraud";

declare const __MC_VERSION__: string;

function lazyProxy<T extends object>(name: ModuleName, getCtx: () => ModuleContext): T {
  // Property-proxy som returnerer en funksjon per metode-kall. Hvert
  // kall trigger lazy-load av modulen og videresender argumentene.
  return new Proxy({}, {
    get(_target, prop: string) {
      if (prop === "then") return undefined; // ikke en thenable
      return (...args: unknown[]) => loadModule<T>(name, getCtx())
        .then((api) => (api as Record<string, (...a: unknown[]) => unknown>)[prop](...args));
    },
  }) as T;
}

export interface MatrixCoreGlobal {
  version: string;
  config: Readonly<MatrixCoreConfig>;
  ready: Promise<void>;
  cart: CartApi;
  checkout: CheckoutApi;
  membership: MembershipApi;
  chat: ChatApi;
  orb: ChatApi;
  fraud: FraudApi;
  recommendations: RecApi;
  track(kindOrInput: string | { kind: string; props?: Record<string, unknown> }, props?: Record<string, unknown>): void;
  identify(traits: Record<string, unknown>): void;
  load<T = unknown>(name: ModuleName): Promise<T>;
  on(event: string, handler: (payload: unknown) => void): () => void;
  emit(event: string, payload?: unknown): void;
  boot(): Promise<void>;
}

let booted = false;
let bootPromise: Promise<void> | null = null;

function boot(config: MatrixCoreConfig, transport: Transport, bus: EventBus): Promise<void> {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    if (!config.tenantId || !config.frontId) {
      // eslint-disable-next-line no-console
      console.warn("[MatrixCORE] data-tenant og data-front må settes på <script>-taggen.");
    }
    const ctx: ModuleContext = { config, transport, bus };

    // Eager-preload (om forespurt av kunden).
    await Promise.all(config.preload.map((name) =>
      loadModule(name as ModuleName, ctx).catch((err) => {
        // eslint-disable-next-line no-console
        console.warn("[MatrixCORE] preload feilet for", name, err);
      }),
    ));

    if (config.autoInject && typeof document !== "undefined") {
      const start = () => { runAutoInject(ctx); watchDom(ctx); };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
      else start();
    }

    // Last alltid tracking (auto-pageview) med mindre kunden eksplisitt
    // har satt data-matrixcore-no-track på <html>.
    const noTrack = typeof document !== "undefined" && document.documentElement.hasAttribute("data-matrixcore-no-track");
    if (!noTrack) await loadModule("tracking", ctx).catch(() => {/* fail-open */});

    booted = true;
    bus.emit("matrixcore:ready", { version: config.version });
  })();
  return bootPromise;
}

(function bootstrap() {
  if (typeof window === "undefined") return;
  const w = window as unknown as { MatrixCORE?: MatrixCoreGlobal };
  if (w.MatrixCORE) return; // dobbelt-init

  const config = Object.freeze(readConfig());
  const transport = createTransport(config);
  const bus = createEventBus();
  const ctx: ModuleContext = { config, transport, bus };

  const trackingProxy = lazyProxy<TrackingApi>("tracking", () => ctx);

  const api: MatrixCoreGlobal = {
    version: typeof __MC_VERSION__ !== "undefined" ? __MC_VERSION__ : config.version,
    config,
    get ready() { return bootPromise ?? Promise.resolve(); },
    cart: lazyProxy<CartApi>("cart", () => ctx),
    checkout: lazyProxy<CheckoutApi>("checkout", () => ctx),
    membership: lazyProxy<MembershipApi>("membership", () => ctx),
    chat: lazyProxy<ChatApi>("chat", () => ctx),
    orb: lazyProxy<ChatApi>("chat", () => ctx), // alias
    fraud: lazyProxy<FraudApi>("fraud", () => ctx),
    recommendations: lazyProxy<RecApi>("recommendations", () => ctx),
    track(kindOrInput, props) {
      if (typeof kindOrInput === "string") trackingProxy.track(kindOrInput, props);
      else trackingProxy.track(kindOrInput);
    },
    identify(traits) { trackingProxy.identify(traits as { email?: string }); },
    load: <T,>(name: ModuleName) => loadModule<T>(name, ctx),
    on: (event, handler) => bus.on(event, handler),
    emit: (event, payload) => bus.emit(event, payload),
    boot: () => boot(config, transport, bus),
  };

  w.MatrixCORE = api;

  if (config.autoBoot) {
    void boot(config, transport, bus);
  }
})();

export type { MatrixCoreConfig, ModuleName };
export { loadModule };
export const __isBooted = () => booted;
