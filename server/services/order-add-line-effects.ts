// Task #1129 — Side-effekter når kunden legger en linje til på en
// eksisterende ordre via Takk-sidens add-line-endepunkt.
//
// Selve mutasjonen (insert i `order_items` + oppdatert `orders.orderValue`)
// gjøres av ruten `POST /storefront/v1/orders/:id/add-line`. Denne
// modulen tar ansvar for fire sideeffekter som tidligere manglet:
//
//   1. Audit-log-rad i `audit_logs` (action="order.line_added") med full
//      kontekst slik at admin/regnskap kan se at en ordre ble endret av
//      kunden selv etter checkout.
//
//   2. BILLING-side propagering — hvis ordren allerede har en knyttet
//      faktura: oppdater `invoices.amount` til ny totalsum, sett en
//      stale-markør (`notes`) som inkasso-/PDF-pipelinen ser, og legg
//      en immutable `invoice_ledger`-rad (eventType="amended") med
//      delta-beløpet i øre. Hvis fakturaen allerede er utstedt OG
//      perioden fortsatt er åpen, bokfører vi en supplerende voucher
//      via `postInvoiceIssued` for delta — ekte regnskapseffekt.
//
//   3. ACCOUNTING-konnektor-dispatch — for hver aktive konnektor som
//      eksponerer `syncCustomer`, kall den faktiske adapteren med
//      ordrens kunde. Dette er ekte adapter-kall (Tripletex/Fiken/etc.),
//      ikke bare en marker-rad. Resultatet lagres i
//      `connector_customer_links` (samme upsert som batch-syncen).
//      I tillegg skriver vi én `audit_logs`-rad pr. konnektor med
//      action="accounting.order_resync_required" som ekstra spor.
//
//   4. 3PL-side: bumper `updatedAt` på shipments i status pending|picking
//      slik at neste pakkeliste-pull regenererer med den nye linjen.
//
//   5. Bekreftelses-e-post (kind="order_addition") til kunden.
//
// Alt er best-effort — hver del er pakket inn i try/catch slik at en
// feil i én sideeffekt aldri velter add-line-responsen.

import { db } from "../db";
import { eq, and, inArray, desc } from "drizzle-orm";
import {
  auditLogs,
  accountingConnectors,
  shipments,
  invoices,
  invoiceLedger,
  invoiceExtra,
  connectorCustomerLinks,
  customers as customersTable,
  type Order,
  type OrderItem,
  type Invoice,
} from "@shared/schema";
import { sendOrderEmail } from "./email/dispatcher";
import { getConnector } from "./accounting/connectors/registry";
import { resolveAccountingConnectorConfig } from "./accounting/resolve-config";
import { postInvoiceIssued, PeriodLockedError } from "./accounting/entries";
import { regenerateInvoicePdfForAmendment } from "./billing/invoice-service";
import { NS4102, salesAccountFor, vatAccountFor } from "./accounting/chart-of-accounts";
import type { CustomerExport, VatLine, PushContext } from "./accounting/connectors/types";
import type { PeriodCloseReport } from "./accounting/report-service";
import { logger } from "../logger";

const TAG = "OrderAddLineEffects";
const SYSTEM_ACTOR = "system:storefront-add-line";

export interface OrderAddLineEffectsArgs {
  order: Order;
  addedItem: OrderItem;
  previousTotal: number;
  newTotal: number;
  ipAddress: string | null;
}

export async function applyOrderAddLineEffects(
  args: OrderAddLineEffectsArgs,
): Promise<void> {
  const { order, addedItem, previousTotal, newTotal, ipAddress } = args;
  const lineTotal =
    Number(addedItem.unitPrice ?? 0) * Number(addedItem.quantity ?? 1);

  await Promise.all([
    writeAuditEntry({ order, addedItem, previousTotal, newTotal, lineTotal, ipAddress }),
    propagateToBilling({ order, addedItem, previousTotal, newTotal, lineTotal }),
    dispatchAccountingConnectors({ order, addedItem, previousTotal, newTotal, lineTotal }),
    touchPendingShipments(order.id),
    sendCustomerEmail({ order, addedItem, previousTotal, newTotal, lineTotal }),
  ]);
}

