// Task #1672 — Module-level state for the admin's display preferences
// (timezone + date format). Shared by the formatters in
// `client/src/components/admin/shared/formatters.ts` and synchronised
// from the admin profile (`/api/admin/me`) on app start by
// `DisplayPreferencesSync`.
//
// We intentionally keep this as a tiny mutable singleton: the formatters
// are called as plain functions during render and have no React context
// available. A bump-counter exposed via `subscribe` lets components that
// need live updates (e.g. the Mine preferanser-card preview) re-render
// when the preferences change.

export const ADMIN_DATE_FORMATS = [
  "dd.MM.yyyy",
  "yyyy-MM-dd",
  "MM/dd/yyyy",
  "dd/MM/yyyy",
] as const;
export type AdminDateFormat = (typeof ADMIN_DATE_FORMATS)[number];

export const DEFAULT_ADMIN_TIMEZONE = "Europe/Oslo";
export const DEFAULT_ADMIN_DATE_FORMAT: AdminDateFormat = "dd.MM.yyyy";

// Curated list of timezones we surface in the picker. Other IANA names
// stored on the profile are still honoured at runtime — only the picker
// is bounded.
export const ADMIN_TIMEZONE_OPTIONS: ReadonlyArray<string> = [
  "Europe/Oslo",
  "Europe/Stockholm",
  "Europe/Copenhagen",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
  "Asia/Singapore",
];

let timezone: string = DEFAULT_ADMIN_TIMEZONE;
let dateFormat: AdminDateFormat = DEFAULT_ADMIN_DATE_FORMAT;
let version = 0;
const listeners = new Set<() => void>();

export function getAdminTimezone(): string {
  return timezone;
}

export function getAdminDateFormat(): AdminDateFormat {
  return dateFormat;
}

export function isAdminDateFormat(v: unknown): v is AdminDateFormat {
  return typeof v === "string" && (ADMIN_DATE_FORMATS as readonly string[]).includes(v);
}

export function setAdminDisplayPreferences(next: {
  timezone?: string | null;
  dateFormat?: string | null;
}): void {
  let changed = false;
  if (next.timezone !== undefined) {
    const nextTz = next.timezone && next.timezone.length > 0 ? next.timezone : DEFAULT_ADMIN_TIMEZONE;
    if (nextTz !== timezone) {
      timezone = nextTz;
      changed = true;
    }
  }
  if (next.dateFormat !== undefined) {
    const nextFmt = isAdminDateFormat(next.dateFormat) ? next.dateFormat : DEFAULT_ADMIN_DATE_FORMAT;
    if (nextFmt !== dateFormat) {
      dateFormat = nextFmt;
      changed = true;
    }
  }
  if (changed) {
    version += 1;
    for (const fn of listeners) fn();
  }
}

export function getAdminDisplayPreferencesVersion(): number {
  return version;
}

export function subscribeAdminDisplayPreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Format a Date in the admin's preferred timezone + date pattern.
// Avoids Intl format strings (which differ per locale) by composing the
// numeric parts manually, so the pattern is always honoured exactly.
// `opts.format` and `opts.timezone` override the active preferences and
// are used by the Mine preferanser-kortet to show per-option samples.
export function formatAdminDate(
  d: Date,
  opts?: { withTime?: boolean; format?: AdminDateFormat; timezone?: string },
): string {
  const tz = opts?.timezone ?? timezone;
  const fmt = opts?.format ?? dateFormat;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const yyyy = get("year");
  const MM = get("month");
  const dd = get("day");
  const HH = get("hour");
  const mm = get("minute");

  let datePart: string;
  switch (fmt) {
    case "yyyy-MM-dd":
      datePart = `${yyyy}-${MM}-${dd}`;
      break;
    case "MM/dd/yyyy":
      datePart = `${MM}/${dd}/${yyyy}`;
      break;
    case "dd/MM/yyyy":
      datePart = `${dd}/${MM}/${yyyy}`;
      break;
    case "dd.MM.yyyy":
    default:
      datePart = `${dd}.${MM}.${yyyy}`;
      break;
  }
  return opts?.withTime ? `${datePart} ${HH}:${mm}` : datePart;
}
