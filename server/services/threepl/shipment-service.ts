// Shipment-orkestrering for 3PL-flyt. Tre tilstands-overganger:
//   pull (3PL henter neste batch klar-til-pakking)
//   markShipped (3PL bekrefter avsendt; tracking-nr inn)
//   markCancelled (kan ikke pakke)
//
// På `pull` for ordre med deliveryMethod='in_package', utstedes faktura
// atomisk så PDF-en ligger klar når 3PL printer pakkseddelen. På
// `markShipped` for deliveryMethod='email', utstedes faktura før
// e-post-trigger.

import { db } from "../../db";
import { eq, and, sql, inArray } from "drizzle-orm";
import { createHash } from "node:crypto";
import {
  orders, shipments, invoices, invoiceExtra, shipmentTrackingEvents,
  type Order, type Shipment,
} from "@shared/schema";
import { logger } from "../../logger";
import { issueInvoice } from "../billing/invoice-service";
import { signedArchiveUrl } from "../billing/archive";
import { sendOrderEmail } from "../email/dispatcher";
import { sendOrderSms } from "../sms/dispatcher";
import { buildSingleAmountVar } from "../../email";
import { generateWithdrawalFormPdf } from "../email/withdrawal-pdf";
import { resolveFrontById, resolveDefaultFront } from "../front-resolver";
import { customers, termsVersions } from "@shared/schema";
import { desc } from "drizzle-orm";

const TAG = "ShipmentService";

/**
 * Task #631 — fellesnavn for carrier-rendring i kunde-e-poster.
 * Faller tilbake til "Posten" når carrier er ukjent slik at malene
 * alltid har en lesbar verdi.
 */
export function carrierDisplayName(carrier: string | null | undefined): string {
  const c = (carrier ?? "").toLowerCase();
  if (c.includes("postnord")) return "PostNord";
  if (c.includes("posten")) return "Posten";
  if (c.includes("bring")) return "Bring";
  if (c.includes("helthjem")) return "Helthjem";
  return carrier && carrier.length > 0 ? carrier : "Posten";
}

/**
 * Task #631 — bygg en kunde-vennlig sporings-URL basert på carrier.
 * PostNord/Posten deler tracking-side; Bring har egen.
 */
export function buildTrackingUrl(carrier: string | null | undefined, trackingNumber: string): string {
  const c = (carrier ?? "").toLowerCase();
  if (c.includes("posten") || c.includes("postnord")) {
    return `https://sporing.posten.no/sporing?KOLLINUMMER=${encodeURIComponent(trackingNumber)}`;
  }
  return `https://tracking.bring.no/tracking/${encodeURIComponent(trackingNumber)}`;
}

/**
 * Task #615 — deterministisk fingerprint for tracking-events som
 * mangler stabil rawId fra carrier (f.eks. Bring v2 returnerer ikke
 * id pr. event). Brukes som rawId slik at UNIQUE-indeksen
 * `(subject_type, subject_id, raw_id)` deduplerer mellom polls —
 * Postgres dedupliserer ikke NULL.
 */
export function buildTrackingEventFingerprint(args: {
  subjectType: "shipment" | "withdrawal";
  subjectId: string;
  carrier?: string | null;
  type: string;
  occurredAt: string;
  location?: string | null;
  description?: string | null;
}): string {
  const h = createHash("sha1");
  const parts = [
    args.subjectType,
    args.subjectId,
    args.carrier ?? "",
    args.type,
    args.occurredAt,
    args.location ?? "",
    args.description ?? "",
  ];
  h.update(parts.join("|"));
  return `fp_${h.digest("hex").slice(0, 24)}`;
}

export class ShipmentError extends Error {
  constructor(message: string, public code: string = "shipment_error") {
    super(message);
  }
}

export interface PendingShipmentDto {
  shipmentId: string;
  orderId: string;
  orderRef: string | null;
  partnerId: string | null;
  customer: { name: string; email: string | null; phone: string | null; address: string | null; zipCode: string | null; city: string | null };
  items: Array<{ sku: string | null; productName: string; quantity: number; pickInstructions?: string | null }>;
  invoiceNumber: string | null;
  invoicePdfUrl: string | null;
  /** Task #1987 — lager ordren pakkes fra (orders.warehouse_id). */
  warehouseId: string | null;
  /** Task #1987 — kort kode (warehouses.code) for pakkeseddel-header. */
  warehouseCode: string | null;
  /** Task #1987 — visningsnavn (warehouses.name). */
  warehouseName: string | null;
}

