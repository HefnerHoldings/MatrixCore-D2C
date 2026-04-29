// Task #301 — Regel-baserte score-bidrag (lag #1).
// Korte, lesbare regler som hver gir et tall-bidrag (0–100). Returnerer
// både en samlet 0–100-score og brutte regler for forklarbarhet.
import { db } from "../../db";
import { sql } from "drizzle-orm";

export interface RuleHit {
  rule: string;
  weight: number; // bidrag i 0–100-skalaen
  detail?: string;
}

export interface RuleResult {
  score: number; // 0–100, klippet
  hits: RuleHit[];
}

interface SessionMetricsRow {
  paste_event_count: number | null;
  field_correction_count: number | null;
  honeypot_filled: boolean | null;
  webdriver_detected: boolean | null;
  submit_time_ms: number | null;
  submit_attempt_count: number | null;
  mouse_linearity_score: number | null;
  avg_dwell_time_ms: number | null;
  avg_flight_time_ms: number | null;
  event_count: number | null;
  // db.execute<T> krever Record<string, unknown>-kompatibel type.
  [key: string]: unknown;
}

const MIN_HUMAN_SUBMIT_MS = 3000;
const SUSPICIOUS_LINEARITY = 85; // 0-100, høyere = mer rett-linje

export async function evaluateRules(input: {
  tenantId: string;
  sessionId?: string | null;
  visitorId: string;
}): Promise<RuleResult> {
  const hits: RuleHit[] = [];

  // Ferskeste sesjons-metrikk for visitor (eller den eksplisitte sessionId).
  const rows = await db.execute<SessionMetricsRow>(sql`
    SELECT paste_event_count, field_correction_count, honeypot_filled,
           webdriver_detected, submit_time_ms, submit_attempt_count,
           mouse_linearity_score, avg_dwell_time_ms, avg_flight_time_ms,
           event_count
      FROM behavioral_session_metrics
      WHERE tenant_id = ${input.tenantId}
        AND (${input.sessionId ?? null}::varchar IS NULL OR session_id = ${input.sessionId ?? null})
        AND visitor_id = ${input.visitorId}
      ORDER BY updated_at DESC
      LIMIT 1
  `);
  const m = rows.rows[0] as SessionMetricsRow | undefined;

  if (!m) {
    return { score: 0, hits: [{ rule: "no_session_metrics", weight: 0, detail: "Ingen adferdsdata tilgjengelig" }] };
  }

  if (m.honeypot_filled) {
    hits.push({ rule: "honeypot_filled", weight: 100, detail: "Honeypot-felt fylt ut" });
  }
  if (m.webdriver_detected) {
    hits.push({ rule: "webdriver_detected", weight: 60, detail: "navigator.webdriver = true" });
  }
  if ((m.submit_time_ms ?? 0) > 0 && (m.submit_time_ms ?? 0) < MIN_HUMAN_SUBMIT_MS) {
    hits.push({ rule: "submit_too_fast", weight: 40, detail: `Submit etter ${m.submit_time_ms}ms` });
  }
  if ((m.submit_attempt_count ?? 0) >= 4) {
    hits.push({ rule: "submit_retry_storm", weight: 25, detail: `${m.submit_attempt_count} forsøk` });
  }
  if ((m.paste_event_count ?? 0) >= 3) {
    hits.push({ rule: "many_paste_events", weight: 15, detail: `${m.paste_event_count} lim-inn-events` });
  }
  if ((m.field_correction_count ?? 0) === 0 && (m.event_count ?? 0) >= 6) {
    hits.push({ rule: "zero_corrections", weight: 10, detail: "Null tastefeil/rettinger — uvanlig for menneske" });
  }
  if ((m.mouse_linearity_score ?? 0) >= SUSPICIOUS_LINEARITY) {
    hits.push({ rule: "linear_mouse_path", weight: 20, detail: `Linearitet ${m.mouse_linearity_score}/100` });
  }
  if ((m.avg_dwell_time_ms ?? 0) > 0 && (m.avg_dwell_time_ms ?? 0) < 25) {
    hits.push({ rule: "dwell_too_short", weight: 15, detail: `Dwell ${m.avg_dwell_time_ms}ms` });
  }
  if ((m.avg_flight_time_ms ?? 0) > 0 && (m.avg_flight_time_ms ?? 0) < 30) {
    hits.push({ rule: "flight_too_short", weight: 15, detail: `Flight ${m.avg_flight_time_ms}ms` });
  }

  const total = hits.reduce((acc, h) => acc + h.weight, 0);
  return { score: Math.max(0, Math.min(100, total)), hits };
}
