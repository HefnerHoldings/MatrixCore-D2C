// Task #3014 — Sanntids customer-events-buss.
//
// Outbox-pattern + LISTEN/NOTIFY. Calleren skriver event til
// `cdp_customer_event_outbox` (gjerne inne i samme tx som domene-
// handlingen) og bussen sin publisher leverer den til abonnenter via
// shared-cache-transporten (Postgres LISTEN/NOTIFY i prod). Lokale
// abonnenter (relay, e-post-motor, lookalike-bygger) får fan-out
// uten å vente på publisher-tråden.
//
// Identity-key bygges av `customerId|anonymousId|emailHash` — så
// fraud-/identity-grafen kan stitche events før profilen er resolved.

import { EventEmitter } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { getDefaultCacheTransport, type CacheTransport } from "../../cache/shared-cache";
import {
  customerEventSchema,
  type CustomerEvent,
} from "@shared/contracts/cdp-activation";

const TAG = "CDP/CustomerEventBus";
const CHANNEL = "cdp_customer_events";
const INSTANCE_ID = `${process.pid}-${randomUUID().slice(0, 8)}`;

interface WireMessage {
  instanceId: string;
  event: CustomerEvent;
}

class CustomerEventBus {
  private readonly emitter = new EventEmitter();
  private transport: CacheTransport | null = null;
  private subscribed = false;
  private publisherTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.emitter.setMaxListeners(2000);
  }

  /** Idempotent — kalles av første subscribe(). */
  private ensureTransport(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    try {
      this.transport = getDefaultCacheTransport();
      void this.transport.subscribe(CHANNEL, (raw: string) => {
        try {
          const msg = JSON.parse(raw) as WireMessage;
          if (msg.instanceId === INSTANCE_ID) return; // eget echo
          this.emitter.emit("event", msg.event);
          this.emitter.emit(`event:${msg.event.eventName}`, msg.event);
        } catch (err) {
          logger.warn(TAG, "kunne ikke parse melding", { error: String(err) });
        }
      });
    } catch (err) {
      logger.warn(TAG, "kunne ikke bootstrappe transport", { error: String(err) });
    }
  }

  subscribe(listener: (event: CustomerEvent) => void): () => void {
    this.ensureTransport();
    this.emitter.on("event", listener);
    return () => this.emitter.off("event", listener);
  }

  subscribeEvent(name: string, listener: (event: CustomerEvent) => void): () => void {
    this.ensureTransport();
    this.emitter.on(`event:${name}`, listener);
    return () => this.emitter.off(`event:${name}`, listener);
  }

  /** Lokal fan-out + transport-publish. */
  async emit(event: CustomerEvent): Promise<void> {
    this.ensureTransport();
    const parsed = customerEventSchema.parse(event);
    this.emitter.emit("event", parsed);
    this.emitter.emit(`event:${parsed.eventName}`, parsed);
    if (this.transport) {
      try {
        const msg: WireMessage = { instanceId: INSTANCE_ID, event: parsed };
        await this.transport.publish(CHANNEL, JSON.stringify(msg));
      } catch (err) {
        logger.warn(TAG, "publish feilet", { error: String(err) });
      }
    }
  }

  /** Starter publisher-loopen som drenerer outbox-en. Kun én pr. prosess. */
  startPublisher(intervalMs = 1000): void {
    if (this.publisherTimer) return;
    this.publisherTimer = setInterval(() => {
      void this.drainOutbox().catch((err) => {
        logger.warn(TAG, "drainOutbox feilet", { error: String(err) });
      });
    }, intervalMs);
    this.publisherTimer.unref?.();
  }

  stopPublisher(): void {
    if (this.publisherTimer) {
      clearInterval(this.publisherTimer);
      this.publisherTimer = null;
    }
  }

  async drainOutbox(batchSize = 200): Promise<number> {
    // SELECT … FOR UPDATE SKIP LOCKED slik at flere noder kan drenere
    // parallelt uten dobbel-publisering.
    const rows = (await db.execute<{
      id: string;
      tenant_id: string | null;
      customer_id: string | null;
      profile_id: string | null;
      anonymous_id: string | null;
      event_name: string;
      event_id: string;
      identity_key: string | null;
      payload: Record<string, unknown>;
      consent_snapshot: Record<string, boolean>;
      front_id: string | null;
      occurred_at: Date;
    }>(sql`
      WITH picked AS (
        SELECT id FROM cdp_customer_event_outbox
        WHERE processed_at IS NULL
        ORDER BY occurred_at
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE cdp_customer_event_outbox o
         SET processed_at = now(), attempts = o.attempts + 1
        FROM picked
       WHERE o.id = picked.id
   RETURNING o.id, o.tenant_id, o.customer_id, o.profile_id, o.anonymous_id,
             o.event_name, o.event_id, o.identity_key, o.payload,
             o.consent_snapshot, o.front_id, o.occurred_at
    `)).rows ?? [];

    if (rows.length === 0) return 0;

    let published = 0;
    for (const r of rows) {
      const consent = r.consent_snapshot ?? {};
      const event: CustomerEvent = {
        eventId: r.event_id,
        eventName: r.event_name,
        tenantId: r.tenant_id,
        frontId: r.front_id,
        customerId: r.customer_id,
        profileId: r.profile_id,
        anonymousId: r.anonymous_id,
        identityKey: r.identity_key,
        occurredAt: new Date(r.occurred_at).toISOString(),
        payload: r.payload ?? {},
        consent: {
          marketing: !!consent.marketing,
          tracking: !!consent.tracking,
          personalization: !!consent.personalization,
        },
      };
      try {
        await this.emit(event);
        await db.execute(sql`UPDATE cdp_customer_event_outbox SET published_at = now() WHERE id = ${r.id}`);
        published += 1;
      } catch (err) {
        await db.execute(sql`
          UPDATE cdp_customer_event_outbox
             SET processed_at = NULL,
                 last_error = ${err instanceof Error ? err.message : String(err)}
           WHERE id = ${r.id}
        `);
      }
    }
    return published;
  }
}