export interface PullArgs {
  partnerId: string;
  batchSize?: number;
  frontIds?: string[];
  /**
   * Task #1971 — Begrens ordre til de som er rutet til ett av partnerens
   * warehouses. Verdiene resolves typisk fra (a) partner.warehouseIds i
   * `system_settings.threepl_partners` eller (b) `warehouses` der
   * `threepl_partner_id = <id>` for DB-baserte partnere. NULL/tom array
   * = ingen warehouse-filter (bakoverkompatibel default for én-warehouse-
   * installasjoner).
   */
  warehouseIds?: string[];
}

/**
 * Atomisk: marker `batchSize` ordre som "picking" og sett shipments-rad.
 * For deliveryMethod='in_package'-ordre: utsted faktura nå (idempotent).
 * Returner DTO med signed PDF-URL.
 */
export async function pullPendingShipments(args: PullArgs): Promise<PendingShipmentDto[]> {
  const batch = Math.min(args.batchSize ?? 25, 100);

  // Task #1971 — resolve partnerens warehouseIds. Eksplisitt arg vinner
  // (kan komme fra cache/inn-route), ellers slå opp warehouses som er
  // bundet til partneren via `threepl_partner_id`. Tom = ingen filter.
  let warehouseIds = args.warehouseIds;
  if (!warehouseIds || warehouseIds.length === 0) {
    const owned = await db.execute<{ id: string }>(sql`
      SELECT id FROM warehouses
      WHERE threepl_partner_id = ${args.partnerId}
        AND COALESCE(is_active, TRUE) = TRUE
    `);
    const rows = (owned.rows as unknown as Array<{ id: string }>) ?? [];
    if (rows.length > 0) warehouseIds = rows.map((r) => r.id);
  }
  const warehouseFilter = warehouseIds && warehouseIds.length > 0 ? warehouseIds : null;

  // Task #1971 — Auto-rute ordre uten warehouse_id FØR vi anvender
  // partner-filteret. Uten dette ville en migrasjon med flere lager
  // sluppet partneren tom selv om det finnes pending ordrer (legacy/
  // null-routet). Vi router en liten pre-batch (2x batchSize for å gi
  // room til at noen ruter til andre lager), persisterer warehouse_id,
  // og lar deretter den vanlige FOR UPDATE-spørringen ta dem.
  if (warehouseFilter) {
    try {
      const unrouted = await db.execute<{ id: string; country_code: string | null; zip_code: string | null }>(sql`
        SELECT o.id, o.country_code, o.zip_code FROM orders o
        LEFT JOIN shipments s ON s.order_id = o.id AND s.status NOT IN ('cancelled')
        WHERE COALESCE(o.engine, 'woo') = 'internal'
          AND o.status IN ('paid', 'processing')
          AND s.id IS NULL
          AND o.warehouse_id IS NULL
          ${args.frontIds && args.frontIds.length > 0 ? sql`AND o.front_id = ANY(${args.frontIds})` : sql``}
        ORDER BY o.created_at ASC
        LIMIT ${batch * 2}
      `);
      const unroutedRows = (unrouted.rows as unknown as Array<{ id: string; country_code: string | null; zip_code: string | null }>) ?? [];
      if (unroutedRows.length > 0) {
        const { pickWarehouseForOrder } = await import("../warehouse-router");
        for (const u of unroutedRows) {
          try {
            const items = await db.execute<{ sku: string | null; quantity: number }>(sql`
              SELECT sku, quantity FROM order_items WHERE order_id = ${u.id}
            `);
            const decision = await pickWarehouseForOrder({
              id: u.id,
              countryCode: u.country_code ?? null,
              postalCode: u.zip_code ?? null,
              items: ((items.rows as unknown as Array<{ sku: string | null; quantity: number }>) ?? [])
                .map((i) => ({ sku: i.sku, quantity: i.quantity })),
            });
            if (decision.warehouseId) {
              await db.execute(sql`
                UPDATE orders SET warehouse_id = ${decision.warehouseId}, updated_at = NOW()
                WHERE id = ${u.id} AND warehouse_id IS NULL
              `);
            }
          } catch (err) {
            logger.error(TAG, "auto-route unrouted order failed", { orderId: u.id, error: String(err) });
          }
        }
      }
    } catch (err) {
      logger.error(TAG, "auto-route pre-pass failed", { error: String(err) });
    }
  }

  // Velg ordre i 'paid' eller 'processing' med engine='internal' og som ikke har shipments enda.
  const pending = await db.execute<Order>(sql`
    SELECT o.* FROM orders o
    LEFT JOIN shipments s ON s.order_id = o.id AND s.status NOT IN ('cancelled')
    WHERE COALESCE(o.engine, 'woo') = 'internal'
      AND o.status IN ('paid', 'processing')
      AND s.id IS NULL
      ${args.frontIds && args.frontIds.length > 0 ? sql`AND o.front_id = ANY(${args.frontIds})` : sql``}
      ${warehouseFilter ? sql`AND o.warehouse_id = ANY(${warehouseFilter})` : sql``}
    ORDER BY o.created_at ASC
    LIMIT ${batch}
    FOR UPDATE OF o SKIP LOCKED
  `);

  const rows = (pending.rows as unknown as Order[]) ?? [];
  if (rows.length === 0) return [];

  // Task #1987 — slå opp warehouse-kode/navn for header på pakkeseddel
  // hos 3PL-en. Én spørring for alle ordrer i batchen.
  const whIds = Array.from(new Set(rows.map((r) => r.warehouseId).filter((id): id is string => !!id)));
  const whInfo = new Map<string, { code: string; name: string }>();
  if (whIds.length > 0) {
    const whRows = await db.execute<{ id: string; code: string; name: string }>(sql`
      SELECT id, code, name FROM warehouses WHERE id = ANY(${whIds})
    `);
    for (const w of (whRows.rows as unknown as Array<{ id: string; code: string; name: string }>) ?? []) {
      whInfo.set(w.id, { code: w.code, name: w.name });
    }
  }

  const out: PendingShipmentDto[] = [];
  for (const order of rows) {
    try {
      const result = await db.transaction(async (tx) => {
        // Insert shipment-rad (status=picking)
        const [ship] = await tx.insert(shipments).values({
          orderId: order.id,
          frontId: order.frontId,
          partnerId: args.partnerId,
          warehouseId: order.warehouseId ?? null,
          status: "picking",
        }).returning();

        // Sett ordre-status til processing hvis paid
        if (order.status === "paid") {
          await tx.update(orders).set({ status: "processing", updatedAt: new Date() })
            .where(eq(orders.id, order.id));
        }
        return ship;
      });

      // Utsted faktura hvis i_pakke (utenfor transaksjonen — issueInvoice har egen tx)
      let invoiceNumber: string | null = null;
      let invoicePdfUrl: string | null = null;
      if ((order.deliveryMethod ?? "portal_only") === "in_package") {
        try {
          const issued = await issueInvoice(order.id);
          invoiceNumber = issued.invoiceNumber;
          if (issued.pdfPath) {
            invoicePdfUrl = await signedArchiveUrl(issued.pdfPath, 3600);
          }
        } catch (err: unknown) {
          logger.error(TAG, "Invoice issuance failed during pull", { orderId: order.id, error: String(err) });
        }
      }

      // Hent items. Task #1976 — LEFT JOIN bundles på sku=bundle_sku så
      // 3PL-payloaden får med pick_instructions for bundle-linjer
      // (NULL for vanlige produkter).
      const items = await db.execute<{ sku: string | null; productName: string; quantity: number; pickInstructions: string | null }>(sql`
        SELECT oi.sku,
               oi.product_name AS "productName",
               oi.quantity,
               b.pick_instructions AS "pickInstructions"
        FROM order_items oi
        LEFT JOIN bundles b ON b.bundle_sku = oi.sku
        WHERE oi.order_id = ${order.id}
      `);

      const wh = order.warehouseId ? whInfo.get(order.warehouseId) ?? null : null;
      out.push({
        shipmentId: result.id,
        orderId: order.id,
        orderRef: order.wooOrderId ?? null,
        partnerId: args.partnerId,
        customer: {
          name: `${order.firstName ?? ""} ${order.lastName ?? ""}`.trim(),
          email: order.email ?? null,
          phone: order.phone ?? null,
          address: order.address ?? null,
          zipCode: order.zipCode ?? null,
          city: order.city ?? null,
        },
        items: (items.rows as unknown as Array<{ sku: string | null; productName: string; quantity: number; pickInstructions: string | null }>) ?? [],
        invoiceNumber,
        invoicePdfUrl,
        warehouseId: order.warehouseId ?? null,
        warehouseCode: wh?.code ?? null,
        warehouseName: wh?.name ?? null,
      });
    } catch (err: unknown) {
      logger.error(TAG, "pullPendingShipments row failed", { orderId: order.id, error: String(err) });
    }
  }
  return out;
}

