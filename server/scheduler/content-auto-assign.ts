// Task #1136 — Auto-tildeling av review.
//
// Plukker artikler som har stått i `reviewStatus = 'in_review'` (eller
// status = 'in_review' / 'review') i mer enn 1 time uten å ha fått en
// `editedBy`-tildeling, og round-robin-tildeler dem til en aktiv editor/
// admin/superadmin. Logger hver kjøring som en AI-aktivitet i
// `aiActionSuggestions`-tabellen så det dukker opp i "AI har gjort i dag"-
// stripen i Innholds-studio.
//
// Holder en enkel in-process cursor for å fordele jevnt mellom kandidatene.
// Kjøres fra `runHourlyTasks()` i `server/scheduler/index.ts`.
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { aiActionSuggestions, articles, users } from "@shared/schema";
import { db } from "../db";
import { logger } from "../logger";
import { recordRunSuccess, recordRunError } from "./run-status";

const ELIGIBLE_ROLES = ["admin", "editor", "superadmin"] as const;
const BATCH_LIMIT = 20;
// Krav fra Task #1136: kun tildel hvis ingen tildeling er gjort innen 1 time
// etter at artikkelen gikk inn i in_review.
const IN_REVIEW_AGE_MS = 60 * 60 * 1000;

let rrCursor = 0;
let lastRunAt = 0;

export interface AutoAssignResult {
  scanned: number;
  assigned: number;
  skipped: number;
}

export async function processAutoAssignReview(): Promise<AutoAssignResult> {
  try {
    const r = await runAutoAssignReview();
    recordRunSuccess(
      "auto_assign_review",
      `Skannet ${r.scanned}, tildelte ${r.assigned}, hoppet over ${r.skipped}.`,
    );
    return r;
  } catch (e) {
    recordRunError("auto_assign_review", String(e));
    throw e;
  }
}

async function runAutoAssignReview(): Promise<AutoAssignResult> {
  const now = Date.now();
  // Trygt safety-net: ikke kjør oftere enn hvert 30. minutt selv om hourly-
  // tick kalles tettere (f.eks. ved server-restart i samme time).
  if (now - lastRunAt < 30 * 60 * 1000) {
    return { scanned: 0, assigned: 0, skipped: 0 };
  }
  lastRunAt = now;

  const eligible = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(and(eq(users.active, true), inArray(users.role, ELIGIBLE_ROLES as unknown as string[])))
    .orderBy(asc(users.createdAt));

  if (eligible.length === 0) {
    logger.info("AutoAssignReview", "Ingen kvalifiserte editor/admin-brukere — hopper over.");
    return { scanned: 0, assigned: 0, skipped: 0 };
  }

  // Plukk artikler i in_review (status eller reviewStatus) uten editedBy,
  // som har vært i denne tilstanden lenger enn 1 time. Vi bruker
  // `updatedAt` som proxy for når statusen sist ble satt.
  const cutoff = new Date(now - IN_REVIEW_AGE_MS);
  const candidates = await db
    .select({ id: articles.id, title: articles.title })
    .from(articles)
    .where(
      and(
        isNull(articles.deletedAt),
        isNull(articles.editedBy),
        or(
          inArray(articles.status, ["in_review", "review"] as unknown as string[]),
          eq(articles.reviewStatus, "in_review"),
        ),
        lte(articles.updatedAt, cutoff),
      ),
    )
    .orderBy(asc(articles.updatedAt))
    .limit(BATCH_LIMIT);

  if (candidates.length === 0) {
    return { scanned: 0, assigned: 0, skipped: 0 };
  }

  let assigned = 0;
  const assignments: { articleId: string; editorId: string; title: string }[] = [];
  for (const cand of candidates) {
    const target = eligible[rrCursor % eligible.length];
    rrCursor = (rrCursor + 1) % eligible.length;
    try {
      const res = await db
        .update(articles)
        .set({ editedBy: target.id, updatedAt: new Date() })
        .where(and(eq(articles.id, cand.id), isNull(articles.editedBy)))
        .returning({ id: articles.id });
      if (res.length > 0) {
        assigned += 1;
        assignments.push({ articleId: cand.id, editorId: target.id, title: cand.title });
      }
    } catch (e) {
      logger.warn("AutoAssignReview", "Tildeling feilet", { articleId: cand.id, error: String(e) });
    }
  }

  if (assigned > 0) {
    logger.info("AutoAssignReview", `Tildelte ${assigned} artikler til ${eligible.length} editor(er).`);
    // Logg samlet hendelse til AI-aktivitet slik at den vises i
    // "AI har gjort i dag"-stripen. Vi setter status='executed' og en
    // reversalToken slik at administrator kan rulle tilbake hele batch-en.
    try {
      await db.insert(aiActionSuggestions).values({
        type: "auto_assign_review",
        title: `Auto-tildelte ${assigned} review-artikler`,
        consequenceText: `${assigned} artikler i in_review (>1t uten editor) ble fordelt round-robin til ${eligible.length} aktive editor(er).`,
        status: "executed",
        score: 0,
        executedAt: new Date(),
        executedBy: "system:auto-assign",
        reversalToken: randomBytes(16).toString("hex"),
        revertPayload: {
          kind: "auto_assign_review",
          assignments,
          rule: "1h-vacuum",
        } as unknown as object,
      } as never);
    } catch (e) {
      logger.warn("AutoAssignReview", "Kunne ikke logge AI-aktivitet", { error: String(e) });
    }
  }
  return { scanned: candidates.length, assigned, skipped: candidates.length - assigned };
}
