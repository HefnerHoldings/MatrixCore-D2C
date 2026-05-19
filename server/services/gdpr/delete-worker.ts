// Task #2488 — DSR Slettings-worker.
//
// Maskerer PII for én kunde på tvers av relevante tabeller. Idempotent
// og fail-strict.
//
// Maskerings-kontrakt (per spec):
//   email →  sha256(lowercase(email))[0..16] + "@deleted.local"
//             (deterministisk, så re-runs treffer samme alias og
//              re-scrub av comm/support-tabeller er trygt)
//   phone →  NULL
//   name  →  "Slettet kunde" (firstName), "" (lastName)
//   adr.  →  NULL
//
// Idempotens-strategi:
//   1) Snapshot original e-post/tlf før noen UPDATE kjører — comm- og
//      support-scrub matcher på BÅDE original- og alias-verdiene, slik
//      at en delvis tidligere kjøring som rakk å bytte customers.email
//      men IKKE communication_logs vil fortsatt fange resten ved retry.
//   2) Alle WHERE-clauses ekskluderer rader som allerede er scrubbet.
//   3) Enhver uventet DB-feil kastes videre — admin-rutens 500-handler
//      lar status forbli `in_progress`. Kun "relation does not exist"
//      (legacy/staging uten den tabellen) tolkes som no-op.
//
// Hva BEHOLDES (anonymisert):
//   orders + order_items, invoices — regnskapslov NS 4102 krever 5 års
//                                    oppbevaring. customer_id beholdes
//                                    som referanse, men er nå koblet til
//                                    en "Slettet kunde"-shell-record.

import { db } from "../../db";
import { eq, sql } from "drizzle-orm";
import { createHash } from "crypto";
import { customers, referralTrackingEvents, behavioralProfiles } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "DsrDeleteWorker";

export interface ScrubResult {
  customerId: string;
  alreadyAnonymized: boolean;
  tablesScrubbed: string[];
  rowsAffected: Record<string, number>;
}

const DELETED_NAME = "Slettet kunde";

// Deterministisk pseudonym-e-post: samme input ⇒ samme output, så
// en retry treffer samme alias selv om customers-raden allerede er
// oppdatert. Returnerer null hvis input er null.
function pseudonymEmail(originalEmail: string | null, customerId: string): string {
  // Bruk customerId som salt-input slik at to kunder med samme e-post
  // ikke kollapser til samme alias.
  const seed = (originalEmail ?? "").toLowerCase() + ":" + customerId;
  return createHash("sha256").update(seed).digest("hex").slice(0, 16) + "@deleted.local";
}

function isAnonymized(email: string | null): boolean {
  return Boolean(email && email.endsWith("@deleted.local"));
}

async function execTableScrub(sqlExpr: ReturnType<typeof sql>, label: string): Promise<number> {
  try {
    const result = await db.execute(sqlExpr) as unknown as { rowCount?: number };
    return result.rowCount ?? 0;
  } catch (err) {
    const msg = String(err);
    if (/relation .* does not exist/i.test(msg)) {
      logger.warn(TAG, `${label}: tabell finnes ikke — hoppes over`, { error: msg });
      return 0;
    }
    logger.error(TAG, `${label} feilet — kaster videre`, { error: msg });
    throw err;
  }
}

