// Tilbake-komme-flyt: åpne tilbud, UGC-innsending, intervju-intent, og
// admin-godkjennings-kø.
//
// Eksponerer en liten kjerne av rene funksjoner som routes/dispatchere
// kaller inn til. All idempotens og sla-utregning bor her.

import { and, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  surveyOpenOffers,
  surveyUgcSubmissions,
  surveyInterviewIntents,
  surveyApprovalQueue,
  surveyApprovalAudit,
  surveys,
  surveyVersions,
  surveyResponses,
  surveyInvitations,
  type SurveyOpenOffer,
  type SurveyApprovalKind,
} from "@shared/schema";
import { ensureSurveyOfferTables } from "./survey-offers-ensure";
import { createResumeToken, reconstructResumeToken } from "./survey-resume-token";

const TAG = "SurveyOffers";
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const OFFER_TTL_DAYS = 30;
const SLA_DAYS = 7;

// ---------------------------------------------------------------------
// Default-belønninger per tilbudstype (i øre).
// ---------------------------------------------------------------------
export const OFFER_REWARDS_ORE: Record<string, number> = {
  image: 30000,    // 300 kr
  video: 50000,    // 500 kr
  interview: 0,    // intervju har ingen direkte gavekort — admin-handling
};

interface ActionNodeLike {
  id: string;
  kind: string;
  actionPayload?: Record<string, unknown> | null;
}

/**
 * Utvider den besøkte node-listen til å inkludere alle action-noder som er
 * lineært nedstrøms fra siste besøkte action (følger edges fra action →
 * action, hopper over logic/question). Brukes for å la oss også gate
 * `openOffer`-noder som henger etter takk-noden i grafen.
 */
function expandVisitedActions(
  graph: { nodes: ActionNodeLike[]; edges?: Array<{ source: string; target: string }> },
  visited: ReadonlyArray<string>,
): Set<string> {
  const out = new Set<string>(visited);
  const nodeById = new Map((graph.nodes ?? []).map((n) => [n.id, n] as const));
  const edges = graph.edges ?? [];
  const queue: string[] = visited.filter((id) => nodeById.get(id)?.kind === "action");
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of edges) {
      if (e.source !== cur) continue;
      const next = nodeById.get(e.target);
      if (!next || next.kind !== "action") continue;
      if (out.has(next.id)) continue;
      out.add(next.id);
      queue.push(next.id);
    }
  }
  return out;
}

/** Plukker ut alle åpne-tilbuds-typene fra graf-en for en versjon. */
export function extractOpenOfferTypes(graph: {
  nodes: Array<ActionNodeLike & Record<string, unknown>>;
}): Array<"image" | "video" | "interview"> {
  const out = new Set<"image" | "video" | "interview">();
  for (const node of graph.nodes ?? []) {
    if (node.kind !== "action") continue;
    const payload = (node.actionPayload ?? {}) as Record<string, unknown>;
    const value = payload["openOffer"];
    if (typeof value === "string" && (value === "image" || value === "video" || value === "interview")) {
      out.add(value);
    }
    const list = payload["openOffers"];
    if (Array.isArray(list)) {
      for (const v of list) {
        if (v === "image" || v === "video" || v === "interview") out.add(v);
      }
    }
  }
  return Array.from(out);
}

/**
 * Lager åpne tilbud for en survey-respons. Idempotent på (responseId, offerType):
 * gjentatte kall returnerer eksisterende rader. Når `visitedNodeIds` er gitt,
 * begrenses materialiseringen til action-noder som faktisk ble besøkt i grafen
 * (sentiment-/branch-gated).
 */
