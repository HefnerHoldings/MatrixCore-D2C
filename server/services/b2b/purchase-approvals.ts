// Task #2297 — Kjøps-godkjennings-kø.
// Task #2508 — `decideApproval` ved approve=true oppretter ordre automatisk
// fra `cart_snapshot` (samme path som vanlig B2B-checkout/quote-conversion),
// setter `purchase_approvals.order_id` og sender bekreftelses-e-post til
// innkjøperen. Avvist-flyt er uendret.
import { and, eq, desc, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  purchaseApprovals,
  businessUsers,
  businessAccounts,
  customers,
  orders,
  type PurchaseApproval,
  type InsertPurchaseApproval,
} from "@shared/schema";
import { logger } from "../../logger";

export async function listPendingApprovals(tenantId: string): Promise<PurchaseApproval[]> {
  // Filtrer via JOIN på business_accounts for å scope til tenant.
  const rows = await db.select({ a: purchaseApprovals })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(and(eq(businessAccounts.tenantId, tenantId), eq(purchaseApprovals.status, "pending")))
    .orderBy(desc(purchaseApprovals.requestedAt));
  return rows.map((r) => r.a);
}

// Task #2551 — listet i admin-godkjennings-fanen viser nå både ventende
// rader OG nylig avgjorte (siste 50) slik at godkjenneren ser ordrelenken
// for det auto-opprettede salget eller varsel hvis konvertering feilet.
export async function listApprovalsForAdmin(tenantId: string): Promise<PurchaseApproval[]> {
  const rows = await db.select({ a: purchaseApprovals })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(eq(businessAccounts.tenantId, tenantId))
    .orderBy(desc(purchaseApprovals.requestedAt))
    .limit(100);
  return rows.map((r) => r.a);
}

// Task #2551 — manuell retry når auto-konvertering feilet ved beslutning
// (status='approved' men order_id er null). Idempotent: returnerer null
// hvis godkjenningen allerede har order_id eller ikke er approved.
export async function createOrderForApprovedApproval(input: {
  approvalId: string;
  tenantId: string;
}): Promise<PurchaseApproval | null> {
  if (!(await approvalBelongsToTenant(input.approvalId, input.tenantId))) return null;
  const [row] = await db.select().from(purchaseApprovals)
    .where(eq(purchaseApprovals.id, input.approvalId))
    .limit(1);
  if (!row || row.status !== "approved" || row.orderId) return null;
  const orderId = await convertCartSnapshotToOrder({ approval: row, tenantId: input.tenantId });
  // Atomisk guard mot race: bare sett order_id hvis kolonnen fortsatt er
  // null. Hvis en annen retry vant, ruller vi tilbake den nettopp
  // opprettede ordren slik at vi ikke får duplikater.
  const [updated] = await db.update(purchaseApprovals)
    .set({ orderId })
    .where(and(
      eq(purchaseApprovals.id, row.id),
      eq(purchaseApprovals.status, "approved"),
      sql`${purchaseApprovals.orderId} IS NULL`,
    ))
    .returning();
  if (!updated) {
    await db.delete(orders).where(eq(orders.id, orderId)).catch((err) =>
      logger.warn("PurchaseApprovalAutoOrder", "rollback av duplikat-ordre feilet",
        { approvalId: row.id, orderId, err: String(err) }));
    const [current] = await db.select().from(purchaseApprovals)
      .where(eq(purchaseApprovals.id, row.id)).limit(1);
    return current ?? null;
  }
  void notifyRequesterOrderCreated({ approval: updated, orderId })
    .catch((err) => logger.warn("PurchaseApprovalEmail", "feilet", { err: String(err) }));
  return updated;
}

export async function listApprovalsForAccount(businessAccountId: string, tenantId: string): Promise<PurchaseApproval[]> {
  const rows = await db.select({ a: purchaseApprovals })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(and(eq(purchaseApprovals.businessAccountId, businessAccountId), eq(businessAccounts.tenantId, tenantId)))
    .orderBy(desc(purchaseApprovals.requestedAt));
  return rows.map((r) => r.a);
}

export async function createApprovalRequest(input: InsertPurchaseApproval): Promise<PurchaseApproval> {
  const [row] = await db.insert(purchaseApprovals).values(input).returning();
  return row;
}

async function approvalBelongsToTenant(approvalId: string, tenantId: string): Promise<boolean> {
  const rows = await db.select({ id: purchaseApprovals.id })
    .from(purchaseApprovals)
    .innerJoin(businessAccounts, eq(businessAccounts.id, purchaseApprovals.businessAccountId))
    .where(and(eq(purchaseApprovals.id, approvalId), eq(businessAccounts.tenantId, tenantId)))
    .limit(1);
  return rows.length > 0;
}

