// Task #618 — Pre-warm AI-pulsen automatisk hver morgen.
//
// Insights-motoren bygger anbefalinger "on demand" — første admin som
// åpner dashbordet om morgenen utløser LLM-kallet og må vente. Denne
// jobben kjøres som del av `runHourlyTasks` og kaller `regenerateInsight`
// for hver aktive front i 05:xx-vinduet (Europe/Oslo) slik at admin
// alltid møter et ferdig resultat når de logger inn.
//
// Designvalg:
//   - Vi sjekker hver hourly-tick om vi er i 05:xx Oslo og at vi ikke
//     allerede har kjørt for samme Oslo-dato. Dette gjør jobben
//     idempotent uten å trenge en separat cron-prosess.
//   - Bruker `Intl.DateTimeFormat` for å hente Oslo-time/dato slik at
//     DST-overgangen håndteres korrekt (UTC+1 vinter / UTC+2 sommer).
//   - Manuell trigger fra admin-UI er bevart via
//     `POST /api/admin/ai-pulse/regenerate` (`server/routes/ai-pulse.ts`).
import { logger } from "../logger";

let lastAiPulseRunDate: string | null = null;

export function _resetAiPulsePrewarmStateForTests(): void {
  lastAiPulseRunDate = null;
}

export interface AiPulsePrewarmResult {
  ran: boolean;
  reason?: "outside_window" | "already_ran";
  ok?: number;
  failed?: number;
  total?: number;
}

function osloHourAndDate(now: Date = new Date()): { hour: number; date: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    hour: parseInt(get("hour"), 10),
    date: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

export async function runAiPulsePrewarm(now: Date = new Date()): Promise<AiPulsePrewarmResult> {
  const { hour: osloHour, date: osloDate } = osloHourAndDate(now);
  if (osloHour !== 5) return { ran: false, reason: "outside_window" };
  if (lastAiPulseRunDate === osloDate) return { ran: false, reason: "already_ran" };

  try {
    const { db } = await import("../db");
    const { fronts } = await import("@shared/schema");
    const { eq } = await import("drizzle-orm");
    const { regenerateInsight } = await import("../services/insights-engine");
    const activeFronts = await db
      .select({ id: fronts.id, name: fronts.name })
      .from(fronts)
      .where(eq(fronts.isActive, true));

    let ok = 0;
    let failed = 0;
    for (const front of activeFronts) {
      try {
        await regenerateInsight(front.id);
        ok++;
      } catch (err) {
        failed++;
        logger.warn("AiPulsePrewarm", `Front ${front.name} feilet`, { error: String(err) });
      }
    }
    lastAiPulseRunDate = osloDate;
    logger.info(
      "AiPulsePrewarm",
      `Pre-warm 05:00 Oslo: ${ok} ok, ${failed} feil (${activeFronts.length} fronter)`,
    );
    return { ran: true, ok, failed, total: activeFronts.length };
  } catch (err) {
    logger.error("AiPulsePrewarm", "Pre-warm jobb feilet", { error: String(err) });
    throw err;
  }
}