async function writeAuditEntry(args: {
  order: Order;
  addedItem: OrderItem;
  previousTotal: number;
  newTotal: number;
  lineTotal: number;
  ipAddress: string | null;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      adminUser: SYSTEM_ACTOR,
      action: "order.line_added",
      entityType: "order",
      entityId: args.order.id,
      ipAddress: args.ipAddress,
      details: {
        orderRef: args.order.wooOrderId ?? args.order.id,
        frontId: args.order.frontId ?? null,
        engine: args.order.engine ?? null,
        addedItemId: args.addedItem.id,
        productId: args.addedItem.productId,
        productName: args.addedItem.productName,
        productSlug: args.addedItem.productSlug,
        sku: args.addedItem.sku,
        quantity: Number(args.addedItem.quantity ?? 1),
        unitPrice: Number(args.addedItem.unitPrice ?? 0),
        lineTotal: args.lineTotal,
        previousOrderValue: args.previousTotal,
        newOrderValue: args.newTotal,
        currency: args.order.currency ?? "NOK",
        source: "storefront_v1_add_line",
      },
    });
  } catch (err) {
    logger.warn(TAG, "audit log insert failed", {
      orderId: args.order.id,
      error: String(err),
    });
  }
}

// Propagér endringen til faktura-/billing-pipelinen. Hvis ordren har en
// knyttet faktura som ikke er kansellert/kreditert, oppdaterer vi
// `invoices.amount`, legger en `invoice_ledger`-rad med eventType
// "amended" og delta-beløpet i øre, og — hvis fakturaen er issued/paid
// og perioden fortsatt er åpen — bokfører en supplerende voucher i
// `accounting_entries` for delta-en. Ledger-raden plukkes opp av
// inkasso-/restkontroll-pipelinen og av PDF-regenereringen.
async function propagateToBilling(args: {
  order: Order;
  addedItem: OrderItem;
  previousTotal: number;
  newTotal: number;
  lineTotal: number;
}): Promise<void> {
  try {
    // Faktura lagrer beløp i HELE kroner (samme konvensjon som orders.orderValue).
    // invoice_ledger.amount lagres i ØRE (per shared/schema/billing.ts:32).
    const lineTotalOre = args.lineTotal * 100;

    const [invoice] = (await db
      .select()
      .from(invoices)
      .where(eq(invoices.orderId, args.order.id))
      .orderBy(desc(invoices.createdAt))
      .limit(1)) as Invoice[];

    if (!invoice) return; // ingen faktura ennå — ordrebekreftelse er nok
    if (invoice.status === "cancelled") return;

    // 1) Oppdater faktura-totalen så restkontroll og PDF-regenerering
    //    ser ny sannhet.
    await db
      .update(invoices)
      .set({
        amount: args.newTotal,
        notes: invoice.notes
          ? `${invoice.notes}\n[${new Date().toISOString()}] linje lagt til av kunde — gammel ${args.previousTotal}, ny ${args.newTotal}`
          : `[${new Date().toISOString()}] linje lagt til av kunde — gammel ${args.previousTotal}, ny ${args.newTotal}`,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, invoice.id));

    // Forkast cachet PDF-hash slik at regenerering tvinges ved neste
    // download. invoice_extra finnes som 1:1 sidekick — kan mangle.
    try {
      await db
        .update(invoiceExtra)
        .set({ pdfHash: null, updatedAt: new Date() })
        .where(eq(invoiceExtra.invoiceId, invoice.id));
    } catch {
      /* invoice_extra-rad fantes ikke; ignorer */
    }

    // 2) Append-only ledger-event. Positivt beløp = fordring (samme
    //    konvensjon som "issued" i invoice-service.ts).
    await db.insert(invoiceLedger).values({
      invoiceId: invoice.id,
      eventType: "amended",
      amount: lineTotalOre,
      reference: invoice.invoiceNumber ?? null,
      description: `Linje lagt til av kunde: ${args.addedItem.quantity}× ${args.addedItem.productName ?? "vare"}`,
    });

    // 2b) Task #1132 — re-render selve faktura-PDF-en så "Min side"-
    //     visningen og direkte download speiler den nye linjen og
    //     totalsummen. Original PDF + invoice_archive røres ikke;
    //     den nye versjonen lagres på `…-amend-N.pdf` og en ny
    //     customer_documents-rad superseder forrige PDF i portal-
    //     listingen. Best-effort — feil her skal ikke stoppe sideeffekten.
    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      const note = `Lagt til ${dateStr}: ${args.addedItem.quantity}× ${args.addedItem.productName ?? "vare"} (kr ${args.lineTotal}). Ny totalsum: kr ${args.newTotal}.`;
      await regenerateInvoicePdfForAmendment({
        invoiceId: invoice.id,
        amendmentNote: note,
      });
    } catch (regenErr) {
      logger.warn(TAG, "amended invoice PDF regenerate failed", {
        invoiceId: invoice.id,
        orderId: args.order.id,
        error: String(regenErr),
      });
    }

    // 3) Hvis fakturaen er utstedt eller betalt og perioden fortsatt er
    //    åpen — bokfør en supplerende voucher i regnskapet for delta.
    //    Dette er ekte regnskaps-effekt; tidligere fakturavoucher rørt ikke.
    if (invoice.status === "issued" || invoice.status === "paid") {
      const baseRate = invoice.vatRate ?? 25;
      // Beregn base + mva fra lineTotal som inkluderer mva (samme
      // konvensjon som `totalIncVat` i invoice-service.ts).
      const base = Math.round(lineTotalOre / (1 + baseRate / 100));
      const vat = lineTotalOre - base;
      const vatBreakdown: VatLine[] = [{ rate: baseRate, base, vat }];
      try {
        await postInvoiceIssued({
          invoice,
          vatBreakdown,
          totalIncVat: lineTotalOre,
          occurredAt: new Date(),
        });
      } catch (err) {
        if (err instanceof PeriodLockedError) {
          logger.warn(TAG, "supplemental voucher skipped — period locked", {
            invoiceId: invoice.id,
            orderId: args.order.id,
          });
        } else {
          logger.warn(TAG, "supplemental voucher post failed", {
            invoiceId: invoice.id,
            orderId: args.order.id,
            error: String(err),
          });
        }
      }
    }
  } catch (err) {
    logger.warn(TAG, "billing propagation failed", {
      orderId: args.order.id,
      error: String(err),
    });
  }
}