export async function materializeOpenOffersForResponse(args: {
  responseId: string;
  versionId: string;
  surveyId: string;
  frontId: string;
  invitationId: string | null;
  customerId: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  visitedNodeIds?: string[];
}): Promise<{ created: SurveyOpenOffer[]; existing: SurveyOpenOffer[] }> {
  await ensureSurveyOfferTables();
  const [version] = await db.select().from(surveyVersions).where(eq(surveyVersions.id, args.versionId)).limit(1);
  if (!version) return { created: [], existing: [] };
  const graph = (version.graphJson as { nodes: ActionNodeLike[]; edges?: Array<{ source: string; target: string }> }) ?? { nodes: [], edges: [] };
  const visited = args.visitedNodeIds ? expandVisitedActions(graph, args.visitedNodeIds) : null;
  const filteredGraph = visited
    ? { nodes: (graph.nodes ?? []).filter((n) => visited.has(n.id)) }
    : graph;
  const types = extractOpenOfferTypes(filteredGraph);
  if (types.length === 0) return { created: [], existing: [] };

  const created: SurveyOpenOffer[] = [];
  const existing: SurveyOpenOffer[] = [];
  for (const offerType of types) {
    const [prior] = await db
      .select()
      .from(surveyOpenOffers)
      .where(and(eq(surveyOpenOffers.responseId, args.responseId), eq(surveyOpenOffers.offerType, offerType)))
      .limit(1);
    if (prior) {
      existing.push(prior);
      continue;
    }
    const { tokenId } = createResumeToken();
    const expiresAt = new Date(Date.now() + OFFER_TTL_DAYS * MS_PER_DAY);
    const [row] = await db
      .insert(surveyOpenOffers)
      .values({
        responseId: args.responseId,
        surveyId: args.surveyId,
        versionId: args.versionId,
        frontId: args.frontId,
        invitationId: args.invitationId,
        customerId: args.customerId,
        customerEmail: args.customerEmail,
        customerPhone: args.customerPhone,
        offerType,
        rewardOre: OFFER_REWARDS_ORE[offerType] ?? 0,
        tokenId,
        expiresAt,
      })
      .returning();
    created.push(row);
  }
  if (created.length > 0) {
    logger.info(TAG, `Opprettet ${created.length} åpne tilbud for response ${args.responseId}`);
  }
  return { created, existing };
}

/** Bygger den fulle resume-URL-en for et tilbud (publikum-vendt storefront). */
export function buildResumeUrl(frontId: string, tokenId: string, frontSlug: string | null = null): string {
  const token = reconstructResumeToken(tokenId);
  const base = process.env.STOREFRONT_PUBLIC_URL || "";
  const path = `/undersokelse/opplasting/${encodeURIComponent(token)}`;
  if (base) return `${base.replace(/\/$/, "")}${path}`;
  return frontSlug ? `https://${frontSlug}${path}` : path;
}

/** Henter et tilbud via tokenId + sjekker at det fortsatt er åpent. */
export async function loadOpenOfferByTokenId(tokenId: string): Promise<
  | { ok: true; offer: SurveyOpenOffer; surveyTitle: string }
  | { ok: false; status: number; error: string }
> {
  await ensureSurveyOfferTables();
  const [offer] = await db.select().from(surveyOpenOffers).where(eq(surveyOpenOffers.tokenId, tokenId)).limit(1);
  if (!offer) return { ok: false, status: 404, error: "Tilbudet finnes ikke" };
  if (offer.status === "expired" || new Date(offer.expiresAt).getTime() < Date.now()) {
    return { ok: false, status: 410, error: "Tilbudet har utløpt" };
  }
  if (offer.status === "submitted" || offer.status === "approved" || offer.status === "rejected") {
    return { ok: false, status: 409, error: "Tilbudet er allerede behandlet" };
  }
  if (offer.status === "cancelled") return { ok: false, status: 410, error: "Tilbudet er avbrutt" };
  const [survey] = await db.select().from(surveys).where(eq(surveys.id, offer.surveyId)).limit(1);
  return { ok: true, offer, surveyTitle: survey?.title ?? "Ditt Produkt-undersøkelse" };
}

/** Konverterer en åpen UGC-innsending til en kø-rad (idempotent). */
export async function enqueueUgcForApproval(args: {
  offer: SurveyOpenOffer;
  submissionId: string;
}): Promise<void> {
  const slaDueAt = new Date(Date.now() + SLA_DAYS * MS_PER_DAY);
  await db.execute(sql`
    INSERT INTO survey_approval_queue (offer_id, front_id, kind, subject_id, sla_due_at)
    VALUES (${args.offer.id}, ${args.offer.frontId}, 'ugc', ${args.submissionId}, ${slaDueAt})
    ON CONFLICT (kind, subject_id) DO NOTHING
  `);
}