export async function decideApproval(input: {
  approvalId: string;
  tenantId: string;
  decidedByCustomerId: string;
  approve: boolean;
  comment?: string;
}): Promise<PurchaseApproval | null> {
  if (!(await approvalBelongsToTenant(input.approvalId, input.tenantId))) return null;

  // Task #2552 — Hindre dobbel-ordre ved samtidige godkjennings-kall.
  // Tidligere lå status-update + order-insert utenfor en felles lås, så to
  // requests kunne begge passere `status='pending'`-filteret før den andre
  // committed og potensielt opprette to ordrer mot samme godkjenning.
  // Vi pakker hele decision-flyten i en transaksjon med
  // `SELECT ... FOR UPDATE` på godkjennings-raden så samtidige kall
  // serialiseres pr. approval. Først-til-låsen avgjør; den andre ser
  // status != 'pending' og returnerer null.
  const result = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(purchaseApprovals)
      .where(eq(purchaseApprovals.id, input.approvalId))
      .for("update");
    if (!locked) return null;
    if (locked.status !== "pending") return null;

    const [updated] = await tx
      .update(purchaseApprovals)
      .set({
        status: input.approve ? "approved" : "rejected",
        decidedByCustomerId: input.decidedByCustomerId,
        decidedAt: new Date(),
        comment: input.comment ?? null,
      })
      .where(eq(purchaseApprovals.id, input.approvalId))
      .returning();
    if (!updated) return null;

    // Task #2508 — auto-opprett ordre når godkjent. Skjer innenfor samme
    // tx/lås så ingen kan racet inn en parallell ordre på samme approval.
    if (input.approve && !updated.orderId) {
      try {
        const orderId = await convertCartSnapshotToOrder(
          { approval: updated, tenantId: input.tenantId },
          tx,
        );
        const [withOrder] = await tx
          .update(purchaseApprovals)
          .set({ orderId })
          .where(eq(purchaseApprovals.id, updated.id))
          .returning();
        return { row: withOrder ?? updated, orderId };
      } catch (err) {
        // Ordre-opprettelse feilet — rull tilbake hele tx-en så
        // godkjenningen forblir 'pending' og admin kan prøve igjen
        // (alternativt: la den stå som approved uten orderId, men da
        // kan en retry lage to ordrer — det er nettopp racen vi
        // beskytter mot). Logg så driftere kan plukke opp.
        logger.error("PurchaseApprovalAutoOrder", "konvertering feilet", {
          approvalId: updated.id, err: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    }

    return { row: updated, orderId: null as string | null };
  });

  if (!result) return null;

  // Bekreftelses-e-post utenfor tx — ikke-fatalt om e-post feiler.
  if (result.orderId) {
    void notifyRequesterOrderCreated({
      approval: result.row,
      orderId: result.orderId,
    }).catch((err) => logger.warn("PurchaseApprovalEmail", "feilet", { err: String(err) }));
  }

  return result.row;
}

/**
 * Avgjør om en gitt innkjøper trenger godkjenning for et beløp.
 * Returnerer false hvis: (a) bedriften har approvalThresholdOre = 0,
 * (b) brukerens canApproveAboveOre dekker beløpet, eller
 * (c) brukeren har rolle 'admin' (kan alltid bestille direkte).
 */
export async function requiresApproval(input: {
  businessAccountId: string;
  customerId: string;
  amountOre: number;
}): Promise<boolean> {
  const [account] = await db.select().from(businessAccounts).where(eq(businessAccounts.id, input.businessAccountId)).limit(1);
  if (!account) return false;
  if (account.approvalThresholdOre <= 0) return false;
  if (input.amountOre < account.approvalThresholdOre) return false;
  const [member] = await db.select().from(businessUsers)
    .where(and(eq(businessUsers.businessAccountId, input.businessAccountId), eq(businessUsers.customerId, input.customerId)))
    .limit(1);
  if (!member || !member.isActive) return true;
  if (member.role === "admin") return false;
  if (member.canApproveAboveOre > 0 && input.amountOre <= member.canApproveAboveOre) return false;
  return true;
}

// =====================================================================
// Auto-order fra cart_snapshot — Task #2508
// =====================================================================

interface CartSnapshotLine {
  productId?: string | null;
  variantId?: string | null;
  description?: string;
  sku?: string | null;
  quantity?: number;
  unitPriceOre?: number;
  vatRate?: number;
}

/**
 * Oppretter en B2B-ordre basert på cart_snapshot lagret på godkjenningen.
 * Følger samme mønster som `quote-conversion.ts`: kind='b2b',
 * paymentMethod='invoice', status='pending'. `orders` har INGEN
 * updated_at-kolonne, så den settes ikke.
 */
export async function convertCartSnapshotToOrder(
  input: {
    approval: PurchaseApproval;
    tenantId: string;
  },
  executor: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0] = db,
): Promise<string> {
  const { approval, tenantId } = input;
  const exec = executor as typeof db;

  const [account] = await exec.select().from(businessAccounts)
    .where(and(eq(businessAccounts.id, approval.businessAccountId), eq(businessAccounts.tenantId, tenantId)))
    .limit(1);
  if (!account) throw new Error("Bedriftskonto ikke funnet for godkjenning");

  const [requester] = await exec.select().from(customers)
    .where(and(eq(customers.id, approval.requestedByCustomerId), eq(customers.tenantId, tenantId)))
    .limit(1);

  const firstName = requester?.firstName ?? "B2B";
  const lastName = requester?.lastName ?? requester?.companyName ?? account.name;
  const email = requester?.email ?? account.billingEmail ?? "";
  const phone = requester?.phone ?? "";
  if (!email) {
    throw new Error("Mangler e-post på innkjøper/bedriftskonto for ordre-opprettelse");
  }

  const billing = (account.billingAddress ?? {}) as Record<string, unknown>;
  const address = (billing.address ?? null) as string | null;
  const zipCode = (billing.zipCode ?? billing.zip ?? null) as string | null;
  const city = (billing.city ?? null) as string | null;
  const country = (billing.country ?? "NO") as string;

  const snapshot = (approval.cartSnapshot ?? {}) as { lines?: CartSnapshotLine[] };
  const lines = Array.isArray(snapshot.lines) ? snapshot.lines : [];

  const internalNoteParts: string[] = [`Auto-opprettet fra godkjenning ${approval.id}`];
  if (approval.purchaseOrderRef) internalNoteParts.push(`PO: ${approval.purchaseOrderRef}`);
  if (lines.length > 0) {
    const summary = lines
      .map((l) => `${l.quantity ?? 1}× ${l.description ?? l.sku ?? l.productId ?? "Ukjent vare"}`)
      .join("\n");
    internalNoteParts.push(summary);
  }

  const [created] = await exec.insert(orders).values({
    tenantId,
    firstName,
    lastName,
    email,
    phone: phone || "",
    address,
    zipCode,
    city,
    countryCode: country,
    orderValue: approval.amountOre,
    currency: approval.currency,
    status: "pending",
    paymentStatus: "pending",
    paymentMethod: "invoice",
    kind: "b2b",
    engine: "internal",
    customerId: approval.requestedByCustomerId,
    orgNumber: account.orgNumber ?? null,
    sourcePlatform: "b2b_approval",
    sourceId: approval.id,
    internalNote: internalNoteParts.join("\n"),
  }).returning({ id: orders.id });

  return created.id;
}