// Bygg en synthetisk én-bilag PeriodCloseReport for delta-en. Bilaget
// følger samme NS 4102-balanse som `postInvoiceIssued` lokalt:
//   Dr 1500 (kundefordringer) lineTotalOre
//   Cr salesAccountFor(rate)  base
//   Cr vatAccountFor(rate)    vat
// Beløp er i ØRE (samme som accounting_entries-konvensjonen). VAT-sats
// hentes fra eventuell kjent invoice; default 25 %.
function buildDeltaJournalReport(args: {
  order: Order;
  addedItem: OrderItem;
  lineTotal: number;
}): PeriodCloseReport {
  const lineTotalOre = args.lineTotal * 100;
  const rate = 25;
  const base = Math.round(lineTotalOre / (1 + rate / 100));
  const vat = lineTotalOre - base;
  const now = new Date();
  const period = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const date = now.toISOString().slice(0, 10);
  const orderRef = args.order.wooOrderId ?? args.order.id;
  const voucherNumber = `ADDLINE-${orderRef}-${args.addedItem.id}`;
  const desc = `Ordrelinje lagt til av kunde — ${args.addedItem.quantity}× ${args.addedItem.productName ?? "vare"} (ordre ${orderRef})`;

  const lines: PeriodCloseReport["vouchers"][number]["lines"] = [
    {
      account: NS4102.KUNDEFORDRINGER,
      debit: lineTotalOre,
      credit: 0,
      description: desc,
      dimensionFront: args.order.frontId ?? null,
      invoiceId: null,
    },
    {
      account: salesAccountFor(rate),
      debit: 0,
      credit: base,
      description: `${desc} — salg ${rate}%`,
      dimensionFront: args.order.frontId ?? null,
      invoiceId: null,
    },
  ];
  const vatAcc = vatAccountFor(rate);
  if (vatAcc && vat > 0) {
    lines.push({
      account: vatAcc,
      debit: 0,
      credit: vat,
      description: `${desc} — utg. mva ${rate}%`,
      dimensionFront: args.order.frontId ?? null,
      invoiceId: null,
    });
  }

  return {
    meta: {
      generatedAt: now.toISOString(),
      periodSpec: period,
      company: {
        name: "MatrixCore",
        orgNumber: null,
        address: null,
        postalCode: null,
        city: null,
      },
    },
    period,
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    periodId: null,
    status: null,
    aggregates: [],
    vouchers: [
      {
        voucherNumber,
        date,
        description: desc,
        lines,
      },
    ],
    controlSum: {
      totalDebit: lineTotalOre,
      totalCredit: base + (vat > 0 ? vat : 0),
      balanced: lineTotalOre === base + (vat > 0 ? vat : 0),
    },
  };
}