export interface MarkShippedArgs {
  shipmentId: string;
  partnerId: string;
  carrier: string;
  trackingNumber: string;
  providerRef?: string;
  shippedAt?: Date;
}

export async function markShipped(args: MarkShippedArgs): Promise<Shipment> {
  const [ship] = await db.select().from(shipments).where(eq(shipments.id, args.shipmentId));
  if (!ship) throw new ShipmentError("shipment not found", "not_found");
  if (ship.partnerId && ship.partnerId !== args.partnerId) {
    throw new ShipmentError("partner mismatch", "forbidden");
  }
  if (ship.status === "shipped" || ship.status === "delivered") {
    return ship; // idempotent
  }

  const shippedAt = args.shippedAt ?? new Date();
  const [updated] = await db.update(shipments).set({
    status: "shipped",
    carrier: args.carrier,
    trackingNumber: args.trackingNumber,
    providerRef: args.providerRef ?? ship.providerRef,
    shippedAt,
    updatedAt: new Date(),
  }).where(eq(shipments.id, args.shipmentId)).returning();

  await db.update(orders).set({ status: "shipped", updatedAt: new Date() })
    .where(eq(orders.id, ship.orderId));

  // Utsted faktura hvis deliveryMethod='email' — skjer FØR e-post-trigger så
  // vi kan vedlegge fakturaen i samme sending som forsendelses-bekreftelsen.
  const [order] = await db.select().from(orders).where(eq(orders.id, ship.orderId));
  let invoicePdfPath: string | null = null;
  let invoiceNumber: string | null = null;
  // Task #935 — beholder hele invoice-raden + KID slik at invoice_issued
  // kan rendre {{invoiceTotalFormatted}}, {{dueDate}} og {{kid}}
  // (variablene var deklarert i malen men ble ikke fylt inn før).
  let issuedInvoice: typeof invoices.$inferSelect | null = null;
  let issuedKid: string | null = null;
  if (order && order.deliveryMethod === "email") {
    try {
      const result = await issueInvoice(order.id);
      invoicePdfPath = result.pdfPath || null;
      invoiceNumber = result.invoiceNumber || null;
      issuedInvoice = result.invoice ?? null;
      issuedKid = result.kid ?? null;
    } catch (err: unknown) {
      logger.error(TAG, "Invoice issuance on shipped failed", { orderId: order.id, error: String(err) });
    }
  }

  // Send shipping_confirmation + angreskjema (+ faktura hvis e-postlevering).
  // EmailDispatcher er idempotent på (orderId, kind), så et retry-anrop er trygt.
  if (order) {
    try {
      const trackingTemplate = updated.carrier?.toLowerCase().includes("posten")
        ? `https://sporing.posten.no/sporing?KOLLINUMMER=${encodeURIComponent(updated.trackingNumber ?? "")}`
        : `https://tracking.bring.no/tracking/${encodeURIComponent(updated.trackingNumber ?? "")}`;

      const ctx = order.frontId ? await resolveFrontById(order.frontId) : await resolveDefaultFront();
      const [customer] = order.customerId
        ? await db.select().from(customers).where(eq(customers.id, order.customerId)).limit(1)
        : [null];

      // Hent gjeldende vilkårs-versjon for angrerett (front-spesifikk hvis finnes,
      // ellers global). Vi snapshotter mot denne så skjemaet er sporbart.
      let withdrawalTerms = null;
      if (order.frontId) {
        const [v] = await db.select().from(termsVersions)
          .where(and(eq(termsVersions.kind, "withdrawal"), eq(termsVersions.frontId, order.frontId)))
          .orderBy(desc(termsVersions.effectiveAt))
          .limit(1);
        withdrawalTerms = v ?? null;
      }
      if (!withdrawalTerms) {
        const [v] = await db.select().from(termsVersions)
          .where(eq(termsVersions.kind, "withdrawal"))
          .orderBy(desc(termsVersions.effectiveAt))
          .limit(1);
        withdrawalTerms = v ?? null;
      }

      const withdrawalPdf = await generateWithdrawalFormPdf({
        order,
        customer: customer ?? null,
        company: ctx?.company ?? null,
        terms: withdrawalTerms,
        brandName: ctx?.front.name ?? "Ditt Produkt",
        supportEmail: ctx?.emailSender?.replyToEmail ?? ctx?.company?.email ?? "support@vitapura.com",
      });

      const attachments: Array<{
        kind: "invoice" | "withdrawal_form";
        pdf?: Buffer;
        pdfPath?: string;
        filename: string;
      }> = [{
        kind: "withdrawal_form",
        pdf: withdrawalPdf,
        filename: `angreskjema-${order.wooOrderId ?? order.id}.pdf`,
      }];
      if (invoicePdfPath) {
        attachments.push({
          kind: "invoice",
          pdfPath: invoicePdfPath,
          filename: `faktura-${invoiceNumber ?? order.id}.pdf`,
        });
      }

      await sendOrderEmail({
        kind: "shipping_confirmation",
        orderId: order.id,
        attachments,
        variables: {
          trackingNumber: updated.trackingNumber ?? "",
          trackingUrl: trackingTemplate,
          carrierName: updated.carrier ?? "Posten",
        },
      });

      // Hvis e-postlevering, send egen invoice_issued-mail i tillegg
      // (uavhengig kind = idempotent egen rad).
      if (order.deliveryMethod === "email" && invoicePdfPath) {
        // Task #935 — bygg valuta-aware `invoiceTotalFormatted`,
        // formater dueDate på nb-NO og fyll {{kid}} fra issueInvoice.
        // Faktura-amount er i øre (minor units) og bokført i NOK; vi
        // viser den i ordrens displayCurrency med NOK i parens.
        const invoiceCurrency = issuedInvoice?.currency ?? "NOK";
        const displayCcy = order.displayCurrency ?? null;
        const displayLocale = order.displayLocale ?? "nb-NO";
        const amountMinor = issuedInvoice?.amount ?? 0;
        let invoiceTotalFormatted = "";
        let invoiceTotalLegacy = "";
        try {
          invoiceTotalFormatted = await buildSingleAmountVar({
            amountMinor,
            orderCurrency: invoiceCurrency,
            displayCurrency: displayCcy,
            locale: displayLocale,
          });
          invoiceTotalLegacy = (amountMinor / 100).toLocaleString("nb-NO", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });
        } catch (err: unknown) {
          logger.warn(TAG, "invoiceTotalFormatted build failed", { orderId: order.id, error: String(err) });
          invoiceTotalLegacy = (amountMinor / 100).toLocaleString("nb-NO", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });
          invoiceTotalFormatted = `kr ${invoiceTotalLegacy}`;
        }
        const dueDateLabel = issuedInvoice?.dueAt
          ? new Date(issuedInvoice.dueAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })
          : "";

        await sendOrderEmail({
          kind: "invoice_issued",
          orderId: order.id,
          attachments: [{
            kind: "invoice",
            pdfPath: invoicePdfPath,
            filename: `faktura-${invoiceNumber ?? order.id}.pdf`,
          }],
          variables: {
            invoiceNumber: invoiceNumber ?? "",
            invoiceTotal: invoiceTotalLegacy,
            invoiceTotalFormatted,
            dueDate: dueDateLabel,
            kid: issuedKid ?? "",
            accountNumber: ctx?.company?.bankAccount ?? "",
          },
        });
      }
    } catch (err: unknown) {
      logger.error(TAG, "shipping_confirmation email failed", { orderId: order.id, error: String(err) });
    }
  }

  return updated;
}

