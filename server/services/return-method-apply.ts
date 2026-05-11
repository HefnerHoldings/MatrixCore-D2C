// Task #2006 (RR-4) — Påfør valgt retur-metode på en godkjent sak.
//
// Felles hjelper som brukes både fra `evaluateAndPersist()` (auto-approve)
// og fra `PATCH /api/admin/withdrawals/:id` (manuell approve), slik at
// e-postopplevelsen er identisk uansett hvem/hva som godkjente saken:
//
//  1) Slå opp ordre + kunde + retur-policy
//  2) Kall `pickReturnMethod()` med kontekst
//  3) Persistér `withdrawal_requests.return_method` (idempotent)
//  4) Send metode-spesifikk e-post via EmailDispatcher med `statusUrl`,
//     `deadlineDate`, `carrierName` etc.
//
// Funksjonen er IDEMPOTENT — hvis raden allerede har `returnMethod` satt,
// gjør vi ingenting (unngår dupliserte e-poster ved retry/snooze).

import { eq } from "drizzle-orm";
import { db } from "../db";
import { withdrawalRequests, orders, customers, orderItems } from "@shared/schema";
import { logger } from "../logger";
import { getReturnPolicy } from "./return-policy";
import {
  pickReturnMethod,
  emailKindForMethod,
  DEFAULT_RETURN_METHOD_RULES,
  type ReturnMethod,
  type ReturnMethodPick,
} from "./return-method";
import { sendOrderEmail } from "./email/dispatcher";
import { buildReturnStatusUrl } from "./return-status-token";

const TAG = "ReturnMethodApply";

export interface ApplyReturnMethodResult {
  method: ReturnMethod;
  pick: ReturnMethodPick;
  emailSent: boolean;
  alreadyApplied: boolean;
}