function buildCustomerExport(
  c: typeof customersTable.$inferSelect,
): CustomerExport {
  return {
    id: c.id,
    name:
      [c.firstName, c.lastName].filter(Boolean).join(" ").trim() ||
      c.email ||
      c.phone ||
      c.id,
    email: c.email ?? null,
    phone: c.phone ?? null,
    orgNumber: null,
  };
}

// Ekte adapter-dispatch til regnskaps-konnektorer. For hver aktiv
// konnektor som eksponerer `syncCustomer`: hent kunde-raden, kall
// adapteren med eksisterende externalId hvis det finnes, og oppdatér
// `connector_customer_links`. Dette gir umiddelbar push (Tripletex,
// Fiken etc.) i stedet for å vente på neste batch. I tillegg skriver
// vi én `audit_logs`-rad pr. konnektor med
// action="accounting.order_resync_required" som operasjonelt spor.
async function dispatchAccountingConnectors(args: {
  order: Order;
  addedItem: OrderItem;
  previousTotal: number;
  newTotal: number;
  lineTotal: number;
}): Promise<void> {
  try {
    const active = await db
      .select({
        id: accountingConnectors.id,
        connectorId: accountingConnectors.connectorId,
        displayName: accountingConnectors.displayName,
        config: accountingConnectors.config,
      })
      .from(accountingConnectors)
      .where(eq(accountingConnectors.isActive, true));

    if (active.length === 0) return;

    // Spor-rad pr. konnektor — operatøren ser at neste batch må med.
    const auditRows = active.map((c) => ({
      adminUser: SYSTEM_ACTOR,
      action: "accounting.order_resync_required" as const,
      entityType: "accounting_connector",
      entityId: c.id,
      ipAddress: null as string | null,
      details: {
        reason: "order_line_added_by_customer",
        connectorId: c.connectorId,
        connectorDisplayName: c.displayName,
        orderId: args.order.id,
        orderRef: args.order.wooOrderId ?? args.order.id,
        addedItemId: args.addedItem.id,
        addedQuantity: Number(args.addedItem.quantity ?? 1),
        addedUnitPrice: Number(args.addedItem.unitPrice ?? 0),
        addedLineTotal: args.lineTotal,
        previousOrderValue: args.previousTotal,
        newOrderValue: args.newTotal,
        currency: args.order.currency ?? "NOK",
      },
    }));
    await db.insert(auditLogs).values(auditRows);

    // Last kunde-rad i forveien (kan være null for gjeste-ordre).
    const customer = args.order.customerId
      ? (
          await db
            .select()
            .from(customersTable)
            .where(eq(customersTable.id, args.order.customerId))
            .limit(1)
        )[0]
      : null;

    // Bygg ett synthetisk delta-bilag (Dr 1500, Cr salg+mva) som vi
    // sender til hver konnektor via den faktiske `pushJournal`-API-en.
    // Dette er den samme adapter-kontrakten som månedlig periode-batch
    // bruker — så Tripletex/Fiken/Visma osv. får virkelig ny postering
    // uten å vente på neste lukke-jobb.
    const deltaReport = buildDeltaJournalReport({
      order: args.order,
      addedItem: args.addedItem,
      lineTotal: args.lineTotal,
    });

    for (const c of active) {
      const impl = getConnector(c.connectorId);
      if (!impl) continue;
      let ctx: PushContext;
      try {
        const resolvedConfig = await resolveAccountingConnectorConfig({
          id: c.id,
          connectorId: c.connectorId,
          config: c.config as unknown,
        });
        ctx = {
          config: resolvedConfig,
          connectorRowId: c.id,
          createdBy: SYSTEM_ACTOR,
        };
      } catch (err) {
        logger.warn(TAG, "resolve connector config failed", {
          connectorId: c.connectorId,
          error: String(err),
        });
        continue;
      }

      // (a) Push faktisk delta-journal til adapteren — dette er den
      //     ekte propageringen av "ny linje + ny totalsum".
      try {
        const result = await impl.pushJournal(deltaReport, ctx);
        if (!result.ok) {
          logger.warn(TAG, "pushJournal returned failure", {
            connectorId: c.connectorId,
            orderId: args.order.id,
            error: result.errorMessage ?? "unknown",
          });
        } else {
          logger.info(TAG, "delta journal pushed", {
            connectorId: c.connectorId,
            orderId: args.order.id,
            externalRef: result.externalRef ?? null,
            voucherCount: result.voucherCount,
          });
        }
      } catch (err) {
        logger.warn(TAG, "pushJournal threw", {
          connectorId: c.connectorId,
          orderId: args.order.id,
          error: String(err),
        });
      }

      // (b) Sørg for at kunden er kjent i det eksterne systemet
      //     (idempotent). Gjør at Tripletex/Fiken kan koble bilaget
      //     mot riktig kunde ved neste sync.
      if (customer && impl.syncCustomer) {
        try {
          const [existingLink] = await db
            .select()
            .from(connectorCustomerLinks)
            .where(
              and(
                eq(connectorCustomerLinks.connectorRowId, c.id),
                eq(connectorCustomerLinks.customerId, customer.id),
              ),
            )
            .limit(1);
          const syncResult = await impl.syncCustomer(
            {
              customer: buildCustomerExport(customer),
              externalId: existingLink?.externalId ?? null,
            },
            ctx,
          );
          if (syncResult.ok && syncResult.externalId) {
            await db
              .insert(connectorCustomerLinks)
              .values({
                connectorRowId: c.id,
                customerId: customer.id,
                externalId: syncResult.externalId,
                lastSyncDirection: "to_remote",
                lastSyncAt: new Date(),
                payload: { action: syncResult.action, trigger: "order_add_line" },
              })
              .onConflictDoUpdate({
                target: [
                  connectorCustomerLinks.connectorRowId,
                  connectorCustomerLinks.customerId,
                ],
                set: {
                  externalId: syncResult.externalId,
                  lastSyncDirection: "to_remote",
                  lastSyncAt: new Date(),
                  payload: { action: syncResult.action, trigger: "order_add_line" },
                  updatedAt: new Date(),
                },
              });
          }
        } catch (err) {
          logger.warn(TAG, "syncCustomer threw", {
            connectorId: c.connectorId,
            customerId: customer.id,
            error: String(err),
          });
        }
      }
    }
  } catch (err) {
    logger.warn(TAG, "accounting connector dispatch failed", {
      orderId: args.order.id,
      error: String(err),
    });
  }
}

