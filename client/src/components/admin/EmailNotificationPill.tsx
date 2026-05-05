// Task #630 — felles status-pille for varslings­utsendinger fra
// email_outbox (shipping_label_ready / return_label_ready). Brukes i
// admin-ordredetalj og Returbehandling slik at admin ser om kunden
// faktisk fikk e-posten uten å gå via Kommunikasjons-loggen.

export interface EmailNotificationStatus {
  id?: string;
  status: string | null;
  toEmail?: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  lastError?: string | null;
  updatedAt?: string | null;
}

function formatTimeShort(dateStr: string): string {
  return new Date(dateStr).toLocaleTimeString("nb-NO", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface PillSpec {
  label: string;
  tone: "neutral" | "info" | "ok" | "warn" | "error";
  title?: string;
}

export function buildEmailNotificationPill(notif: EmailNotificationStatus | null | undefined): PillSpec | null {
  if (!notif) return null;
  if (notif.bouncedAt) {
    return {
      label: "Bounce — sjekk adresse",
      tone: "error",
      title: notif.toEmail ? `Returnert fra ${notif.toEmail}` : undefined,
    };
  }
  if (notif.complainedAt) {
    return { label: "Klage registrert", tone: "warn" };
  }
  if (notif.deliveredAt) {
    return {
      label: `Levert ${formatTimeShort(notif.deliveredAt)}`,
      tone: "ok",
      title: notif.toEmail ? `Levert til ${notif.toEmail}` : undefined,
    };
  }
  if (notif.status === "sent") {
    return {
      label: notif.sentAt ? `E-post sendt ${formatTimeShort(notif.sentAt)}` : "E-post sendt",
      tone: "info",
      title: notif.toEmail ? `Sendt til ${notif.toEmail}` : undefined,
    };
  }
  if (notif.status === "failed") {
    return { label: "Sending feilet", tone: "error", title: notif.lastError ?? undefined };
  }
  if (notif.status === "queued" || notif.status === "sending") {
    return { label: "I kø", tone: "neutral" };
  }
  return { label: notif.status ?? "Ukjent", tone: "neutral" };
}

const TONE_CLASS: Record<PillSpec["tone"], string> = {
  neutral: "bg-stone-100 text-stone-700 border-stone-200",
  info: "bg-blue-50 text-blue-700 border-blue-200",
  ok: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warn: "bg-amber-50 text-amber-800 border-amber-200",
  error: "bg-rose-50 text-rose-700 border-rose-200",
};

export function EmailNotificationPill({
  notification,
  testId,
  fallbackText = "Ikke sendt ennå",
}: {
  notification: EmailNotificationStatus | null | undefined;
  testId?: string;
  fallbackText?: string;
}) {
  const pill = buildEmailNotificationPill(notification);
  if (!pill) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 border border-dashed border-stone-300 text-stone-500 rounded-sm"
        data-testid={testId ? `${testId}-empty` : undefined}
        title="Ingen e-post-varsling registrert i utboks"
      >
        ✉ {fallbackText}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 border rounded-sm ${TONE_CLASS[pill.tone]}`}
      data-testid={testId}
      title={pill.title}
    >
      ✉ {pill.label}
    </span>
  );
}
