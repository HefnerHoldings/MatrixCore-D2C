// Task #2790 — Realtime event-bus for kjøkken-skjerm.
// Lokal EventEmitter + valgfri cross-process fan-out via shared cache-
// transport (samme mønster som helpdesk-event-bus, mindre overflate).

import { EventEmitter } from "node:events";
import { logger } from "../../logger";
import { getDefaultCacheTransport, type CacheTransport } from "../../cache/shared-cache";

const TAG = "RestaurantKitchenBus";
const CHANNEL = "restaurant_kitchen_bus";

export type KitchenEventKind =
  | "kitchen.order.created"
  | "kitchen.order.updated"
  | "kitchen.order.deleted";

export interface KitchenEvent {
  kind: KitchenEventKind;
  tenantId: string;
  orderId: string;
  payload?: Record<string, unknown>;
  at: number;
}

interface WireMessage {
  instanceId: string;
  event: KitchenEvent;
}

const instanceId = `${process.pid}-${Math.random().toString(36).slice(2, 10)}`;

class RestaurantKitchenBus {
  private readonly emitter = new EventEmitter();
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
    if (!msg?.event || msg.instanceId === instanceId) return;
    this.deliverLocal(msg.event);
  }

  private deliverLocal(event: KitchenEvent): void {
    this.emitter.emit(`tenant:${event.tenantId}`, event);
  }

  publish(ev: Omit<KitchenEvent, "at"> & { at?: number }): void {
    const event: KitchenEvent = { ...ev, at: ev.at ?? Date.now() };
    this.deliverLocal(event);
    this.ensureTransport();
    if (this.transport) {
      try {
        this.transport.publish(CHANNEL, JSON.stringify({ instanceId, event } satisfies WireMessage));
      } catch (err) {
        logger.error(TAG, "transport publish failed", { err: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  subscribeTenant(tenantId: string, listener: (ev: KitchenEvent) => void): () => void {
    const key = `tenant:${tenantId}`;
    this.emitter.on(key, listener);
    return () => { this.emitter.off(key, listener); };
  }
}

export const restaurantKitchenBus = new RestaurantKitchenBus();
