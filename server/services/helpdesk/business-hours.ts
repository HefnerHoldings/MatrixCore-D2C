// Task #2445 — Business hours helper for SLA pause/resume.
// Stores per-tenant weekly schedule + holidays. Default Norwegian business
// hours (mon-fri 09-17). Time-zone aware (Europe/Oslo by default).

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { businessHours, businessHolidays } from "@shared/schema";

export interface DayInterval { open: string; close: string } // "HH:MM"
export interface WeeklySchedule {
  mon?: DayInterval[]; tue?: DayInterval[]; wed?: DayInterval[];
  thu?: DayInterval[]; fri?: DayInterval[]; sat?: DayInterval[]; sun?: DayInterval[];
}

const DAY_KEYS = ["sun","mon","tue","wed","thu","fri","sat"] as const;

export const DEFAULT_WEEKLY: WeeklySchedule = {
  mon: [{ open: "09:00", close: "17:00" }],
  tue: [{ open: "09:00", close: "17:00" }],
  wed: [{ open: "09:00", close: "17:00" }],
  thu: [{ open: "09:00", close: "17:00" }],
  fri: [{ open: "09:00", close: "16:00" }],
};

export interface ResolvedBusinessHours {
  timezone: string;
  weekly: WeeklySchedule;
  holidays: Set<string>; // YYYY-MM-DD
}

export async function getBusinessHours(tenantId: string): Promise<ResolvedBusinessHours> {
  const rows = await db.select().from(businessHours).where(eq(businessHours.tenantId, tenantId)).limit(1);
  const hRows = await db.select().from(businessHolidays).where(eq(businessHolidays.tenantId, tenantId));
  const row = rows[0];
  return {
    timezone: row?.timezone ?? "Europe/Oslo",
    weekly: (row?.weekly as WeeklySchedule | undefined) ?? DEFAULT_WEEKLY,
    holidays: new Set(hRows.map((h) => h.date)),
  };
}

export async function upsertBusinessHours(
  tenantId: string,
  weekly: WeeklySchedule,
  timezone: string,
): Promise<void> {
  const existing = await db.select({ id: businessHours.id }).from(businessHours).where(eq(businessHours.tenantId, tenantId)).limit(1);
  if (existing[0]) {
    await db.update(businessHours)
      .set({ weekly, timezone, updatedAt: new Date() })
      .where(eq(businessHours.id, existing[0].id));
  } else {
    await db.insert(businessHours).values({ tenantId, weekly, timezone });
  }
}

// Lightweight TZ-aware part extraction (we don't pull a full TZ lib —
// Intl.DateTimeFormat handles the Olson DB).
function partsInTz(d: Date, tz: string): { year: number; month: number; day: number; weekday: number; hour: number; minute: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit",
  });
  const parts = fmt.formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wkMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekday: wkMap[get("weekday")] ?? 0,
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
  };
}

function dateKey(p: { year: number; month: number; day: number }): string {
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

// Returns the next time the business is open (or the time it closes if
// currently open). Used by the storefront chat-widget to show "åpner kl. HH:MM"
// when offline. Returns `null` if no scheduled hours exist within a 2-week
// horizon — caller should treat that as "unknown".
export function findNextTransition(
  hours: ResolvedBusinessHours,
  from: Date,
  kind: "open" | "close",
): Date | null {
  // Step in 5-minute intervals — same granularity as `addBusinessMinutes`.
  const stepMs = 5 * 60_000;
  const maxIter = (14 * 24 * 60) / 5; // 2 weeks
  let cursor = new Date(from);
  const startOpen = isOpenAt(hours, cursor);
  if (kind === "open" && startOpen) return cursor;
  for (let i = 0; i < maxIter; i++) {
    cursor = new Date(cursor.getTime() + stepMs);
    const open = isOpenAt(hours, cursor);
    if (kind === "open" && open) return cursor;
    if (kind === "close" && !open) return cursor;
  }
  return null;
}

export function isOpenAt(hours: ResolvedBusinessHours, at: Date): boolean {
  const p = partsInTz(at, hours.timezone);
  if (hours.holidays.has(dateKey(p))) return false;
  const dayKey = DAY_KEYS[p.weekday];
  const intervals = hours.weekly[dayKey] ?? [];
  const minutes = p.hour * 60 + p.minute;
  for (const iv of intervals) {
    const [oH, oM] = iv.open.split(":").map(Number);
    const [cH, cM] = iv.close.split(":").map(Number);
    if (minutes >= oH * 60 + oM && minutes < cH * 60 + cM) return true;
  }
  return false;
}

// Add `minutes` of business-time starting from `from`. Skips closed periods.
// Stops after `maxIterations` to avoid infinite loops on empty schedules.
export function addBusinessMinutes(hours: ResolvedBusinessHours, from: Date, minutes: number): Date {
  if (minutes <= 0) return new Date(from);
  // Empty schedule -> behave like 24/7 fallback to keep SLAs from never firing.
  const totalIntervals = Object.values(hours.weekly).reduce((n, ivs) => n + (ivs?.length ?? 0), 0);
  if (totalIntervals === 0) return new Date(from.getTime() + minutes * 60_000);

  let remaining = minutes;
  let cursor = new Date(from);
  let iter = 0;
  while (remaining > 0 && iter < 14 * 24 * 60) { // hard cap ~2 weeks
    iter++;
    if (!isOpenAt(hours, cursor)) {
      // Jump forward 5 minutes when closed.
      cursor = new Date(cursor.getTime() + 5 * 60_000);
      continue;
    }
    cursor = new Date(cursor.getTime() + 60_000);
    remaining -= 1;
  }
  return cursor;
}