/** Konverterer en intervju-intent til en kø-rad (idempotent). */
export async function enqueueInterviewForApproval(args: {
  offer: SurveyOpenOffer;
  intentId: string;
}): Promise<void> {
  const slaDueAt = new Date(Date.now() + SLA_DAYS * MS_PER_DAY);
  await db.execute(sql`
    INSERT INTO survey_approval_queue (offer_id, front_id, kind, subject_id, sla_due_at)
    VALUES (${args.offer.id}, ${args.offer.frontId}, 'interview', ${args.intentId}, ${slaDueAt})
    ON CONFLICT (kind, subject_id) DO NOTHING
  `);
}

export async function logApprovalAudit(args: {
  queueId: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  await db.insert(surveyApprovalAudit).values({
    queueId: args.queueId,
    actorId: args.actorId ?? null,
    actorName: args.actorName ?? null,
    action: args.action,
    details: args.details ?? {},
  });
}

/**
 * Lister åpne tilbud for en innlogget kunde. Matches på customerId og email
 * (sistnevnte fanger opp gamle tilbud opprettet før kunden registrerte seg).
 * Inkluderer moderation-status (pending|approved|rejected) for innsendt UGC.
 */
export async function listOffersForCustomer(args: {
  customerId: string;
  email: string | null;
}): Promise<Array<SurveyOpenOffer & {
  surveyTitle: string;
  resumeToken: string | null;
  moderationStatus: "pending" | "approved" | "rejected" | null;
}>> {
  await ensureSurveyOfferTables();
  const filters = [eq(surveyOpenOffers.customerId, args.customerId)];
  if (args.email) {
    filters.push(eq(surveyOpenOffers.customerEmail, args.email.toLowerCase()));
  }
  const rows = await db
    .select()
    .from(surveyOpenOffers)
    .where(or(...filters))
    .orderBy(desc(surveyOpenOffers.createdAt))
    .limit(50);
  if (rows.length === 0) return [];
  const surveyIds = Array.from(new Set(rows.map((r) => r.surveyId)));
  const offerIds = rows.map((r) => r.id);
  const [surveysList, ugcList] = await Promise.all([
    db.select().from(surveys).where(inArray(surveys.id, surveyIds)),
    db.select().from(surveyUgcSubmissions).where(inArray(surveyUgcSubmissions.offerId, offerIds)),
  ]);
  const surveyTitles = new Map(surveysList.map((s) => [s.id, s.title]));
  const modByOffer = new Map(ugcList.map((u) => [u.offerId, u.moderationStatus as "pending" | "approved" | "rejected"]));
  return rows.map((r) => ({
    ...r,
    surveyTitle: surveyTitles.get(r.surveyId) ?? "Ditt Produkt-undersøkelse",
    resumeToken: r.status === "open" ? reconstructResumeToken(r.tokenId) : null,
    moderationStatus: modByOffer.get(r.id) ?? null,
  }));
}

/**
 * Sender en bekreftelses-e-post til kunden med resume-link til alle ferske
 * åpne tilbud. Best-effort — feil ignoreres slik at submit-flyten ikke faller.
 */
export async function sendOfferConfirmationEmails(opts: {
  offers: SurveyOpenOffer[];
  surveyTitle: string;
  // Optional per-offerType template-override. Når satt, brukes
  // den spesifiserte templaten i stedet for den generiske
  // "survey_offer_invitation". Brukes f.eks. av Ditt Selskap-flyten
  // for å sende kampanje-spesifikke maler — andre surveys får
  // fortsatt den generiske invitasjonen.
  templateByOfferType?: Record<string, string>;
}): Promise<void> {
  if (opts.offers.length === 0) return;
  const { sendCustomerPortalEmail } = await import("../email");
  for (const offer of opts.offers) {
    if (!offer.customerEmail) continue;
    try {
      const resumeUrl = buildResumeUrl(offer.frontId, offer.tokenId);
      const templateType = opts.templateByOfferType?.[offer.offerType] ?? "survey_offer_invitation";
      await sendCustomerPortalEmail({
        to: offer.customerEmail,
        templateType,
        variables: {
          firstName: deriveFirstName(offer.customerEmail),
          surveyTitle: opts.surveyTitle,
          offerType: offer.offerType,
          rewardKr: offer.rewardOre > 0 ? String(Math.round(offer.rewardOre / 100)) : "0",
          resumeUrl,
          expiresAt: new Date(offer.expiresAt).toLocaleDateString("nb-NO"),
        },
      });
    } catch (e) {
      logger.warn(TAG, "offer confirmation email failed", { offerId: offer.id, e: String(e) });
    }
  }
}

function deriveFirstName(email: string): string {
  const local = email.split("@")[0] ?? "kunde";
  return local.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// Ditt Selskap-spesifikke offer-templates: image=300 kr, video=500 kr,
// interview=intent-registrering (ingen automatisk gavekort). Eksportert
// så submit-route-en kan velge å bruke dem kun når graf-en signaliserer
// Ditt Selskap-flyt (graphMeta.campaign === "vita_pura_satisfaction_2026").
export const VITA_PURA_OFFER_TEMPLATES: Record<string, string> = {
  image: "survey_offer_step2_image",
  video: "survey_offer_step2_video",
  interview: "survey_offer_step3_interview",
};

/**
 * Task #845 — Auto-utstedelse av "umiddelbar" gavekort-belønning når
 * en respons treffer en action-node med
 * `actionPayload.autoIssueOre: number`. Brukes for 100 kr-takk-kortet i
 * Ditt Selskap-undersøkelsen. Idempotent på (issueSource, sourceId) der
 * sourceId = `<responseId>:<nodeId>`.
 */
export async function issueAutoRewardsForResponse(args: {
  responseId: string;
  surveyId: string;
  versionId: string;
  frontId: string;
  invitationId: string | null;
  customerId: string | null;
  customerEmail: string | null;
  starScores?: Record<string, unknown>;
  freeText?: Record<string, unknown>;
  choices?: Record<string, unknown>;
  visitedNodeIds?: string[];
}): Promise<{ issued: Array<{ nodeId: string; giftCardId: string; amountOre: number }> }> {
  const [version] = await db
    .select()
    .from(surveyVersions)
    .where(eq(surveyVersions.id, args.versionId))
    .limit(1);
  if (!version) return { issued: [] };
  const graph = (version.graphJson ?? {}) as {
    nodes?: Array<{
      id: string;
      kind: string;
      actionPayload?: Record<string, unknown> | null;
    }>;
  };
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const edges = Array.isArray((graph as { edges?: unknown }).edges) ? (graph as { edges: Array<{ source: string; target: string }> }).edges : [];
  const visited = args.visitedNodeIds
    ? expandVisitedActions({ nodes: nodes as ActionNodeLike[], edges }, args.visitedNodeIds)
    : null;
  const issued: Array<{ nodeId: string; giftCardId: string; amountOre: number }> = [];
  const { issueGiftCard } = await import("./gift-card-balance-service");
  for (const node of nodes) {
    if (node.kind !== "action") continue;
    if (visited && !visited.has(node.id)) continue;
    const payload = (node.actionPayload ?? {}) as Record<string, unknown>;
    const raw = payload["autoIssueOre"];
    const ore = typeof raw === "number" ? Math.trunc(raw) : Number(raw);
    if (!Number.isFinite(ore) || ore <= 0) continue;
    if (!args.customerEmail && !args.customerId) {
      logger.warn(TAG, "autoIssue hoppet over: ingen mottaker", { responseId: args.responseId, nodeId: node.id });
      continue;
    }
    try {
      const card = await issueGiftCard({
        amountOre: ore,
        customerId: args.customerId ?? undefined,
        recipientEmail: args.customerEmail ?? undefined,
        issueSource: "survey_response_auto",
        sourceId: `${args.responseId}:${node.id}`,
        issuedFrontId: args.frontId,
        frontScope: "global",
        performedBy: null,
        note: `Survey-respons auto-belønning (node ${node.id})`,
      });
      issued.push({ nodeId: node.id, giftCardId: card.id, amountOre: ore });
    } catch (err) {
      logger.error(TAG, "auto issueGiftCard feilet", { err: String(err), nodeId: node.id });
    }
  }
  return { issued };
}

/** Teller antall pendings >3 dager — brukes av drift-alert. */
export async function countOverdueApprovals(thresholdDays = 3): Promise<number> {
  await ensureSurveyOfferTables();
  const cutoff = new Date(Date.now() - thresholdDays * MS_PER_DAY);
  const rows = await db
    .select()
    .from(surveyApprovalQueue)
    .where(and(eq(surveyApprovalQueue.status, "pending"), lte(surveyApprovalQueue.createdAt, cutoff)));
  return rows.length;
}
