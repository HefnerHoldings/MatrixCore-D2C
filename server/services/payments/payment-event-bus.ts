// Task #1083 — In-process event-buss for ferdig-betaling.
// Task #1206 — Multi-instans pub/sub for samme buss.
//
// Hensikt: La MCP-klienter (AI-agenter) vente på en "payment_status_changed"
// uten å polle `tool_checkout_status` mot Vipps/Stripe. Webhook-handlerne
// pusher status-skifter hit, og `tool_checkout_status` (i `wait_ms`-modus)
// abonnerer per `orderId` for å returnere så snart PSP-webhooken har
// markert ordren som betalt/avvist.
//
// Designnotater:
//  - Vi bruker Node sin innebygde `EventEmitter` for å holde den lokale
//    fast-path-en enkel og dependency-fri. Webhooks som treffer samme
//    Node-prosess som long-pollen leveres synkront og <1 ms.
//  - I en multi-instans deployment må også en webhook som lander på
//    instans A vekke en agent som venter på instans B. Vi har derfor
//    en pluggbar `BusTransport` (samme abstraksjon som
//    `server/cache/shared-cache.ts` bruker for cross-process cache-
//    invalidering). Standard er en in-memory transport (no-op cross-
//    process) — sett `CACHE_TRANSPORT=postgres-notify` for å route via
//    Postgres LISTEN/NOTIFY på tvers av app-instanser. Da gjenbruker
//    vi den samme dedikerte LISTEN-clienten som SharedCache holder
//    åpen, så vi ikke holder en ekstra forbindelse ute av pool-en.
//  - For å unngå at vår egen NOTIFY ekkoer tilbake og dobbel-emitter
//    på samme prosess, merker vi hver melding med en `instanceId` og
//    dropper meldinger fra oss selv.
//  - Listener-cap (`setMaxListeners`) skalert opp slik at mange parallelle
//    agent-samtaler ikke trigger Node sitt MaxListenersExceededWarning.
//  - Vi serialiserer status-strenger og holder `is_terminal`-flagg så
//    leseren kan returnere umiddelbart hvis bussen allerede har sett en
//    terminal-event for orderId-en (race: webhook fyrer før agenten rakk
//    å abonnere). Buffret til en kort TTL.

import { EventEmitter } from "node:events";
import { logger } from "../../logger";
import {
  getDefaultCacheTransport,
  type CacheTransport,
} from "../../cache/shared-cache";

const TAG = "PaymentEventBus";
const CHANNEL = "payment_event_bus";

const TERMINAL = new Set(["succeeded", "failed", "cancelled", "refunded", "partially_refunded"]);

export type PaymentStatusEvent = {
  orderId: string;
  status: string;
  provider: "vipps" | "stripe" | string;
  isTerminal: boolean;
  at: number;
};

interface WireMessage {
  instanceId: string;
  event: PaymentStatusEvent;
}

let nextInstanceCounter = 0;
function nextInstanceId(): string {
  nextInstanceCounter += 1;
  return `${process.pid}-${nextInstanceCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

export class PaymentEventBus {
  private readonly emitter = new EventEmitter();
  // Siste terminal-event per orderId, holdt en kort stund slik at en
  // sen subscriber fortsatt får svar uten å gå på live PSP-fetch.
  private readonly recent = new Map<string, PaymentStatusEvent>();
  private readonly recentTtlMs = 60_000;
  private readonly instanceId = nextInstanceId();
  private transport: CacheTransport | null = null;
  private transportSubscribed = false;

  constructor() {
    this.emitter.setMaxListeners(1000);
    this.ensureTransport();
  }

  private ensureTransport(): void {
    if (this.transportSubscribed) return;
    try {
      const transport = this.transport ?? getDefaultCacheTransport();
      this.transport = transport;
      transport.subscribe(CHANNEL, (raw) => this.handleRemoteMessage(raw));
      this.transportSubscribed = true;
    } catch (err) {
      logger.error(TAG, "transport subscribe failed", {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private handleRemoteMessage(raw: string): void {
    let msg: WireMessage;
    try {
      msg = JSON.parse(raw) as WireMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object" || !msg.event) return;
    if (msg.instanceId === this.instanceId) return; // dropp eget ekko
    const event = msg.event;
    if (!event.orderId || !event.status) return;
    this.deliverLocal(event, /*fromRemote*/ true);
  }

  private deliverLocal(event: PaymentStatusEvent, fromRemote: boolean): void {
    if (event.isTerminal) {
      this.recent.set(event.orderId, event);
      if (this.recent.size > 5000) {
        const cutoff = Date.now() - this.recentTtlMs;
        for (const [k, v] of this.recent) {
          if (v.at < cutoff) this.recent.delete(k);
        }
      }
    }
    if (fromRemote) {
      logger.info(TAG, `remote ${event.orderId} → ${event.status} (${event.provider})`);
    }
    this.emitter.emit(event.orderId, event);
  }

  publish(ev: Omit<PaymentStatusEvent, "isTerminal" | "at"> & { isTerminal?: boolean; at?: number }): void {
    const event: PaymentStatusEvent = {
      orderId: ev.orderId,
      status: ev.status,
      provider: ev.provider,
      isTerminal: ev.isTerminal ?? TERMINAL.has(ev.status),
      at: ev.at ?? Date.now(),
    };
    logger.info(TAG, `publish ${event.orderId} → ${event.status} (${event.provider})`);
    // Lokal fast-path: lever til ventere i samme prosess umiddelbart.
    this.deliverLocal(event, /*fromRemote*/ false);
    // Cross-process fan-out: send via transport. In-memory transporten
    // er en no-op for andre prosesser, men vi bruker den uansett slik
    // at koden er identisk på tvers av miljøer. instanceId-filteret i
    // handleRemoteMessage hindrer at vårt eget ekko (under in-memory)
    // dobbel-leverer til lokale ventere.
    this.ensureTransport();
    if (this.transport) {
      const wire: WireMessage = { instanceId: this.instanceId, event };
      try {
        this.transport.publish(CHANNEL, JSON.stringify(wire));
      } catch (err) {
        logger.error(TAG, "transport publish failed", {
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }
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

  /** Test-helper: bytt ut transporten (eller tving re-subscribe). */
  __setTransportForTests(transport: CacheTransport | null): void {
    this.transport = transport;
    this.transportSubscribed = false;
    if (transport) this.ensureTransport();
  }

  /** Test-helper: les ut instans-id-en. */
  __getInstanceIdForTests(): string {
    return this.instanceId;
  }
}

export const paymentEventBus = new PaymentEventBus();
