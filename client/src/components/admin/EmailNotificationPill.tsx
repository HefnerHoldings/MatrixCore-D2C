// Task #630 — felles status-pille for varslings­utsendinger fra
// email_outbox (shipping_label_ready / return_label_ready). Brukes i
// admin-ordredetalj og Returbehandling slik at admin ser om kunden
// faktisk fikk e-posten uten å gå via Kommunikasjons-loggen.
import { useTranslation } from "react-i18next";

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

type TFn = (key: string, fallback?: string | Record<string, unknown>, opts?: Record<string, unknown>) => string;

export function buildEmailNotificationPill(
  notif: EmailNotificationStatus | null | undefined,
  tFn?: TFn,
): PillSpec | null {
  const t: TFn = tFn ?? ((_k, fallback) => (typeof fallback === "string" ? fallback : _k));
  if (!notif) return null;
  if (notif.bouncedAt) {
    return {
      label: t("emailFlow.pill.bounceCheckAddress", "Bounce — sjekk adresse"),
      tone: "error",
      title: notif.toEmail
        ? t("emailFlow.pill.bouncedFrom", "Returnert fra {{email}}", { email: notif.toEmail })
        : undefined,
    };
  }
  if (notif.complainedAt) {
    return { label: t("emailFlow.pill.complaintRegistered", "Klage registrert"), tone: "warn" };
  }
  if (notif.deliveredAt) {
    return {
      label: t("emailFlow.pill.deliveredAt", "Levert {{time}}", { time: formatTimeShort(notif.deliveredAt) }),
      tone: "ok",
      title: notif.toEmail
        ? t("emailFlow.pill.deliveredTo", "Levert til {{email}}", { email: notif.toEmail })
        : undefined,
    };
  }
  if (notif.status === "sent") {
    return {
      label: notif.sentAt
        ? t("emailFlow.pill.emailSentAt", "E-post sendt {{time}}", { time: formatTimeShort(notif.sentAt) })
        : t("emailFlow.pill.emailSent", "E-post sendt"),
      tone: "info",
      title: notif.toEmail
        ? t("emailFlow.pill.sentTo", "Sendt til {{email}}", { email: notif.toEmail })
        : undefined,
    };
  }
  if (notif.status === "failed") {
    return {
      label: t("emailFlow.pill.sendingFailed", "Sending feilet"),
      tone: "error",
      title: notif.lastError ?? undefined,
    };
  }
  if (notif.status === "queued" || notif.status === "sending") {
    return { label: t("emailFlow.pill.queued", t("emailNotificationPill:iKoe")), tone: "neutral" };
  }
  return { label: notif.status ?? t("emailFlow.pill.unknown", "Ukjent"), tone: "neutral" };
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
  fallbackText,
}: {
  notification: EmailNotificationStatus | null | undefined;
  testId?: string;
  fallbackText?: string;
}) {
  const { t } = useTranslation();
  const pill = buildEmailNotificationPill(notification, t as TFn);
  const fallback = fallbackText ?? t("emailFlow.pill.notSentYet", t("emailNotificationPill:ikkeSendtEnnaa"));
  if (!pill) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 border border-dashed border-stone-300 text-stone-500 rounded-sm"
        data-testid={testId ? `${testId}-empty` : undefined}
        title={t("emailFlow.pill.noNotificationInOutbox", "Ingen e-post-varsling registrert i utboks")}
      >
        ✉ {fallback}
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
