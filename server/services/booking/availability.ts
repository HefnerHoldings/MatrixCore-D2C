// Task #2298 — Tilgjengelighetsmotor.
//
// Beregner ledige slot for en tjeneste innenfor et dato-vindu basert på:
//   - åpningstider pr ressurs (resource_schedules, ukentlig)
//   - engangs-overstyringer (resource_overrides, blackouts/utvidet)
//   - eksisterende booking_resource_allocations (overlapp)
//   - service.duration + bufferBefore + bufferAfter
//   - service_resource_requirements (hvilke ressurs-typer + antall)
//   - resources.capacity (parallelle bookinger pr ressurs)
//
// Tidssoner: vi tolker `opensAt`/`closesAt` i ressursens `timezone`
// (default Europe/Oslo) og produserer slot-starter som UTC-tidspunkter.
// `date-fns-tz` finnes ikke som dep; vi bruker en lett offset-utleder
// basert på `Intl.DateTimeFormat` slik at vi unngår å pakke `luxon`.
//
// Cache: pr (serviceId, dateISO) i 60 s. Invalidering ved booking-skriv,
// override-endring, schedule-endring eller service-endring.

import { db } from "../../db";
import { and, eq, gte, lt, ne, inArray, sql } from "drizzle-orm";
import {
  services,
  serviceResourceRequirements,
  resources,
  resourceSchedules,
  resourceOverrides,
  bookingResourceAllocations,
  bookings,
  diningTables,
} from "@shared/schema";
import { logger } from "../../logger";
// Task #2765 — kalender-sync. Ekstern-kalender busy-blocks fra
// ansattes Google/Outlook teller som "opptatt" i slot-utregningen.
import { loadBusyBlocksForResources } from "./calendar-sync";

const TAG = "BookingAvailability";

export interface AvailableSlot {
  startsAt: string; // ISO UTC
  endsAt: string; // ISO UTC
  resourceIds: string[]; // hvilke ressurser som vil holdes
}

interface CachedSlots {
  slots: AvailableSlot[];
  expiresAt: number;
}

const slotCache = new Map<string, CachedSlots>();
const CACHE_TTL_MS = 60 * 1000;

function cacheKey(serviceId: string, dateIso: string): string {
  return `${serviceId}::${dateIso}`;
}

export function invalidateAvailabilityCache(opts: {
  serviceId?: string;
  resourceId?: string;
} = {}): void {
  if (!opts.serviceId && !opts.resourceId) {
    slotCache.clear();
    return;
  }
  for (const key of [...slotCache.keys()]) {
    if (opts.serviceId && key.startsWith(`${opts.serviceId}::`)) {
      slotCache.delete(key);
    }
  }
  // Resource-baserte invalideringer dropper alt — billig og trygt:
  if (opts.resourceId) slotCache.clear();
}

// --------------------- Tidssone-hjelpere -------------------------------
// Returnerer offset (i minutter) mellom UTC og `tz` for et gitt UTC-
// tidspunkt. Bruker Intl-formattering — dyrt nok at vi memoiserer pr
// (tz, dato) ved kall-stedet.
function tzOffsetMinutes(date: Date, tz: string): number {
  // Format: en/CA → "MM/DD/YYYY, HH:MM:SS"
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = fmt.formatToParts(date).reduce<Record<string, string>>((acc, p) => {
    if (p.type !== "literal") acc[p.type] = p.value;
    return acc;
  }, {});
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) === 24 ? 0 : Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - date.getTime()) / 60000);
}

// Konverterer "YYYY-MM-DD" + "HH:MM" i tidssonen `tz` til en UTC Date.
function localToUtc(dateIso: string, hhmm: string, tz: string): Date {
  const [y, m, d] = dateIso.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  // Anta UTC og juster med offset:
  const utcGuess = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const off = tzOffsetMinutes(utcGuess, tz);
  return new Date(utcGuess.getTime() - off * 60 * 1000);
}

function dayOfWeekInTz(dateIso: string, tz: string): number {
  // dateIso er en lokal kalenderdato — vi bruker midt-på-dagen for å
  // unngå DST-grensene.
  const noonUtc = localToUtc(dateIso, "12:00", tz);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" });
  const wd = fmt.format(noonUtc);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
}

// --------------------- Hovedmotor --------------------------------------
export interface ComputeSlotsInput {
  serviceId: string;
  fromDateIso: string; // "YYYY-MM-DD" lokal tid
  toDateIso: string; // inkluderende
  slotStepMinutes?: number; // default 15
}