export interface MarkCancelledArgs {
  shipmentId: string;
  partnerId: string;
  reason: string;
}

export async function markCancelled(args: MarkCancelledArgs): Promise<Shipment> {
  const [ship] = await db.select().from(shipments).where(eq(shipments.id, args.shipmentId));
  if (!ship) throw new ShipmentError("shipment not found", "not_found");
  if (ship.partnerId && ship.partnerId !== args.partnerId) {
    throw new ShipmentError("partner mismatch", "forbidden");
  }
  const [updated] = await db.update(shipments).set({
    status: "cancelled",
    cancelReason: args.reason,
    cancelledAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(shipments.id, args.shipmentId)).returning();
  return updated;
}

export interface AppendTrackingArgs {
  shipmentId: string;
  carrier?: string | null;
  events: Array<{
    type: string;
    occurredAt: string;
    location?: string;
    description?: string;
    status?: string;
    rawId?: string;
    raw?: unknown;
  }>;
}

/**
 * Append tracking-events idempotent (dedup på rawId). Hvis 'delivered',
 * oppdater status og ordre.
 *
 * Task #615: Skriver i tillegg til normalisert
 * `shipment_tracking_events`-tabell slik at kunde-portalen og admin
 * kan vise en visuell tidslinje uten å parse JSONB. Den gamle
 * `shipments.events` JSONB-kolonnen beholdes for back-compat.
 */
export async function appendTrackingEvents(args: AppendTrackingArgs): Promise<Shipment> {
  const [ship] = await db.select().from(shipments).where(eq(shipments.id, args.shipmentId));
  if (!ship) throw new ShipmentError("shipment not found", "not_found");
  const carrier = args.carrier ?? ship.carrier ?? null;
  // Task #615 — sørg for at hver event har en stabil rawId. Carriers
  // som Bring sender ikke id pr. event, så vi bygger en fingerprint
  // basert på subject + felter. Dette lar både JSONB-dedupen under og
  // UNIQUE-indeksen i shipment_tracking_events fange duplikater.
  const normalized = args.events.map((ev) => ({
    ...ev,
    rawId: ev.rawId ?? buildTrackingEventFingerprint({
      subjectType: "shipment",
      subjectId: ship.id,
      carrier,
      type: ev.type,
      occurredAt: ev.occurredAt,
      location: ev.location ?? null,
      description: ev.description ?? null,
    }),
  }));
  const existing = (ship.events as Array<{ rawId?: string; type: string }>) ?? [];
  const seen = new Set(existing.filter((e) => e.rawId).map((e) => e.rawId as string));
  const merged = [...existing];
  const newEvents: typeof normalized = [];
  let delivered = false;
  for (const ev of normalized) {
    if (seen.has(ev.rawId)) continue;
    seen.add(ev.rawId);
    merged.push(ev);
    newEvents.push(ev);
    if (ev.type === "delivered") delivered = true;
  }

  // Skip DB-update om alle events var duplikater (ingen nye + ingen
  // status-endring) — sparer skriv-trafikk for shipments som pollas
  // hver time uten å få ny carrier-info.
  let updated: Shipment = ship;
  if (newEvents.length > 0 || (delivered && ship.status !== "delivered")) {
    const updates: Record<string, unknown> = { events: merged, updatedAt: new Date() };
    if (delivered && ship.status !== "delivered") {
      updates.status = "delivered";
      updates.deliveredAt = new Date();
    }
    [updated] = await db.update(shipments).set(updates).where(eq(shipments.id, args.shipmentId)).returning();
  }

  // Persister normaliserte events (best-effort — feiler vi her må vi
  // ikke rulle tilbake JSONB-oppdateringen, og dedup-uniqueIndex tar
  // race-conditions hvis to pollere kjører samtidig).
  let persistedNewTypes = new Set<string>();
  if (newEvents.length > 0) {
    try {
      const inserted = await db.insert(shipmentTrackingEvents).values(newEvents.map((ev) => ({
        subjectType: "shipment",
        subjectId: ship.id,
        carrier,
        type: ev.type,
        status: ev.status ?? null,
        occurredAt: new Date(ev.occurredAt),
        location: ev.location ?? null,
        description: ev.description ?? null,
        rawId: ev.rawId,
        raw: ev.raw ?? null,
      }))).onConflictDoNothing().returning({ type: shipmentTrackingEvents.type });
      // Bruk DB-bekreftede inserts som sannhet for hva som er "nytt" —
      // unngår at en JSONB-only ny event (uten DB-insert pga. race med
      // annen poller) trigger duplikate varsler.
      persistedNewTypes = new Set(inserted.map((r) => r.type));
    } catch (err: unknown) {
      logger.warn(TAG, "shipment_tracking_events insert failed", { shipmentId: ship.id, error: String(err) });
    }
  }

  // Task #631 — proaktive sporings-varsler. Sender e-post til kunden
  // når carrier rapporterer 'out_for_delivery' eller 'delivered'.
  // Idempotent via UNIQUE(orderId, kind) i email_outbox så vi kan
  // trygt kalle igjen uten å duplisere — best-effort, vi feiler ikke
  // tracking-flyten hvis e-posten ikke går igjennom.
  if (persistedNewTypes.size > 0) {
    const trackingNumber = updated.trackingNumber ?? ship.trackingNumber ?? "";
    const carrierName = carrierDisplayName(carrier);
    const trackingUrl = trackingNumber ? buildTrackingUrl(carrier, trackingNumber) : "";
    const baseVars: Record<string, string> = {
      trackingNumber,
      trackingUrl,
      carrierName,
    };
    if (persistedNewTypes.has("out_for_delivery")) {
      try {
        await sendOrderEmail({
          kind: "shipment_out_for_delivery",
          orderId: ship.orderId,
          variables: baseVars,
        });
      } catch (err: unknown) {
        logger.warn(TAG, "shipment_out_for_delivery email failed", { orderId: ship.orderId, error: String(err) });
      }
      // Task #1045 — parallelt SMS-spor. Idempotent via
      // sms_outbox UNIQUE(orderId, kind), så et nytt poll-kall
      // som re-trigger persistedNewTypes ikke gir duplikat-SMS.
      try {
        await sendOrderSms({
          kind: "shipment_out_for_delivery_sms",
          orderId: ship.orderId,
          variables: baseVars,
        });
      } catch (err: unknown) {
        logger.warn(TAG, "shipment_out_for_delivery sms failed", { orderId: ship.orderId, error: String(err) });
      }
    }
    if (persistedNewTypes.has("delivered")) {
      try {
        await sendOrderEmail({
          kind: "shipment_delivered",
          orderId: ship.orderId,
          variables: baseVars,
        });
      } catch (err: unknown) {
        logger.warn(TAG, "shipment_delivered email failed", { orderId: ship.orderId, error: String(err) });
      }
      try {
        await sendOrderSms({
          kind: "shipment_delivered_sms",
          orderId: ship.orderId,
          variables: baseVars,
        });
      } catch (err: unknown) {
        logger.warn(TAG, "shipment_delivered sms failed", { orderId: ship.orderId, error: String(err) });
      }
    }
  }

  if (delivered) {
    await db.update(orders).set({ status: "completed", updatedAt: new Date() })
      .where(eq(orders.id, ship.orderId));

    // Task #2438 — BaaS webhook: emit `order.fulfilled` når ordren faktisk
    // er levert. Best-effort, fire-and-forget; dispatcheren håndterer
    // retries/dead-letter selv.
    try {
      const [orderForEvent] = await db
        .select({
          id: orders.id,
          tenantId: orders.tenantId,
          status: orders.status,
          orderValue: orders.orderValue,
          currency: orders.currency,
          customerId: orders.customerId,
          email: orders.email,
        })
        .from(orders)
        .where(eq(orders.id, ship.orderId))
        .limit(1);
      if (orderForEvent?.tenantId) {
        const { dispatchWebhookEvent } = await import("../webhook-dispatcher");
        void dispatchWebhookEvent({
          tenantId: orderForEvent.tenantId,
          eventType: "order.fulfilled",
          data: {
            order_id: orderForEvent.id,
            status: orderForEvent.status,
            order_value_ore: orderForEvent.orderValue,
            currency: orderForEvent.currency,
            customer_id: orderForEvent.customerId,
            email: orderForEvent.email,
            shipment_id: ship.id,
            tracking_number: updated.trackingNumber ?? ship.trackingNumber ?? null,
            carrier: carrier,
            delivered_at: (updated.deliveredAt ?? new Date()).toISOString(),
          },
        }).catch(() => null);
      }
    } catch (err) {
      logger.warn(TAG, "BaaS order.fulfilled dispatch failed", {
        orderId: ship.orderId,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // Task #2373 — Lønnsomhetsmotor Fase 2: snapshot faktisk margin når
    // ordren faktisk er levert. Best-effort + idempotent (UPSERT).
    try {
      const { snapshotOrderEconomics, attachMarketingCac } =
        await import("../profit-engine/order-economics");
      await attachMarketingCac(ship.orderId).catch(() => null);
      await snapshotOrderEconomics(ship.orderId);
    } catch (err: unknown) {
      logger.warn(TAG, "profit-engine snapshotOrderEconomics failed", { orderId: ship.orderId, error: String(err) });
    }

    // Task #2004 (RR-2) — marker abo-første-leveranse hvis ordren tilhører
    // et abonnement og feltet ikke er satt enda. Idempotent. Best-effort:
    // feiler vi her skal det ikke ta tracking-flyten med seg.
    try {
      const { markSubscriptionFirstDeliveryIfApplicable } = await import("../return-auto-decision");
      await markSubscriptionFirstDeliveryIfApplicable(ship.orderId, updated.deliveredAt ?? new Date());
    } catch (err: unknown) {
      logger.warn(TAG, "RR-2 markSubscriptionFirstDeliveryIfApplicable failed", { orderId: ship.orderId, error: String(err) });
    }

    // Task #805 — ved leveranse: konverter eventuell verve-kode
    // ordren ble lagt med. Best-effort + idempotent (credit-service
    // dedup-er på referralId+customerId+kind), så gjentatte
    // delivered-events ikke dobbel-krediterer. Vi oppretter også
    // en customer-rad for kjøperen hvis det mangler, slik at
    // refereeCustomerId kan settes.
    try {
      const [orderRow] = await db
        .select({
          id: orders.id,
          customerId: orders.customerId,
          phone: orders.phone,
          email: orders.email,
          firstName: orders.firstName,
          lastName: orders.lastName,
          referralCode: orders.referralCode,
        })
        .from(orders)
        .where(eq(orders.id, ship.orderId))
        .limit(1);
      const code = orderRow?.referralCode?.trim();
      if (orderRow && code) {
        let refereeCustomerId = orderRow.customerId ?? null;
        if (!refereeCustomerId && orderRow.phone) {
          const { upsertCustomerByPhone } = await import("../../storage/orders");
          const upserted = await upsertCustomerByPhone({
            phone: orderRow.phone,
            email: orderRow.email,
            firstName: orderRow.firstName,
            lastName: orderRow.lastName,
            totalRevenue: 0,
          } as Parameters<typeof upsertCustomerByPhone>[0]);
          refereeCustomerId = upserted?.id ?? null;
          if (refereeCustomerId) {
            await db.update(orders)
              .set({ customerId: refereeCustomerId })
              .where(eq(orders.id, ship.orderId));
          }
        }
        if (refereeCustomerId) {
          const referralSvc = await import("../referral-service");
          await referralSvc.convertReferral({
            code,
            refereeCustomerId,
            refereeOrderId: ship.orderId,
          });
        }
      }
    } catch (err) {
      logger.warn(TAG, "Referral conversion at delivery failed (order still completed)", {
        orderId: ship.orderId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return updated;
}
