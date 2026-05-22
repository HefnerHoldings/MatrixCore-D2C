// Task #2467 — Helpdesk realtime event bus.
//
// Modellert etter `payment-event-bus.ts`: lokal `EventEmitter` for fast-path
// + pluggbar `CacheTransport` (Postgres LISTEN/NOTIFY når
// `CACHE_TRANSPORT=postgres-notify`) for cross-process fan-out i prod.
//
// Brukes av `/ws/helpdesk` til å pushe nye meldinger og status-endringer ut
// til både ChatBubble (kunde) og HelpdeskInnboks (admin), så vi slipper
// 5/8-sekunders polling.
import { EventEmitter } from "node:events";
import { logger } from "../../logger";
import { getDefaultCacheTransport, type CacheTransport } from "../../cache/shared-cache";

const TAG = "HelpdeskEventBus";
const CHANNEL = "helpdesk_event_bus";

export type HelpdeskEventKind =
  | "ticket.created"
  | "ticket.updated"
  | "ticket.message"
  | "chat.session.updated";

export interface HelpdeskEvent {
  kind: HelpdeskEventKind;
  tenantId: string;
  ticketId?: string | null;
  sessionId?: string | null;
  // Lett payload — klienten gjør et eget API-kall for full data.
  payload?: Record<string, unknown>;
  at: number;
}

interface WireMessage {
  instanceId: string;
  event: HelpdeskEvent;
}

let counter = 0;
function nextInstanceId(): string {
  counter += 1;
  return `${process.pid}-${counter}-${Math.random().toString(36).slice(2, 10)}`;
}

class HelpdeskEventBus {
  private readonly emitter = new EventEmitter();
  private readonly instanceId = nextInstanceId();
  private transport: CacheTransport | null = null;
  private subscribed = false;

  constructor() {
    this.emitter.setMaxListeners(2000);
    this.ensureTransport();
  }

  private ensureTransport(): void {
    if (this.subscribed) return;
    try {
      const t = this.transport ?? getDefaultCacheTransport();
      this.transport = t;
      t.subscribe(CHANNEL, (raw) => this.handleRemote(raw));
      this.subscribed = true;
    } catch (err) {
      logger.error(TAG, "transport subscribe failed", { err: err instanceof Error ? err.message : String(err) });
    }
  }

  private handleRemote(raw: string): void {
    let msg: WireMessage;
    try { msg = JSON.parse(raw) as WireMessage; } catch { return; }
    if (!msg?.event || msg.instanceId === this.instanceId) return;
    this.deliverLocal(msg.event);
  }

  private deliverLocal(event: HelpdeskEvent): void {
    this.emitter.emit("event", event);
    this.emitter.emit(`tenant:${event.tenantId}`, event);
    if (event.ticketId) this.emitter.emit(`ticket:${event.ticketId}`, event);
    if (event.sessionId) this.emitter.emit(`session:${event.sessionId}`, event);
  }

  publish(ev: Omit<HelpdeskEvent, "at"> & { at?: number }): void {
    const event: HelpdeskEvent = { ...ev, at: ev.at ?? Date.now() };
    this.deliverLocal(event);
    this.ensureTransport();
    if (this.transport) {
      try {
        this.transport.publish(CHANNEL, JSON.stringify({ instanceId: this.instanceId, event } satisfies WireMessage));
      } catch (err) {
        logger.error(TAG, "transport publish failed", { err: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  subscribeTenant(tenantId: string, listener: (ev: HelpdeskEvent) => void): () => void {
    const key = `tenant:${tenantId}`;
    this.emitter.on(key, listener);
    return () => { this.emitter.off(key, listener); };
  }

  subscribeTicket(ticketId: string, listener: (ev: HelpdeskEvent) => void): () => void {
    const key = `ticket:${ticketId}`;
    this.emitter.on(key, listener);
    return () => { this.emitter.off(key, listener); };
  }

  // Task #3016 — global lytter (alle tenants/tickets). Brukes av
  // helpdesk-agent-runneren som vurderer hver inngående kunde-melding.
  subscribe(listener: (ev: HelpdeskEvent) => void): () => void {
    this.emitter.on("event", listener);
    return () => { this.emitter.off("event", listener); };
  }

  subscribeSession(sessionId: string, listener: (ev: HelpdeskEvent) => void): () => void {
    const key = `session:${sessionId}`;
    this.emitter.on(key, listener);
    return () => { this.emitter.off(key, listener); };
  }

  __resetForTests(): void { this.emitter.removeAllListeners(); }
}

export const helpdeskEventBus = new HelpdeskEventBus();