export async function computeAvailableSlots(
  input: ComputeSlotsInput,
): Promise<AvailableSlot[]> {
  const step = input.slotStepMinutes ?? 15;
  const out: AvailableSlot[] = [];

  const [svc] = await db
    .select()
    .from(services)
    .where(eq(services.id, input.serviceId))
    .limit(1);
  if (!svc || !svc.isActive) return out;

  const reqs = await db
    .select()
    .from(serviceResourceRequirements)
    .where(eq(serviceResourceRequirements.serviceId, input.serviceId));
  if (reqs.length === 0) return out;

  // Hent kandidat-ressurser pr type (samme tenant + active).
  const types = reqs.map((r) => r.resourceType);
  const candidates = await db
    .select()
    .from(resources)
    .where(
      and(
        eq(resources.tenantId, svc.tenantId),
        eq(resources.isActive, true),
        inArray(resources.type, types),
      ),
    );
  const byType = new Map<string, typeof candidates>();
  for (const r of candidates) {
    const arr = byType.get(r.type) ?? [];
    arr.push(r);
    byType.set(r.type, arr);
  }
  for (const req of reqs) {
    if ((byType.get(req.resourceType)?.length ?? 0) < req.quantity) {
      // Ikke nok ressurser — ingen slots mulig.
      return out;
    }
  }

  // Iterér dato-for-dato.
  const dates = enumerateDates(input.fromDateIso, input.toDateIso);
  for (const dateIso of dates) {
    const cacheHit = slotCache.get(cacheKey(input.serviceId, dateIso));
    if (cacheHit && cacheHit.expiresAt > Date.now()) {
      out.push(...cacheHit.slots);
      continue;
    }

    const daySlots = await computeForDate({
      service: svc,
      reqs,
      candidatesByType: byType,
      dateIso,
      step,
    });
    slotCache.set(cacheKey(input.serviceId, dateIso), {
      slots: daySlots,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    out.push(...daySlots);
  }
  return out;
}

function enumerateDates(fromIso: string, toIso: string): string[] {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  const dates: string[] = [];
  for (let t = start; t <= end; t += 24 * 3600 * 1000) {
    const d = new Date(t);
    dates.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
        d.getUTCDate(),
      ).padStart(2, "0")}`,
    );
    if (dates.length > 366) break; // safety
  }
  return dates;
}

interface DayCtx {
  service: typeof services.$inferSelect;
  reqs: (typeof serviceResourceRequirements.$inferSelect)[];
  candidatesByType: Map<string, (typeof resources.$inferSelect)[]>;
  dateIso: string;
  step: number;
}

async function computeForDate(ctx: DayCtx): Promise<AvailableSlot[]> {
  const { service, reqs, candidatesByType, dateIso, step } = ctx;
  const out: AvailableSlot[] = [];

  // Bygg pr-ressurs åpningsvinduer for dagen (i UTC).
  const allResources = ([] as (typeof resources.$inferSelect)[]).concat(
    ...candidatesByType.values(),
  );
  if (allResources.length === 0) return out;

  const resourceIds = allResources.map((r) => r.id);

  // Schedules for ukentlig oppsett (filtrer pr ressurs nedenfor).
  const schedules = await db
    .select()
    .from(resourceSchedules)
    .where(inArray(resourceSchedules.resourceId, resourceIds));

  // Overrides for nettopp denne datoen.
  const overrides = await db
    .select()
    .from(resourceOverrides)
    .where(
      and(
        inArray(resourceOverrides.resourceId, resourceIds),
        eq(resourceOverrides.overrideDate, dateIso),
      ),
    );

  interface Window {
    fromMs: number;
    toMs: number;
  }
  const windowsByResource = new Map<string, Window[]>();
  for (const r of allResources) {
    const tz = r.timezone || "Europe/Oslo";
    const dow = dayOfWeekInTz(dateIso, tz);
    const ovs = overrides.filter((o) => o.resourceId === r.id);
    const wins: Window[] = [];

    if (ovs.length > 0) {
      // Override styrer dagen.
      for (const o of ovs) {
        if (o.blockedReason || !o.opensAt || !o.closesAt) continue;
        wins.push({
          fromMs: localToUtc(dateIso, o.opensAt, tz).getTime(),
          toMs: localToUtc(dateIso, o.closesAt, tz).getTime(),
        });
      }
    } else {
      const sched = schedules.filter(
        (s) => s.resourceId === r.id && s.dayOfWeek === dow,
      );
      for (const s of sched) {
        wins.push({
          fromMs: localToUtc(dateIso, s.opensAt, tz).getTime(),
          toMs: localToUtc(dateIso, s.closesAt, tz).getTime(),
        });
      }
    }
    if (wins.length > 0) windowsByResource.set(r.id, wins);
  }

  if (windowsByResource.size === 0) return out;

  // Hent eksisterende booking-allokasjoner som overlapper dagens UTC-vindu
  // (pluss generøs margin for buffere på tvers av midnatt).
  const dayStartMs = Math.min(
    ...[...windowsByResource.values()].flatMap((ws) => ws.map((w) => w.fromMs)),
  );
  const dayEndMs = Math.max(
    ...[...windowsByResource.values()].flatMap((ws) => ws.map((w) => w.toMs)),
  );
  const allocs = await db
    .select()
    .from(bookingResourceAllocations)
    .where(
      and(
        inArray(bookingResourceAllocations.resourceId, resourceIds),
        gte(bookingResourceAllocations.allocatedTo, new Date(dayStartMs - 3600 * 1000)),
        lt(bookingResourceAllocations.allocatedFrom, new Date(dayEndMs + 3600 * 1000)),
      ),
    );
  const allocsByResource = new Map<string, typeof allocs>();
  for (const a of allocs) {
    const arr = allocsByResource.get(a.resourceId) ?? [];
    arr.push(a);
    allocsByResource.set(a.resourceId, arr);
  }

  // Task #2765 — Trekk inn ekstern-kalender busy-blocks for staff-
  // ressurser. Disse behandles som "fullt belagt" (overstyrer capacity).
  const busyByResource = await loadBusyBlocksForResources(
    resourceIds,
    dayStartMs - 3600 * 1000,
    dayEndMs + 3600 * 1000,
  );

  // For hver kandidat slot-start (step minutter), sjekk om vi får
  // allokert N ressurser pr type i hele tjenestens varighet (+ buffere).
  const durationMs = service.durationMinutes * 60 * 1000;
  const bufBefore = service.bufferBeforeMinutes * 60 * 1000;
  const bufAfter = service.bufferAfterMinutes * 60 * 1000;

  // Bygg felles vindu-union av åpningstid (slot kan starte hvor som helst
  // åpningsvinduet matcher, og avsluttet før vinduets `toMs`).
  const allWindows = [...windowsByResource.values()].flat();
  const minStart = Math.min(...allWindows.map((w) => w.fromMs));
  const maxEnd = Math.max(...allWindows.map((w) => w.toMs));

  for (let cursor = minStart; cursor + durationMs <= maxEnd; cursor += step * 60 * 1000) {
    const slotStart = cursor;
    const slotEnd = cursor + durationMs;
    const occupyFrom = slotStart - bufBefore;
    const occupyTo = slotEnd + bufAfter;

    // For hver type, finn N tilgjengelige ressurser.
    const picked: string[] = [];
    let ok = true;
    for (const req of reqs) {
      const cands = candidatesByType.get(req.resourceType) ?? [];
      let found = 0;
      for (const r of cands) {
        if (found >= req.quantity) break;
        if (picked.includes(r.id)) continue;
        const wins = windowsByResource.get(r.id);
        if (!wins) continue;
        const fitsWindow = wins.some(
          (w) => w.fromMs <= slotStart && w.toMs >= slotEnd,
        );
        if (!fitsWindow) continue;
        const concurrent = (allocsByResource.get(r.id) ?? []).filter(
          (a) =>
            a.allocatedFrom.getTime() < occupyTo &&
            a.allocatedTo.getTime() > occupyFrom,
        ).length;
        if (concurrent >= (r.capacity ?? 1)) continue;
        // Task #2765 — ekstern-kalender (Google/Outlook) opptatt-blokk
        // overstyrer capacity for staff-ressurser. Selv kapasitet > 1
        // hjelper ikke når den ansatte er på et eksternt møte.
        const busy = busyByResource.get(r.id) ?? [];
        const conflictExt = busy.some(
          (b) => b.from < occupyTo && b.to > occupyFrom,
        );
        if (conflictExt) continue;
        picked.push(r.id);
        found++;
      }
      if (found < req.quantity) {
        ok = false;
        break;
      }
    }
    if (ok) {
      out.push({
        startsAt: new Date(slotStart).toISOString(),
        endsAt: new Date(slotEnd).toISOString(),
        resourceIds: picked,
      });
    }
  }

  return out;
}

// Eksportert for bookings.ts: gir konkret allokerings-plan for ett
// spesifikt slot (samme algoritme som over, men for én start-tid).
export async function pickResourcesForSlot(
  serviceId: string,
  startsAt: Date,
): Promise<{ resourceIds: string[]; endsAt: Date } | null> {
  const [svc] = await db.select().from(services).where(eq(services.id, serviceId)).limit(1);
  if (!svc || !svc.isActive) return null;
  const dateIso = `${startsAt.getUTCFullYear()}-${String(startsAt.getUTCMonth() + 1).padStart(
    2,
    "0",
  )}-${String(startsAt.getUTCDate()).padStart(2, "0")}`;
  // Sjekk +/- en dag for tidssone-overlapp.
  const yesterday = new Date(startsAt.getTime() - 24 * 3600 * 1000);
  const tomorrow = new Date(startsAt.getTime() + 24 * 3600 * 1000);
  const range = enumerateDates(
    `${yesterday.getUTCFullYear()}-${String(yesterday.getUTCMonth() + 1).padStart(2, "0")}-${String(
      yesterday.getUTCDate(),
    ).padStart(2, "0")}`,
    `${tomorrow.getUTCFullYear()}-${String(tomorrow.getUTCMonth() + 1).padStart(2, "0")}-${String(
      tomorrow.getUTCDate(),
    ).padStart(2, "0")}`,
  );
  const slots = await computeAvailableSlots({
    serviceId,
    fromDateIso: range[0],
    toDateIso: range[range.length - 1],
    slotStepMinutes: 5,
  });
  const target = startsAt.getTime();
  const match = slots.find((s) => Math.abs(new Date(s.startsAt).getTime() - target) < 60 * 1000);
  if (!match) {
    logger.debug(TAG, "Ingen match for slot", { serviceId, target: startsAt.toISOString() });
    return null;
  }
  return { resourceIds: match.resourceIds, endsAt: new Date(match.endsAt) };
}

// =====================================================================
// Task #2788 — Bord-spesifikk tilgjengelighet for restaurant-bookinger.
//
// I motsetning til ressurs-kapasiteten (som tillater N parallelle
// bookinger pr ressurs), kan et fysisk bord kun ha én aktiv booking
// i et gitt tidsrom. Overlapps-sjekken er klassisk:
//   eksisterende.start < ny.slutt  AND  eksisterende.slutt > ny.start
// Vi ignorerer bookinger med status `cancelled` eller `no_show` — de
// frigjør bordet.
// =====================================================================
const ACTIVE_BOOKING_STATUSES_FOR_TABLE = ["pending", "confirmed", "completed"];

export interface TableAvailabilityInput {
  diningTableId: string;
  startsAt: Date;
  endsAt: Date;
  excludeBookingId?: string;
}

export async function isDiningTableAvailable(
  input: TableAvailabilityInput,
): Promise<boolean> {
  const conds = [
    eq(bookings.diningTableId, input.diningTableId),
    inArray(bookings.status, ACTIVE_BOOKING_STATUSES_FOR_TABLE),
    lt(bookings.scheduledFor, input.endsAt),
    gte(bookings.endAt, input.startsAt),
  ];
  if (input.excludeBookingId) {
    conds.push(ne(bookings.id, input.excludeBookingId));
  }
  const overlaps = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(...conds))
    .limit(1);
  return overlaps.length === 0;
}

export interface FindFreeTablesInput {
  tenantId: string;
  layoutId?: string;
  startsAt: Date;
  endsAt: Date;
  minSeats?: number;
}

export interface FreeTable {
  id: string;
  name: string;
  seats: number;
  shape: string;
  layoutId: string;
}

// Returnerer alle aktive bord som har plass til `minSeats` og som ikke
// har overlappende aktive bookinger i intervallet. Brukes av storefront
// for å vise hvilke bord en gjest kan velge for en sittetid.
export async function findFreeDiningTables(
  input: FindFreeTablesInput,
): Promise<FreeTable[]> {
  const tableConds = [
    eq(diningTables.tenantId, input.tenantId),
    eq(diningTables.isActive, true),
  ];
  if (input.layoutId) tableConds.push(eq(diningTables.layoutId, input.layoutId));
  if (input.minSeats && input.minSeats > 0) {
    tableConds.push(gte(diningTables.seats, input.minSeats));
  }
  const allTables = await db
    .select({
      id: diningTables.id,
      name: diningTables.name,
      seats: diningTables.seats,
      shape: diningTables.shape,
      layoutId: diningTables.layoutId,
    })
    .from(diningTables)
    .where(and(...tableConds));
  if (allTables.length === 0) return [];

  const tableIds = allTables.map((t) => t.id);
  const overlapping = await db
    .select({ tableId: bookings.diningTableId })
    .from(bookings)
    .where(
      and(
        inArray(bookings.diningTableId, tableIds),
        inArray(bookings.status, ACTIVE_BOOKING_STATUSES_FOR_TABLE),
        lt(bookings.scheduledFor, input.endsAt),
        gte(bookings.endAt, input.startsAt),
      ),
    );
  const taken = new Set(overlapping.map((o) => o.tableId).filter(Boolean) as string[]);
  return allTables.filter((t) => !taken.has(t.id));
}
