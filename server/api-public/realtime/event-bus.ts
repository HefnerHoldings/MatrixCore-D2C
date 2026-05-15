// Task #2304 — Realtime event-bus for /api/v1/realtime.
//
// Tenant-scoped pub/sub for kanaler { orders, inventory, notifications,
// fraud }. Lokal EventEmitter for fast-path; cross-process via samme
// CacheTransport som SharedCache + paymentEventBus bruker (Postgres
// LISTEN/NOTIFY når CACHE_TRANSPORT=postgres-notify).
import { EventEmitter } from "node:events";
import { logger } from "../../logger";
import { getDefaultCacheTransport, type CacheTransport } from "../../cache/shared-cache";
import { BAAS_REALTIME_CHANNELS, type BaasRealtimeChannel } from "@shared/schema";

const TAG = "BaasRealtime";
const CHANNEL = "baas_realtime_bus";

export interface BaasRealtimeEvent {
  channel: BaasRealtimeChannel;
  type: string; // f.eks "order.created"
  tenantId: string;
  data: unknown;
  at: number;
}

interface WireMessage {
  instanceId: string;
  event: BaasRealtimeEvent;
}

let counter = 0;
const instanceId = `${process.pid}-${Date.now()}-${(counter++).toString(36)}`;

class BaasRealtimeBus {
  private readonly emitter = new EventEmitter();
  private transport: CacheTransport | null = null;
  private subscribed = false;

  constructor() {
    this.emitter.setMaxListeners(10_000);
  }

  private ensureTransport(): void {
    if (this.subscribed) return;
    try {
      this.transport = getDefaultCacheTransport();
      this.transport.subscribe(CHANNEL, (raw) => this.onRemote(raw));
      this.subscribed = true;
    } catch (err) {
      logger.error(TAG, "transport subscribe failed", {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private onRemote(raw: string): void {
    let msg: WireMessage;
    try { msg = JSON.parse(raw) as WireMessage; } catch { return; }
    if (!msg?.event || msg.instanceId === instanceId) return;
    this.deliverLocal(msg.event);
  }

  private deliverLocal(event: BaasRealtimeEvent): void {
    // Eventnavnet: "<channel>:<tenantId>" — kapper ut subscribers tidlig.
    this.emitter.emit(`${event.channel}:${event.tenantId}`, event);
    this.emitter.emit(`${event.channel}:*`, event); // wildcard for super-admin
  }

  publish(input: Omit<BaasRealtimeEvent, "at"> & { at?: number }): void {
    if (!BAAS_REALTIME_CHANNELS.includes(input.channel)) {
      logger.warn(TAG, `publish to unknown channel ${input.channel}`);
      return;
    }
    const event: BaasRealtimeEvent = { ...input, at: input.at ?? Date.now() };
    this.deliverLocal(event);
    this.ensureTransport();
    if (this.transport) {
      const wire: WireMessage = { instanceId, event };
      try { this.transport.publish(CHANNEL, JSON.stringify(wire)); }
      catch (err) {
        logger.error(TAG, "transport publish failed", {
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  subscribe(
    channel: BaasRealtimeChannel,
    tenantId: string | "*",
    handler: (event: BaasRealtimeEvent) => void,
  ): () => void {
    this.ensureTransport();
    const key = `${channel}:${tenantId}`;
    this.emitter.on(key, handler);
    return () => this.emitter.off(key, handler);
  }
}

let _bus: BaasRealtimeBus | null = null;
export function baasRealtimeBus(): BaasRealtimeBus {
  if (!_bus) _bus = new BaasRealtimeBus();
  return _bus;
}

// Helper som matcher webhook-event-typer mot kanaler.
export function channelForEventType(eventType: string): BaasRealtimeChannel | null {
  if (eventType.startsWith("order.")) return "orders";
  if (eventType.startsWith("inventory.")) return "inventory";
  if (eventType.startsWith("fraud.")) return "fraud";
  if (
    eventType.startsWith("notification.") ||
    eventType.startsWith("customer.") ||
    eventType.startsWith("subscription.") ||
    eventType.startsWith("product.")
  ) return "notifications";
  return null;
}