// =====================================================================
// Bekreftelses-e-post til innkjøper
// =====================================================================

async function notifyRequesterOrderCreated(input: {
  approval: PurchaseApproval;
  orderId: string;
}): Promise<void> {
  const { approval, orderId } = input;

  const [requester] = await db.select().from(customers)
    .where(eq(customers.id, approval.requestedByCustomerId))
    .limit(1);
  if (!requester?.email) return;

  const [account] = await db.select().from(businessAccounts)
    .where(eq(businessAccounts.id, approval.businessAccountId))
    .limit(1);

  // Resend-klient: prøv connector først, fall tilbake til env-var.
  let resend: { emails: { send: (args: Record<string, unknown>) => Promise<{ error?: unknown; data?: { id?: string } }> } } | null = null;
  let fromAddress = "MatrixCORE <noreply@matrixcore.local>";
  try {
    const { requireConnectorSettings } = await import("../../lib/replit-connector");
    const settings = await requireConnectorSettings("resend");
    if (settings.api_key) {
      const { Resend } = await import("resend");
      resend = new Resend(settings.api_key) as unknown as typeof resend;
      if (settings.from_email) fromAddress = settings.from_email;
    }
  } catch {
    if (process.env.RESEND_API_KEY) {
      const { Resend } = await import("resend");
      resend = new Resend(process.env.RESEND_API_KEY) as unknown as typeof resend;
      fromAddress = process.env.RESEND_FROM_EMAIL ?? fromAddress;
    }
  }
  if (!resend) return;

  const beløp = `${(approval.amountOre / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${approval.currency}`;
  const accountName = account?.name ?? "din bedriftskonto";
  const subject = `Godkjent og bestilt: ordre ${orderId} (${beløp})`;
  const greeting = requester.firstName ? `Hei ${requester.firstName},` : "Hei,";
  const text = `${greeting}\n\nKjøpet ditt på ${beløp} for ${accountName} er godkjent og ordren er opprettet.\n\nOrdrenummer: ${orderId}\n\nDu får en ny bekreftelse når ordren er behandlet.\n\nMatrixCORE`;

  try {
    await resend.emails.send({
      from: fromAddress,
      to: requester.firstName ? `${requester.firstName} <${requester.email}>` : requester.email,
      subject,
      text,
    });
  } catch (err) {
    logger.warn("PurchaseApprovalEmail", "send feilet", {
      customerId: requester.id, err: String(err),
    });
  }
}