// Hvis 3PL allerede har en shipments-rad i status `pending` eller
// `picking` for denne ordren, må pakkelisten regenereres. Vi setter
// `updatedAt` så pull-jobben ser at noe er endret. Allerede sendte
// shipments røres ikke (vi har en hard 409 i ruten for dem).
async function touchPendingShipments(orderId: string): Promise<void> {
  try {
    const candidates = await db
      .select({ id: shipments.id, status: shipments.status })
      .from(shipments)
      .where(eq(shipments.orderId, orderId));
    const editable = candidates
      .filter((s) => s.status === "pending" || s.status === "picking")
      .map((s) => s.id);
    if (editable.length === 0) return;
    await db
      .update(shipments)
      .set({ updatedAt: new Date() })
      .where(inArray(shipments.id, editable));
  } catch (err) {
    logger.warn(TAG, "shipments touch failed", {
      orderId,
      error: String(err),
    });
  }
}

function formatMoney(amountWhole: number, currency: string | null): string {
  const ccy = (currency ?? "NOK").toUpperCase();
  try {
    return new Intl.NumberFormat("nb-NO", {
      style: "currency",
      currency: ccy,
      maximumFractionDigits: 0,
    }).format(amountWhole);
  } catch {
    return `${ccy} ${amountWhole}`;
  }
}

async function sendCustomerEmail(args: {
  order: Order;
  addedItem: OrderItem;
  previousTotal: number;
  newTotal: number;
  lineTotal: number;
}): Promise<void> {
  try {
    const ccy = args.order.displayCurrency ?? args.order.currency ?? "NOK";
    await sendOrderEmail({
      kind: "order_addition",
      orderId: args.order.id,
      // Hver add-line er en ny, bevisst handling fra kunden — vi sletter
      // forrige outbox-rad så de får én bekreftelse pr. tilleggslinje.
      forceResend: true,
      variables: {
        addedProductName: args.addedItem.productName ?? "Vare",
        addedQuantity: String(args.addedItem.quantity ?? 1),
        addedLineTotalFormatted: formatMoney(args.lineTotal, ccy),
        previousTotalFormatted: formatMoney(args.previousTotal, ccy),
        newTotalFormatted: formatMoney(args.newTotal, ccy),
      },
    });
  } catch (err) {
    logger.warn(TAG, "order_addition email failed", {
      orderId: args.order.id,
      error: String(err),
    });
  }
}