export async function scrubCustomer(customerId: string): Promise<ScrubResult> {
  const [cust] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!cust) {
    return { customerId, alreadyAnonymized: false, tablesScrubbed: [], rowsAffected: {} };
  }

  const tablesScrubbed: string[] = [];
  const rowsAffected: Record<string, number> = {};
  const wasAnonymized = isAnonymized(cust.email);

  // Snapshot original-identifiers før noen UPDATE — kritisk for
  // idempotens. Hvis kunden allerede er pseudo-anonymisert har vi
  // ikke originalen lenger; da matcher vi bare alias.
  const originalEmail = wasAnonymized ? null : cust.email;
  const originalPhone = wasAnonymized ? null : cust.phone;
  const aliasEmail = pseudonymEmail(originalEmail, customerId);

  // 1) communication_logs FØR customers — så retry etter en partiell
  //    kjøring fortsatt finner originalen.
  // Task #2888 — `communication_logs` har `html_content`/`text_content`,
  // ikke `body` (det var en tidligere antakelse som aldri stemte mot
  // schema). Vi tømmer begge innholds-kolonnene + emne.
  rowsAffected.communication_logs = await execTableScrub(sql`
    UPDATE communication_logs
       SET recipient_address = ${aliasEmail},
           subject = '[slettet]',
           html_content = '[slettet]',
           text_content = '[slettet]'
     WHERE recipient_address IN (
       ${originalEmail ?? "__never__"},
       ${originalPhone ?? "__never__"},
       ${aliasEmail}
     )
       AND (
         html_content IS DISTINCT FROM '[slettet]'
         OR text_content IS DISTINCT FROM '[slettet]'
         OR subject IS DISTINCT FROM '[slettet]'
         OR recipient_address <> ${aliasEmail}
       )
  `, "communication_logs");
  if (rowsAffected.communication_logs > 0) tablesScrubbed.push("communication_logs");

  // 2) support_messages — også før customers. Task #2888: tabellen har
  //    ingen `author_email`-kolonne, vi går via `support_threads.customer_id`
  //    for å treffe alle meldinger i kundens saker (begge retninger).
  rowsAffected.support_messages = await execTableScrub(sql`
    UPDATE support_messages
       SET body = '[slettet]'
     WHERE thread_id IN (
       SELECT id FROM support_threads WHERE customer_id = ${customerId}
     )
       AND body <> '[slettet]'
  `, "support_messages");
  if (rowsAffected.support_messages > 0) tablesScrubbed.push("support_messages");

  // 3) fraud_profiles — null PII, behold scoring for cross-front-vern.
  // Task #2888: tabellen har ingen `customer_id`-kolonne; den matches på
  // e-post/telefon. Vi treffer derfor på originalen (eller alias hvis vi
  // er midt i en retry).
  rowsAffected.fraud_profiles = await execTableScrub(sql`
    UPDATE fraud_profiles
       SET email = NULL, phone = NULL, ip_address = NULL
     WHERE (
            email IN (${originalEmail ?? "__never__"}, ${aliasEmail})
         OR phone = ${originalPhone ?? "__never__"}
       )
       AND (email IS NOT NULL OR phone IS NOT NULL OR ip_address IS NOT NULL)
  `, "fraud_profiles");
  if (rowsAffected.fraud_profiles > 0) tablesScrubbed.push("fraud_profiles");

  // 4) Ordre-leverings-PII — beløp/datoer beholdes for regnskap.
  //    NB: orders har INGEN updated_at-kolonne (kritisk konvensjon).
  rowsAffected.orders = await execTableScrub(sql`
    UPDATE orders
       SET first_name = ${DELETED_NAME},
           last_name = '',
           email = ${aliasEmail},
           phone = NULL,
           address = NULL,
           zip_code = NULL,
           city = NULL
     WHERE customer_id = ${customerId}
       AND (first_name IS DISTINCT FROM ${DELETED_NAME}
            OR address IS NOT NULL OR zip_code IS NOT NULL
            OR city IS NOT NULL OR phone IS NOT NULL
            OR email IS DISTINCT FROM ${aliasEmail})
  `, "orders");
  if (rowsAffected.orders > 0) tablesScrubbed.push("orders");

  // 5) Tracking-data — samme tabeller som eksport-workeren leser fra.
  const refResult = await db
    .update(referralTrackingEvents)
    .set({ customerId: null, url: null })
    .where(eq(referralTrackingEvents.customerId, customerId))
    .returning({ id: referralTrackingEvents.id });
  rowsAffected.referral_tracking_events = refResult.length;
  if (refResult.length > 0) tablesScrubbed.push("referral_tracking_events");

  const behResult = await db
    .update(behavioralProfiles)
    .set({ customerId: null })
    .where(eq(behavioralProfiles.customerId, customerId))
    .returning({ id: behavioralProfiles.id });
  rowsAffected.behavioral_profiles = behResult.length;
  if (behResult.length > 0) tablesScrubbed.push("behavioral_profiles");

  // 6) customers SIST — etter at alle nedstrøms-tabeller har truffet
  //    originalen. Hvis kunden allerede var pseudo-anonymisert blir
  //    dette en ekte no-op.
  if (!wasAnonymized) {
    // Task #2888 — `customers` har ingen address/zip/city-kolonner
    // (postadresse bor på `customer_addresses` + `orders`). Vi nuller
    // bare det som faktisk finnes på selve kunde-raden.
    await db.update(customers).set({
      firstName: DELETED_NAME,
      lastName: "",
      email: aliasEmail,
      phone: null,
      updatedAt: new Date(),
    }).where(eq(customers.id, customerId));
    tablesScrubbed.push("customers");
    rowsAffected.customers = 1;
  } else {
    rowsAffected.customers = 0;
  }

  // alreadyAnonymized er true bare hvis kunden var anonymisert FRA FØR
  // og ingen av de andre stegene fant noe å gjøre.
  const alreadyAnonymized = wasAnonymized && tablesScrubbed.length === 0;
  return { customerId, alreadyAnonymized, tablesScrubbed, rowsAffected };
}

// Snapshot av kundens PII før sletting — for audit-logging. Returneres
// som hash-only der mulig (vi vil IKKE lagre den ekte PII-en i audit).
export async function buildPiiSnapshotHash(customerId: string): Promise<{ emailHash: string | null; phoneHash: string | null }> {
  const [c] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!c) return { emailHash: null, phoneHash: null };
  const h = (s: string | null) => s ? createHash("sha256").update(s.toLowerCase()).digest("hex").slice(0, 16) : null;
  return { emailHash: h(c.email), phoneHash: h(c.phone) };
}