export const customerEventBus = new CustomerEventBus();

// =====================================================================
// Helpers for å skrive til outbox + bygge identity-key.
// =====================================================================
export function buildIdentityKey(input: {
  customerId?: string | null;
  anonymousId?: string | null;
  email?: string | null;
  phone?: string | null;
}): string | null {
  const parts: string[] = [];
  if (input.customerId) parts.push(`c:${input.customerId}`);
  if (input.anonymousId) parts.push(`a:${input.anonymousId}`);
  if (input.email) parts.push(`e:${sha256(input.email.trim().toLowerCase())}`);
  if (input.phone) parts.push(`p:${sha256(input.phone.replace(/[^\d+]/g, ""))}`);
  if (parts.length === 0) return null;
  return parts.sort().join("|");
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export interface PublishOptions {
  /** Tx-helper. Hvis ikke gitt brukes default-db (etter at caller har
   *  committet sin egen tx — outbox-raden er da også committet og
   *  publishert via drain-loopen). */
  tx?: typeof db;
}

export interface PublishInput {
  tenantId?: string | null;
  frontId?: string | null;
  customerId?: string | null;
  profileId?: string | null;
  anonymousId?: string | null;
  email?: string | null;
  phone?: string | null;
  eventName: string;
  eventId?: string;
  payload?: Record<string, unknown>;
  consent?: { marketing?: boolean; tracking?: boolean; personalization?: boolean };
  occurredAt?: Date;
}

export async function publishCustomerEvent(
  input: PublishInput,
  opts: PublishOptions = {},
): Promise<{ eventId: string }> {
  const eventId = input.eventId ?? `evt_${randomUUID()}`;
  const tx = opts.tx ?? db;
  const identityKey = buildIdentityKey({
    customerId: input.customerId,
    anonymousId: input.anonymousId,
    email: input.email,
    phone: input.phone,
  });
  await tx.execute(sql`
    INSERT INTO cdp_customer_event_outbox (
      tenant_id, customer_id, profile_id, anonymous_id,
      event_name, event_id, identity_key, payload, consent_snapshot,
      front_id, occurred_at
    ) VALUES (
      ${input.tenantId ?? null}, ${input.customerId ?? null}, ${input.profileId ?? null},
      ${input.anonymousId ?? null}, ${input.eventName}, ${eventId}, ${identityKey},
      ${JSON.stringify(input.payload ?? {})}::jsonb,
      ${JSON.stringify({
        marketing: input.consent?.marketing ?? false,
        tracking: input.consent?.tracking ?? false,
        personalization: input.consent?.personalization ?? false,
      })}::jsonb,
      ${input.frontId ?? null},
      ${input.occurredAt ? input.occurredAt.toISOString() : sql`now()`}
    )
    ON CONFLICT (event_id) DO NOTHING
  `);
  return { eventId };
}
