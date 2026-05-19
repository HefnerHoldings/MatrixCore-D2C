// Task #2297 — Forfalls-pipeline: purring 1-2-3 + inkasso-CSV-eksport.
//
// Henter alle ubetalte fakturaer (orders.payment_status != 'paid' og
// invoice_due_date passert) og setter en `dunning_step` i orders.metadata.
// Tre purringer (med 7 dagers mellomrom) → klar for inkasso. Selve
// e-post-utsendelsen er delegert til høyere lag (route eller scheduler);
// dette modulet returnerer bare action-listen.
//
// SCOPING: Funksjonen krever tenantId og filtrerer ordrer på
// `tenant_id`-kolonnen (jf. multi-tenant-bootstrap som backfiller den).
// Uten dette ville en admin på tenant A få inkasso-data for tenant B.

import { sql } from "drizzle-orm";
import { db } from "../../db";

export interface DunningAction {
  orderId: string;
  customerId: string | null;
  amountOre: number;
  currency: string;
  step: 1 | 2 | 3 | "collections";
  daysOverdue: number;
  invoiceNumber: string | null;
  businessAccountId: string | null;
  // Task #2509 — sporing av faktisk utsendt purring fra
  // `processB2bDunningTick`. Brukes i admin for å vise "Sist sendt"
  // og "Til inkasso"-badge.
  stepsSent: Array<1 | 2 | 3>;
  lastSentAt: string | null;
  collectionsAt: string | null;
}

interface DunningRow {
  id: string;
  customer_id: string | null;
  order_value: number | string | null;
  currency: string | null;
  invoice_number: string | null;
  metadata: {
    business_account_id?: string | null;
    b2b_dunning_steps_sent?: Array<number | string> | null;
    b2b_dunning_last_sent_at?: string | null;
    b2b_dunning_collections_at?: string | null;
  } | null;
  days_overdue: number | string | null;
}

// Task #2497-acceptance: purring etter 7 / 14 / 21 dager,
// inkasso ved 30 dager. Sjekkes fra strengeste mot mildeste så
// terskelen brukes så snart den er nådd.
function decideStep(daysOverdue: number): 1 | 2 | 3 | "collections" | null {
  if (daysOverdue >= 30) return "collections";
  if (daysOverdue >= 21) return 3;
  if (daysOverdue >= 14) return 2;
  if (daysOverdue >= 7) return 1;
  return null;
}

export async function buildDunningActions(tenantId: string): Promise<DunningAction[]> {
  let rows: DunningRow[] = [];
  try {
    const result = await db.execute<DunningRow>(sql`
      SELECT
        id,
        customer_id,
        order_value,
        currency,
        invoice_number,
        metadata,
        EXTRACT(DAY FROM (NOW() - invoice_due_date))::int AS days_overdue
      FROM orders
      WHERE tenant_id = ${tenantId}
        AND COALESCE(payment_status,'pending') NOT IN ('paid','refunded','cancelled')
        AND invoice_due_date IS NOT NULL
        AND invoice_due_date < NOW()
      ORDER BY invoice_due_date ASC
      LIMIT 1000
    `);
    rows = result.rows ?? [];
  } catch {
    // Felter mangler i denne dev-DB-en — returnér tom liste i stedet for å krasje.
    return [];
  }

  const actions: DunningAction[] = [];
  for (const r of rows) {
    const days = Number(r.days_overdue ?? 0);
    const step = decideStep(days);
    if (!step) continue;
    const stepsSentRaw = r.metadata?.b2b_dunning_steps_sent;
    const stepsSent: Array<1 | 2 | 3> = Array.isArray(stepsSentRaw)
      ? stepsSentRaw
          .map((v) => Number(v))
          .filter((n): n is 1 | 2 | 3 => n === 1 || n === 2 || n === 3)
      : [];
    actions.push({
      orderId: r.id,
      customerId: r.customer_id ?? null,
      amountOre: Number(r.order_value ?? 0),
      currency: r.currency ?? "NOK",
      step,
      daysOverdue: days,
      invoiceNumber: r.invoice_number ?? null,
      businessAccountId: r.metadata?.business_account_id ?? null,
      stepsSent,
      lastSentAt: r.metadata?.b2b_dunning_last_sent_at ?? null,
      collectionsAt: r.metadata?.b2b_dunning_collections_at ?? null,
    });
  }
  return actions;
}

