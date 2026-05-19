// DOM-scanner som finner `data-matrixcore-*`-elementer og kobler dem
// til de tilhørende modulene. Lazy-laster modulen ved første treff
// (eller ved første brukerinteraksjon for billig idle-tid).

import { loadModule, type ModuleContext } from "./module-loader";

interface CartLike { add(sku: string, qty?: number, opts?: Record<string, unknown>): Promise<unknown>; }
interface CheckoutLike { start(opts?: Record<string, unknown>): Promise<unknown>; }
interface MembershipLike { gate(level: string, el: HTMLElement): Promise<void>; }
interface ChatLike { open(): void; close(): void; }
interface RecLike { mount(el: HTMLElement, opts: Record<string, unknown>): Promise<void>; }

const SEEN = new WeakSet<Element>();

function $$(selector: string, root: ParentNode): Element[] {
  return Array.prototype.slice.call(root.querySelectorAll(selector));
}

function bindBuyButtons(ctx: ModuleContext): void {
  for (const el of $$("[data-matrixcore-buy-button]", document)) {
    if (SEEN.has(el)) continue;
    SEEN.add(el);
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      const sku = el.getAttribute("data-matrixcore-buy-button") || "";
      const qty = Number(el.getAttribute("data-matrixcore-qty") || "1") || 1;
      const cart = await loadModule<CartLike>("cart", ctx);
      await cart.add(sku, qty);
    });
  }
}

function bindCheckoutLinks(ctx: ModuleContext): void {
  for (const el of $$("[data-matrixcore-checkout]", document)) {
    if (SEEN.has(el)) continue;
    SEEN.add(el);
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      const ck = await loadModule<CheckoutLike>("checkout", ctx);
      await ck.start();
    });
  }
}

function bindMembershipGates(ctx: ModuleContext): void {
  const gates = $$("[data-matrixcore-membership-gate]", document) as HTMLElement[];
  if (gates.length === 0) return;
  loadModule<MembershipLike>("membership", ctx).then((m) => {
    for (const el of gates) {
      if (SEEN.has(el)) continue;
      SEEN.add(el);
      m.gate(el.getAttribute("data-matrixcore-membership-gate") || "", el).catch(() => {/* fail-open */});
    }
  });
}

function bindChatTriggers(ctx: ModuleContext): void {
  const explicit = $$("[data-matrixcore-chat]", document);
  for (const el of explicit) {
    if (SEEN.has(el)) continue;
    SEEN.add(el);
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      const c = await loadModule<ChatLike>("chat", ctx);
      c.open();
    });
  }
  // Auto-boot chat-widget hvis siden har <body data-matrixcore-chat-auto>.
  if (document.body && document.body.hasAttribute("data-matrixcore-chat-auto") && !SEEN.has(document.body)) {
    SEEN.add(document.body);
    loadModule<ChatLike>("chat", ctx).catch(() => {/* fail-open */});
  }
}

function bindRecommendationSlots(ctx: ModuleContext): void {
  const slots = $$("[data-matrixcore-recommendations]", document) as HTMLElement[];
  if (slots.length === 0) return;
  loadModule<RecLike>("recommendations", ctx).then((r) => {
    for (const el of slots) {
      if (SEEN.has(el)) continue;
      SEEN.add(el);
      const opts: Record<string, unknown> = {};
      for (const a of Array.from(el.attributes)) {
        if (a.name.indexOf("data-matrixcore-") === 0 && a.name !== "data-matrixcore-recommendations") {
          opts[a.name.slice("data-matrixcore-".length)] = a.value;
        }
      }
      r.mount(el, { slot: el.getAttribute("data-matrixcore-recommendations") || "default", ...opts })
        .catch(() => {/* fail-open */});
    }
  });
}

export function runAutoInject(ctx: ModuleContext): void {
  bindBuyButtons(ctx);
  bindCheckoutLinks(ctx);
  bindMembershipGates(ctx);
  bindChatTriggers(ctx);
  bindRecommendationSlots(ctx);
}

export function watchDom(ctx: ModuleContext): void {
  if (typeof MutationObserver === "undefined") return;
  const obs = new MutationObserver(() => runAutoInject(ctx));
  obs.observe(document.documentElement, { childList: true, subtree: true });
}