function fmtDeadline(date: Date | null): string {
  if (!date) return "innen rimelig tid";
  return date.toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export async function applyReturnMethodAndNotify(
  withdrawalId: string,
): Promise<ApplyReturnMethodResult | null> {
  const [w] = await db.select().from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, withdrawalId)).limit(1);
  if (!w) {
    logger.warn(TAG, "ukjent withdrawal", { withdrawalId });
    return null;
  }
  // Idempotent: gjør ingenting hvis metoden allerede er valgt + sendt.
  if (w.returnMethod) {
    return {
      method: w.returnMethod as ReturnMethod,
      pick: { method: w.returnMethod as ReturnMethod, ruleId: "already_applied", ruleLabel: "Metode allerede valgt." },
      emailSent: false,
      alreadyApplied: true,
    };
  }

  const [order] = await db.select().from(orders).where(eq(orders.id, w.orderId)).limit(1);
  if (!order) {
    logger.warn(TAG, "ukjent ordre", { withdrawalId, orderId: w.orderId });
    return null;
  }

  const customer = w.customerId
    ? (await db.select().from(customers).where(eq(customers.id, w.customerId)).limit(1))[0]
    : null;

  const policy = await getReturnPolicy();
  const rules = policy.methodRules.length > 0 ? policy.methodRules : DEFAULT_RETURN_METHOD_RULES;

  // Estimer pakke-vekt: vi har ingen per-SKU-vekt i schemaet ennå, så
  // vi multipliserer linje-antall med `SHIPPING_DEFAULT_WEIGHT_GRAMS`
  // (samme env som 3PL-shipment-service bruker). Dette gir vekt-baserte
  // metode-regler noe ekte å jobbe mot inntil vi får per-SKU-vekt.
  const defaultUnitWeight = Number(process.env.SHIPPING_DEFAULT_WEIGHT_GRAMS ?? 250);
  let parcelWeightGrams: number | null = null;
  try {
    const items = await db.select({ qty: orderItems.quantity })
      .from(orderItems)
      .where(eq(orderItems.orderId, w.orderId));
    const totalUnits = items.reduce((sum, it) => sum + Number(it.qty ?? 1), 0);
    parcelWeightGrams = totalUnits > 0 ? totalUnits * defaultUnitWeight : defaultUnitWeight;
  } catch {
    parcelWeightGrams = defaultUnitWeight;
  }

  const pick = pickReturnMethod({
    parcelWeightGrams,
    orderValueOre: Number(order.orderValue ?? 0),
    customerTags: (customer?.tags as string[] | null) ?? [],
    availableMethods: policy.availableMethods,
    rules,
  });

  // Persistér metoden.
  await db.update(withdrawalRequests)
    .set({ returnMethod: pick.method, updatedAt: new Date() })
    .where(eq(withdrawalRequests.id, w.id));

  // Bygg e-post-variabler.
  const statusUrl = buildReturnStatusUrl(w.id);
  const deadlineDays = policy.approvedExpiryDays;
  const deadlineDate = new Date(Date.now() + deadlineDays * 24 * 60 * 60 * 1000);
  const carrierName = process.env.SHIPPING_DEFAULT_CARRIER ?? "PostNord";

  const vars: Record<string, string> = {
    statusUrl,
    deadlineDate: fmtDeadline(deadlineDate),
    carrierName,
  };

  if (pick.method === "dropoff_qr") {
    vars.qrUrl = statusUrl; // Kunden viser status-siden — den får QR-snippet i RR-5.
  }
  if (pick.method === "pickup_at_home") {
    vars.pickupDateLine = `Vi sender deg et bekreftet hentetidspunkt fra ${carrierName} så snart booking er bekreftet.`;
  }
  if (pick.method === "mail_to_address") {
    const fromName = process.env.SHIPPING_FROM_NAME ?? "Returavdeling";
    const fromStreet = process.env.SHIPPING_FROM_STREET ?? "";
    const fromZip = process.env.SHIPPING_FROM_ZIP ?? "";
    const fromCity = process.env.SHIPPING_FROM_CITY ?? "";
    vars.returnAddressBlock = [fromName, "Returavdeling", fromStreet, `${fromZip} ${fromCity}`.trim()]
      .filter((s) => s && s.length > 0)
      .join("<br>");
  }

  // For `printable_label`: vedlegg PDF-fraktlappen. `shippingLabelUrl`
  // er typisk en carrier-HTTPS-URL eller `data:application/pdf;base64,...`-
  // streng (PostNord/Bring stub-modus). Begge må konverteres til en
  // Buffer FØR vi gir den til EmailDispatcher — `pdfPath` er reservert
  // for object-storage-stier, og ville ellers gitt `attachment_load_failed`.
  const attachments: Array<{
    kind: "shipping_label";
    pdf: Buffer;
    filename: string;
  }> = [];
  if (pick.method === "printable_label" && w.shippingLabelUrl) {
    try {
      const { fetchLabelPdfBytes, shippingLabelFilename } = await import("./email/shipping-label-attachment");
      const pdfBytes = await fetchLabelPdfBytes(w.shippingLabelUrl);
      if (pdfBytes) {
        attachments.push({
          kind: "shipping_label",
          pdf: pdfBytes,
          filename: shippingLabelFilename({ trackingNumber: w.trackingNumber, prefix: "returlapp" }),
        });
      }
    } catch (err) {
      logger.warn(TAG, "label-PDF fetch feilet — sender uten vedlegg", { withdrawalId: w.id, error: String(err) });
    }
    vars.labelUrl = w.shippingLabelUrl;
  }

  const kind = emailKindForMethod(pick.method);
  let emailSent = false;
  try {
    await sendOrderEmail({
      kind,
      orderId: w.orderId,
      variables: vars,
      attachments: attachments.length > 0 ? attachments : undefined,
    });
    emailSent = true;
  } catch (err) {
    logger.error(TAG, `metode-epost ${kind} feilet`, { withdrawalId: w.id, error: String(err) });
  }

  logger.info(TAG, `sak ${w.id} → metode ${pick.method} (${pick.ruleId})`, {
    withdrawalId: w.id,
    orderId: w.orderId,
    method: pick.method,
    rule: pick.ruleId,
    emailSent,
  });

  return { method: pick.method, pick, emailSent, alreadyApplied: false };
}
