// Task #1083 — In-process event-buss for ferdig-betaling.
//
// Hensikt: La MCP-klienter (AI-agenter) vente på en "payment_status_changed"
// uten å polle `tool_checkout_status` mot Vipps/Stripe. Webhook-handlerne
// pusher status-skifter hit, og `tool_checkout_status` (i `wait_ms`-modus)
// abonnerer per `orderId` for å returnere så snart PSP-webhooken har
// markert ordren som betalt/avvist.
//
// Designnotater:
//  - Vi bruker Node sin innebygde `EventEmitter` for å holde dette enkelt
//    og dependency-fritt. Bussen er prosess-lokal — i en multi-instans
//    deployment vil hver instans bare se sine egne webhooks. Det er ok
//    fordi `tool_checkout_status` faller tilbake til live PSP-fetch hvis
//    waiten timer ut.
//  - Listener-cap (`setMaxListeners`) skalert opp slik at mange parallelle
//    agent-samtaler ikke trigger Node sitt MaxListenersExceededWarning.
//  - Vi serialiserer status-strenger og holder `is_terminal`-flagg så
//    leseren kan returnere umiddelbart hvis bussen allerede har sett en
//    terminal-event for orderId-en (race: webhook fyrer før agenten rakk
//    å abonnere). Buffret til en kort TTL.

import { EventEmitter } from "node:events";
import { logger } from "../../logger";

const TAG = "PaymentEventBus";

const TERMINAL = new Set(["succeeded", "failed", "cancelled", "refunded", "partially_refunded"]);

export type PaymentStatusEvent = {
  orderId: string;
  status: string;
  provider: "vipps" | "stripe" | string;
  isTerminal: boolean;
  at: number;
};

class PaymentEventBus {
  private readonly emitter = new EventEmitter();
  // Siste terminal-event per orderId, holdt en kort stund slik at en
  // sen subscriber fortsatt får svar uten å gå på live PSP-fetch.
  private readonly recent = new Map<string, PaymentStatusEvent>();
  private readonly recentTtlMs = 60_000;

  constructor() {
    this.emitter.setMaxListeners(1000);
  }

  publish(ev: Omit<PaymentStatusEvent, "isTerminal" | "at"> & { isTerminal?: boolean; at?: number }): void {
    const event: PaymentStatusEvent = {
      orderId: ev.orderId,
      status: ev.status,
      provider: ev.provider,
      isTerminal: ev.isTerminal ?? TERMINAL.has(ev.status),
      at: ev.at ?? Date.now(),
    };
    if (event.isTerminal) {
      this.recent.set(event.orderId, event);
      // Lett opprydding: dropp gamle entries når vi rører kartet.
      if (this.recent.size > 5000) {
        const cutoff = Date.now() - this.recentTtlMs;
        for (const [k, v] of this.recent) {
          if (v.at < cutoff) this.recent.delete(k);
        }
      }
    }
    logger.info(TAG, `publish ${event.orderId} → ${event.status} (${event.provider})`);
    this.emitter.emit(event.orderId, event);
  }

  /**
   * Vent på neste status-skift for `orderId`. Returnerer umiddelbart hvis
   * vi nylig har sett en terminal-event for ordren. Returnerer `null` ved
   * timeout (caller skal da falle tilbake til live PSP-fetch).
   */
  waitFor(orderId: string, timeoutMs: number): Promise<PaymentStatusEvent | null> {
    const recent = this.recent.get(orderId);
    if (recent && Date.now() - recent.at < this.recentTtlMs) {
      return Promise.resolve(recent);
    }
    return new Promise((resolve) => {
      const onEvent = (event: PaymentStatusEvent) => {
        clearTimeout(timer);
        resolve(event);
      };
      const timer = setTimeout(() => {
        this.emitter.off(orderId, onEvent);
        resolve(null);
      }, timeoutMs);
      this.emitter.once(orderId, onEvent);
    });
  }

  /** Test-helper: tøm intern state. */
  __resetForTests(): void {
    this.emitter.removeAllListeners();
    this.recent.clear();
  }
}

export const paymentEventBus = new PaymentEventBus();