export function actionsToCollectionsCsv(actions: DunningAction[]): string {
  const rows = actions.filter((a) => a.step === "collections");
  const header = "order_id;customer_id;business_account_id;invoice_number;amount_ore;days_overdue";
  const body = rows.map((a) => [
    a.orderId,
    a.customerId ?? "",
    a.businessAccountId ?? "",
    a.invoiceNumber ?? "",
    a.amountOre,
    a.daysOverdue,
  ].join(";")).join("\n");
  return header + "\n" + body + (body ? "\n" : "");
}

// =====================================================================
// Task #2874 — Partner-spesifikke inkasso-CSV-formater.
//
// De fire største norske inkasso-byråene aksepterer hver sine kolonne-
// oppsett ved bulk-overlevering. Format-spesifikasjonene er offentlig
// dokumentert pr byrå; her gjenskaper vi minimums-kolonnene som
// fungerer for nye saker. Beløp angis i kroner med komma som desimal-
// skille (NO-locale) — bortsett fra Visma som bruker punktum.
//
// Alle formater bruker semikolon-separator og UTF-8 BOM for å unngå
// æøå-problemer i Excel.
// =====================================================================

export const INKASSO_PARTNER_FORMATS = ["generic", "kredinor", "lindorff", "sergel", "visma"] as const;
export type InkassoPartnerFormat = (typeof INKASSO_PARTNER_FORMATS)[number];

const BOM = "\uFEFF";

function oreToKr(amountOre: number, useDot = false): string {
  const kr = (amountOre / 100).toFixed(2);
  return useDot ? kr : kr.replace(".", ",");
}

function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (s.includes(";") || s.includes("\"") || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function joinCsvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(csvEscape).join(";");
}

interface PartnerCustomerLookup {
  customerId: string | null;
  businessAccountId: string | null;
  orgNumber: string | null;
  customerName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  countryCode: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
}

export interface PartnerCollectionsRow extends DunningAction {
  lookup?: PartnerCustomerLookup;
}

// Kredinor — "Nye saker" CSV. Spec (forenklet):
// kunde-nr;org-nr;navn;adresse;postnr;sted;land;e-post;telefon;
// faktura-nr;faktura-dato;forfall;beløp;valuta;kid;ref.
function buildKredinorCsv(rows: PartnerCollectionsRow[]): string {
  const header = joinCsvRow([
    "KundeNr","Orgnr","Navn","Adresse","Postnr","Poststed","Land",
    "Epost","Telefon","FakturaNr","FakturaDato","Forfallsdato",
    "Belop","Valuta","KID","Ref",
  ]);
  const body = rows.map((r) => {
    const l = r.lookup ?? ({} as PartnerCustomerLookup);
    return joinCsvRow([
      l.customerId ?? r.customerId ?? "",
      l.orgNumber ?? "",
      l.customerName ?? "",
      l.address ?? "",
      l.postalCode ?? "",
      l.city ?? "",
      l.countryCode ?? "NO",
      l.email ?? "",
      l.phone ?? "",
      r.invoiceNumber ?? "",
      l.invoiceDate ?? "",
      l.dueDate ?? "",
      oreToKr(r.amountOre),
      r.currency,
      "",
      r.orderId,
    ]);
  }).join("\n");
  return BOM + header + "\n" + body + (body ? "\n" : "");
}

