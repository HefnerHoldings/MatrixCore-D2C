// Task #2497 — Automatisk forfalls-pipeline (purring 1/2/3 + inkasso).
//
// `buildDunningActions` (server/services/b2b/dunning.ts) returnerer hvilke
// purringer som er forfalt. Denne jobben sender faktisk e-post + SMS for
// trinn 1/2/3 og loggfører hvilke trinn som er sendt på `orders.metadata.
// b2b_dunning_steps_sent` så vi ikke spammer kunden ved neste tikk.
//
// Trinn `collections` håndteres ved at admin laster ned CSV via
// `/api/admin/b2b/dunning/collections.csv` (eksisterende rute) — vi
// markerer kun ordren med `b2b_dunning_collections_at` slik at admin-UI
// kan vise når den ble flagget.
//
// SCOPING: jobben itererer alle aktive tenants og kjører dunning per
// tenant så vi får riktig avsender-profil og ikke krysser tenant-data.

import { sql, eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { tenants } from "@shared/schema";
import { buildDunningActions, type DunningAction } from "../services/b2b/dunning";
import { recordRunError, recordRunSuccess } from "./run-status";

const TAG = "B2bDunningTick";
const RUN_NAME = "b2b_dunning_tick";

interface OrderContactRow {
  id: string;
  email: string | null;
  phone: string | null;
  first_name: string | null;
  metadata: Record<string, unknown> | null;
  invoice_number: string | null;
}

export interface B2bDunningTickResult {
  status: "completed" | "failed";
  tenantsProcessed: number;
  emailsSent: number;
  smsSent: number;
  collectionsFlagged: number;
  skipped: number;
  errors: number;
  reason?: string;
}

function dunningCopy(step: 1 | 2 | 3, invoiceNumber: string | null, amountOre: number, currency: string): { subject: string; body: string; sms: string } {
  const beløp = `${(amountOre / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  const fakturaRef = invoiceNumber ? `faktura ${invoiceNumber}` : "fakturaen";
  if (step === 1) {
    return {
      subject: `Påminnelse: ${fakturaRef} er forfalt`,
      body: `Hei,\n\nVi har ikke registrert betaling på ${fakturaRef} pålydende ${beløp}.\n\nVennligst betal snarest. Hvis du allerede har betalt, kan du se bort fra denne påminnelsen.\n\nVennlig hilsen\nRegnskap`,
      sms: `Påminnelse: ${fakturaRef} (${beløp}) er forfalt. Vennligst betal snarest.`,
    };
  }
  if (step === 2) {
    return {
      subject: `Purring 2: ${fakturaRef} er fortsatt ubetalt`,
      body: `Hei,\n\nVi har ennå ikke mottatt betaling på ${fakturaRef} pålydende ${beløp}.\n\nDette er andre purring. Hvis vi ikke mottar betaling innen 7 dager, vil saken eskaleres.\n\nVennlig hilsen\nRegnskap`,
      sms: `Purring 2: ${fakturaRef} (${beløp}) er ubetalt. Eskaleres ved manglende betaling.`,
    };
  }
  return {
    subject: `Siste varsel: ${fakturaRef} sendes til inkasso`,
    body: `Hei,\n\nDette er siste varsel før ${fakturaRef} pålydende ${beløp} oversendes til inkasso.\n\nFor å unngå inkasso-kostnader må betaling være på vår konto innen 7 dager.\n\nVennlig hilsen\nRegnskap`,
    sms: `SISTE VARSEL: ${fakturaRef} (${beløp}) sendes til inkasso ved manglende betaling innen 7 dager.`,
  };
}

async function loadOrderContact(orderId: string): Promise<OrderContactRow | null> {
  try {
    const r = await db.execute<OrderContactRow>(sql`
      SELECT id, email, phone, first_name, metadata, invoice_number
        FROM orders
       WHERE id = ${orderId}
       LIMIT 1
    `);
    return r.rows?.[0] ?? null;
  } catch {
    return null;
  }
}

async function persistDunningStep(orderId: string, step: 1 | 2 | 3 | "collections"): Promise<void> {
  const now = new Date().toISOString();
  if (step === "collections") {
    await db.execute(sql`
      UPDATE orders
         SET metadata = COALESCE(metadata, '{}'::jsonb)
                      || jsonb_build_object('b2b_dunning_collections_at', ${now}::text)
       WHERE id = ${orderId}
    `);
    return;
  }
  // Append step til metadata.b2b_dunning_steps_sent (unik liste).
  await db.execute(sql`
    UPDATE orders
       SET metadata = COALESCE(metadata, '{}'::jsonb)
                    || jsonb_build_object(
                          'b2b_dunning_steps_sent',
                          (SELECT to_jsonb(ARRAY(SELECT DISTINCT unnest(
                              ARRAY[${step}::int]
                              || COALESCE(
                                   ARRAY(SELECT (jsonb_array_elements_text(
                                     COALESCE(metadata->'b2b_dunning_steps_sent','[]'::jsonb)
                                   ))::int),
                                   ARRAY[]::int[]
                                 )
                            ) ORDER BY 1))),
                          'b2b_dunning_last_sent_at', ${now}::text
                       )
     WHERE id = ${orderId}
  `);
}

function alreadySent(metadata: Record<string, unknown> | null, step: 1 | 2 | 3): boolean {
  const arr = metadata?.b2b_dunning_steps_sent;
  if (!Array.isArray(arr)) return false;
  return arr.some((v) => Number(v) === step);
}

async function runForTenant(tenantId: string): Promise<{ emails: number; sms: number; collections: number; skipped: number; errors: number }> {
  const counters = { emails: 0, sms: 0, collections: 0, skipped: 0, errors: 0 };
  const actions = await buildDunningActions(tenantId);
  if (actions.length === 0) return counters;

  // Lazy-import sendere så test-DB-kjøringer slipper Twilio/Resend-init.
  const [{ sendDirectSms }, { Resend }] = await Promise.all([
    import("../services/sms/dispatcher"),
    import("resend"),
  ]);

  let resend: InstanceType<typeof Resend> | null = null;
  let fromAddress = "MatrixCORE <noreply@matrixcore.local>";
  try {
    const { requireConnectorSettings } = await import("../lib/replit-connector");
    const settings = await requireConnectorSettings("resend");
    if (settings.api_key) {
      resend = new Resend(settings.api_key);
      if (settings.from_email) fromAddress = settings.from_email;
    }
  } catch {
    if (process.env.RESEND_API_KEY) {
      resend = new Resend(process.env.RESEND_API_KEY);
      fromAddress = process.env.RESEND_FROM_EMAIL ?? fromAddress;
    }
  }

  for (const action of actions) {
    if (action.step === "collections") {
      try {
        await persistDunningStep(action.orderId, "collections");
        counters.collections += 1;
      } catch (err) {
        logger.warn(TAG, "Klarte ikke flagge collections", { orderId: action.orderId, err: String(err) });
        counters.errors += 1;
      }
      continue;
    }

    const order = await loadOrderContact(action.orderId);
    if (!order) {
      counters.skipped += 1;
      continue;
    }
    if (alreadySent(order.metadata, action.step)) {
      counters.skipped += 1;
      continue;
    }

    const copy = dunningCopy(action.step, action.invoiceNumber ?? order.invoice_number, action.amountOre, action.currency);
    let dispatched = false;

    if (resend && order.email) {
      try {
        const result = await resend.emails.send({
          from: fromAddress,
          to: order.email,
          subject: copy.subject,
          text: copy.body,
        });
        if (!result.error) {
          counters.emails += 1;
          dispatched = true;
        } else {
          logger.warn(TAG, "Resend feilet", { orderId: action.orderId, error: String(result.error) });
        }
      } catch (err) {
        logger.warn(TAG, "Resend kastet", { orderId: action.orderId, err: String(err) });
      }
    }

    if (order.phone) {
      try {
        const r = await sendDirectSms({ to: order.phone, body: copy.sms, kind: `b2b_dunning_${action.step}` });
        if (r.status === "sent") {
          counters.sms += 1;
          dispatched = true;
        }
      } catch (err) {
        logger.warn(TAG, "SMS feilet", { orderId: action.orderId, err: String(err) });
      }
    }

    if (dispatched) {
      try {
        await persistDunningStep(action.orderId, action.step);
      } catch (err) {
        logger.warn(TAG, "Klarte ikke persistere steg", { orderId: action.orderId, err: String(err) });
        counters.errors += 1;
      }
    } else {
      counters.skipped += 1;
    }
  }

  return counters;
}

export async function processB2bDunningTick(): Promise<B2bDunningTickResult> {
  const totals: B2bDunningTickResult = {
    status: "completed",
    tenantsProcessed: 0,
    emailsSent: 0,
    smsSent: 0,
    collectionsFlagged: 0,
    skipped: 0,
    errors: 0,
  };

  try {
    const allTenants = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.status, "active"));
    for (const t of allTenants) {
      try {
        const c = await runForTenant(t.id);
        totals.tenantsProcessed += 1;
        totals.emailsSent += c.emails;
        totals.smsSent += c.sms;
        totals.collectionsFlagged += c.collections;
        totals.skipped += c.skipped;
        totals.errors += c.errors;
      } catch (err) {
        logger.warn(TAG, "Tenant feilet", { tenantId: t.id, err: String(err) });
        totals.errors += 1;
      }
    }
    const summary = `tenants=${totals.tenantsProcessed} emails=${totals.emailsSent} sms=${totals.smsSent} collections=${totals.collectionsFlagged} skipped=${totals.skipped} errors=${totals.errors}`;
    recordRunSuccess(RUN_NAME, summary);
    logger.info(TAG, summary);
    return totals;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordRunError(RUN_NAME, msg);
    logger.error(TAG, "Tick feilet", { error: msg });
    return { ...totals, status: "failed", reason: msg };
  }
}

export const __testing = { dunningCopy, alreadySent };
export type { DunningAction };