// Lindorff (Lowell) — bulk-overlevering. Bruker faste posisjons-
// kolonner: ClientCustomerId, OrganizationNumber, Name, Address1,
// PostalCode, City, Country, Email, Phone, InvoiceNumber, InvoiceDate,
// DueDate, OriginalAmount, Currency, OurReference.
function buildLindorffCsv(rows: PartnerCollectionsRow[]): string {
  const header = joinCsvRow([
    "ClientCustomerId","OrganizationNumber","Name","Address1","PostalCode",
    "City","Country","Email","Phone","InvoiceNumber","InvoiceDate",
    "DueDate","OriginalAmount","Currency","OurReference",
  ]);
  const body = rows.map((r) => {
    const l = r.lookup ?? ({} as PartnerCustomerLookup);
    return joinCsvRow([
      l.customerId ?? r.customerId ?? "",
      l.orgNumber ?? "",
      l.customerName ?? "",
      l.address ?? "",
      l.postalCode ?? "",
      l.city ?? "",
      l.countryCode ?? "NO",
      l.email ?? "",
      l.phone ?? "",
      r.invoiceNumber ?? "",
      l.invoiceDate ?? "",
      l.dueDate ?? "",
      oreToKr(r.amountOre),
      r.currency,
      r.orderId,
    ]);
  }).join("\n");
  return BOM + header + "\n" + body + (body ? "\n" : "");
}

// Sergel — "Nye krav"-format. Skiller seg fra Lindorff på kolonne-
// navn (norsk) og inkluderer et eget Kravtype-felt.
function buildSergelCsv(rows: PartnerCollectionsRow[]): string {
  const header = joinCsvRow([
    "Kravtype","KundeID","Orgnr","Navn","Gateadresse","Postnr","Sted",
    "Land","Epost","Mobil","Fakturanr","Fakturadato","Forfall",
    "Hovedstol","Valuta","Klientreferanse",
  ]);
  const body = rows.map((r) => {
    const l = r.lookup ?? ({} as PartnerCustomerLookup);
    return joinCsvRow([
      "Faktura",
      l.customerId ?? r.customerId ?? "",
      l.orgNumber ?? "",
      l.customerName ?? "",
      l.address ?? "",
      l.postalCode ?? "",
      l.city ?? "",
      l.countryCode ?? "NO",
      l.email ?? "",
      l.phone ?? "",
      r.invoiceNumber ?? "",
      l.invoiceDate ?? "",
      l.dueDate ?? "",
      oreToKr(r.amountOre),
      r.currency,
      r.orderId,
    ]);
  }).join("\n");
  return BOM + header + "\n" + body + (body ? "\n" : "");
}

// Visma Financial Solutions — bruker engelske kolonnenavn og
// punktum-desimal (matcher Visma Autopay-CSV-importen).
function buildVismaCsv(rows: PartnerCollectionsRow[]): string {
  const header = joinCsvRow([
    "DebtorNumber","DebtorOrgNo","DebtorName","DebtorStreet","DebtorZip",
    "DebtorCity","DebtorCountry","DebtorEmail","DebtorPhone",
    "InvoiceNo","InvoiceDate","DueDate","Amount","Currency","ClientRef",
  ]);
  const body = rows.map((r) => {
    const l = r.lookup ?? ({} as PartnerCustomerLookup);
    return joinCsvRow([
      l.customerId ?? r.customerId ?? "",
      l.orgNumber ?? "",
      l.customerName ?? "",
      l.address ?? "",
      l.postalCode ?? "",
      l.city ?? "",
      l.countryCode ?? "NO",
      l.email ?? "",
      l.phone ?? "",
      r.invoiceNumber ?? "",
      l.invoiceDate ?? "",
      l.dueDate ?? "",
      oreToKr(r.amountOre, true),
      r.currency,
      r.orderId,
    ]);
  }).join("\n");
  return BOM + header + "\n" + body + (body ? "\n" : "");
}

export function actionsToPartnerCsv(
  actions: PartnerCollectionsRow[],
  format: InkassoPartnerFormat,
): string {
  const rows = actions.filter((a) => a.step === "collections");
  switch (format) {
    case "kredinor": return buildKredinorCsv(rows);
    case "lindorff": return buildLindorffCsv(rows);
    case "sergel":   return buildSergelCsv(rows);
    case "visma":    return buildVismaCsv(rows);
    case "generic":
    default:         return actionsToCollectionsCsv(rows);
  }
}
