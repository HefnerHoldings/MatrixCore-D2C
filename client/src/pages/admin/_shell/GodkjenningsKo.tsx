// Admin-godkjennings-kø for survey-tilbud (UGC + intervju + support-followup).
// Liste til venstre, detalj til høyre. 3-checkbox-checklist må være satt
// før approve aktiveres på UGC-rader. SLA-brytere (>7 dager) markeres som
// "SLA brutt".
//
// Task #858 — la fane "Negativ-svar" hvor support kan svare direkte fra
// køen og lukke saker med en valgt årsak. Bruker eksisterende mal
// `survey_followup_negative` + `communication_logs` for tråden.

import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill, markedNav, type NerveAccent } from "./_shell";
import { HubTabs, UNDERSOKELSER_HUB_TABS } from "./HubTabs";

import { useTranslation } from "react-i18next";
const ACCENT: NerveAccent = ACCENTS.pink ?? Object.values(ACCENTS)[0];

// Task #1574 — siste audit-rad pr. kø-element + full popover-historikk.
interface AuditEntry {
  id: string;
  queueId: string;
  action: string;
  actionLabel: string;
  field: string | null;
  fieldLabel: string | null;
  actorId: string | null;
  actorName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

interface QueueRow {
  id: string;
  offerId: string | null;
  frontId: string;
  kind: "ugc" | "interview" | "support_followup";
  subjectId: string;
  status: "pending" | "approved" | "rejected";
  checkQuality: boolean;
  checkRepresentable: boolean;
  checkRelevant: boolean;
  rejectionReason: string | null;
  issuedGiftCardId: string | null;
  slaDueAt: string;
  decidedAt: string | null;
  createdAt: string;
  // Task #1388 — SLA-mail-engagement.
  firstOpenedAt?: string | null;
  firstOpenedBy?: string | null;
  firstClickedAt?: string | null;
  firstClickedBy?: string | null;
  assignee?: string | null;
  escalatedAt?: string | null;
  // Task #1603 — manuell "Tildel meg"-ack fra Kunde-Hub speiles hit slik
  // at support-køen kan vise hvem som tok saken og når.
  acknowledgedAt?: string | null;
  acknowledgedBy?: string | null;
  acknowledgedByName?: string | null;
  // Task #1574 — siste audit-rad (hvem gjorde sist hva).
  lastAudit?: AuditEntry | null;
}

interface CommunicationLogRow {
  id: string;
  channel: string;
  type: string;
  recipientAddress: string;
  subject: string | null;
  textContent: string | null;
  status: string;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}

interface SurveyResponseRow {
  id: string;
  surveyId: string;
  starScores: Record<string, number>;
  freeText: Record<string, string>;
  choices: Record<string, unknown>;
  aiSentiment: string | null;
  aiBucket: string | null;
  completedAt: string;
  invitationId: string | null;
}

interface OfferDetail {
  row: QueueRow;
  offer: {
    id: string;
    offerType: "image" | "video" | "interview";
    rewardOre: number;
    customerEmail: string | null;
    customerPhone: string | null;
    surveyId: string;
  } | null;
  subject: Record<string, unknown> | null;
  audit: AuditEntry[];
  // Task #858 — kun satt for support_followup-rader.
  response: SurveyResponseRow | null;
  survey: { id: string; title?: string } | null;
  invitation: { customerEmail: string | null; customerName: string | null; customerPhone: string | null } | null;
  questionLabels: Record<string, string> | null;
  communications: CommunicationLogRow[];
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
  return j as T;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

// Task #1574 — kort tids-format for badge-en på rad-en (kun klokkeslett
// for samme dag, ellers dato + tid).
function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" });
}

// Task #1574 — kort norsk-tekst for siste audit-rad pr. listerad. Eks:
// "Kvalitet hakket av Anne · 14:22", "Anne godkjente · 14:22".
function describeLastAudit(a: AuditEntry): string {
  const who = a.actorName ?? "ukjent";
  const time = formatShortTime(a.createdAt);
  if (a.action === "check" && a.fieldLabel) {
    return `${a.fieldLabel} hakket av ${who} · ${time}`;
  }
  if (a.action === "uncheck" && a.fieldLabel) {
    return `${a.fieldLabel} fjernet av ${who} · ${time}`;
  }
  return `${who} ${a.actionLabel} · ${time}`;
}

function isOverSla(row: QueueRow): boolean {
  return row.status === "pending" && new Date(row.slaDueAt).getTime() < Date.now();
}

function ageDays(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000));
}

type Tab = "image" | "video" | "interview" | "support";
const TAB_LABELS: Record<Tab, string> = {
  image: "Bilder",
  video: "Videoer",
  interview: "Intervju-kandidater",
  support: "Negativ-svar (support)",
};

export default function GodkjenningsKo(): JSX.Element {
  // Task #885 — la deep-links åpne riktig fane og forhåndsvelge en rad
  // (admin_notifications fra SLA-overvåkeren peker direkte til
  // `?tab=support&id=<queueId>`). Vi leser URL-en kun ved init for å
  // beholde brukerens manuelle fane- og rad-bytter etterpå.
  const [location] = useLocation();
  const initialQuery = useMemo(() => {
    const sp = new URLSearchParams(location.split("?")[1] ?? "");
    const rawTab = sp.get("tab");
    const tab: Tab = rawTab === "image" || rawTab === "video" || rawTab === "interview" || rawTab === "support"
      ? rawTab
      : "image";
    const id = sp.get("id");
    return { tab, id };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [statusFilter, setStatusFilter] = useState<"pending" | "approved" | "rejected">("pending");
  // Task #1603 — assignee-filter for support-fanen.
  const [assigneeFilter, setAssigneeFilter] = useState<"all" | "unassigned" | "me">("all");
  const [tab, setTab] = useState<Tab>(initialQuery.tab);
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [overSla, setOverSla] = useState(0);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [supportResolutions, setSupportResolutions] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(initialQuery.id);
  const [detail, setDetail] = useState<OfferDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("kvalitet_for_lav");
  const [rejectComment, setRejectComment] = useState("");

  // Task #858 — state for svar-panel og lukkings-skjema (support-fanen).
  // Task #884 — `replyChannel` velger e-post (mal eller fritekst) eller SMS
  // (alltid fritekst) som leveringskanal for svaret.
  const [replyChannel, setReplyChannel] = useState<"email" | "sms">("email");
  const [replyMode, setReplyMode] = useState<"template" | "freeform">("template");
  const [replyTemplate, setReplyTemplate] = useState("survey_followup_negative");
  const [replyFirstName, setReplyFirstName] = useState("");
  const [replySupportPhone, setReplySupportPhone] = useState("");
  const [replySupportEmail, setReplySupportEmail] = useState("");
  const [replySubject, setReplySubject] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replySmsBody, setReplySmsBody] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyMessage, setReplyMessage] = useState<string | null>(null);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolveReason, setResolveReason] = useState("issue_resolved");
  const [resolveComment, setResolveComment] = useState("");

  // Task #1574 — popover-state for «full audit-historikk» pr. listerad.
  // Hentes lazily første gang en rad hovers, og caches pr. queueId.
  const [hoverAuditId, setHoverAuditId] = useState<string | null>(null);
  const [auditCache, setAuditCache] = useState<Record<string, AuditEntry[]>>({});
  const [auditLoading, setAuditLoading] = useState<Record<string, boolean>>({});

  // Task #1574 — bust audit-popover-cachen når listen reloades
  // (mutasjoner bumper `version`), ellers blir popover-en stale.
  useEffect(() => {
    setAuditCache({});
  }, [version]);

  async function ensureAuditLoaded(queueId: string) {
    if (auditCache[queueId] || auditLoading[queueId]) return;
    setAuditLoading((m) => ({ ...m, [queueId]: true }));
    try {
      const d = await api<{ entries: AuditEntry[] }>(
        `/api/admin/survey-approval-queue/${queueId}/audit`,
      );
      setAuditCache((m) => ({ ...m, [queueId]: d.entries }));
    } catch {
      // svelg — popover viser tom-state
      setAuditCache((m) => ({ ...m, [queueId]: [] }));
    } finally {
      setAuditLoading((m) => ({ ...m, [queueId]: false }));
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ status: statusFilter, tab });
    if (tab === "support" && assigneeFilter !== "all") {
      params.set("assignee", assigneeFilter);
    }
    api<{
      rows: QueueRow[];
      overSla: number;
      reasons: Record<string, string>;
      supportResolutions?: Record<string, string>;
    }>(`/api/admin/survey-approval-queue?${params.toString()}`)
      .then((d) => {
        if (cancelled) return;
        setRows(d.rows);
        setOverSla(d.overSla);
        if (d.reasons) setReasons(d.reasons);
        if (d.supportResolutions) setSupportResolutions(d.supportResolutions);
        if (d.rows.length > 0 && !selectedId) setSelectedId(d.rows[0].id);
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [statusFilter, tab, version, assigneeFilter]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let cancelled = false;
    setReplyMessage(null);
    api<OfferDetail>(`/api/admin/survey-approval-queue/${selectedId}`)
      .then((d) => {
        if (cancelled) return;
        setDetail(d);
        // Forhåndsfyll mottaker-navnet i mal-variabler hvis mulig.
        const inv = d.invitation;
        if (inv?.customerName) {
          const first = inv.customerName.split(/\s+/)[0] ?? "";
          setReplyFirstName(first);
        } else {
          setReplyFirstName("");
        }
      })
      .catch((e) => !cancelled && setError(String(e)));
    return () => { cancelled = true; };
  }, [selectedId, version]);

  const oldestOverdue = useMemo(() => {
    const overdue = rows.filter(isOverSla);
    if (overdue.length === 0) return 0;
    return Math.max(...overdue.map((r) => ageDays(r.createdAt)));
  }, [rows]);

  async function toggle(field: "quality" | "representable" | "relevant", value: boolean) {
    if (!detail) return;
    try {
      await api(`/api/admin/survey-approval-queue/${detail.row.id}/check`, {
        method: "POST",
        body: JSON.stringify({ field, value }),
      });
      setVersion((v) => v + 1);
    } catch (e) {
      setError(String(e));
    }
  }

  async function approve() {
    if (!detail) return;
    try {
      await api(`/api/admin/survey-approval-queue/${detail.row.id}/approve`, { method: "POST", body: "{}" });
      setVersion((v) => v + 1);
    } catch (e) { setError(String(e)); }
  }

  async function submitReject() {
    if (!detail) return;
    try {
      await api(`/api/admin/survey-approval-queue/${detail.row.id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: rejectReason, comment: rejectComment || undefined }),
      });
      setRejectOpen(false);
      setRejectComment("");
      setVersion((v) => v + 1);
    } catch (e) { setError(String(e)); }
  }

  async function setInterviewStatus(status: "contacted" | "scheduled" | "completed" | "declined") {
    if (!detail) return;
    try {
      await api(`/api/admin/survey-approval-queue/${detail.row.id}/interview-status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      setVersion((v) => v + 1);
    } catch (e) { setError(String(e)); }
  }

  // Task #858 — send svar til kunden (mal eller fritekst).
  // Task #884 — utvidet med SMS som alternativ kanal (alltid fritekst).
  async function submitReply() {
    if (!detail) return;
    setReplyBusy(true);
    setReplyMessage(null);
    try {
      let body: Record<string, unknown>;
      if (replyChannel === "sms") {
        body = {
          channel: "sms",
          bodyOverride: replySmsBody,
        };
      } else if (replyMode === "freeform") {
        body = {
          channel: "email",
          templateType: "support_freeform_reply",
          variables: { firstName: replyFirstName },
          subjectOverride: replySubject,
          bodyOverride: replyBody,
        };
      } else {
        body = {
          channel: "email",
          templateType: replyTemplate,
          variables: {
            firstName: replyFirstName,
            supportPhone: replySupportPhone,
            supportEmail: replySupportEmail,
          },
        };
      }
      const res = await api<{
        ok: boolean;
        sentOk: boolean;
        channel?: "email" | "sms";
        recipientEmail?: string;
        recipientPhone?: string;
        error?: string | null;
      }>(
        `/api/admin/survey-approval-queue/${detail.row.id}/reply`,
        { method: "POST", body: JSON.stringify(body) },
      );
      const channel = res.channel ?? replyChannel;
      const recipient = channel === "sms" ? res.recipientPhone : res.recipientEmail;
      const channelLabel = channel === "sms" ? "SMS" : "E-post";
      setReplyMessage(
        res.sentOk
          ? t("godkjenningsKo:channelLabelSendtTilRecipientKunden", { channelLabel: channelLabel, recipient__kunden: recipient ?? "kunden" })
          : `Logget i utboks — ${channelLabel.toLowerCase()}-utsending feilet${res.error ? ` (${res.error})` : ""} for ${recipient ?? "kunden"}.`,
      );
      setReplySubject("");
      setReplyBody("");
      setReplySmsBody("");
      setVersion((v) => v + 1);
    } catch (e) { setError(String(e)); }
    finally { setReplyBusy(false); }
  }

  // Task #858 — lukk support-saken med valgt årsak.
  async function submitResolve() {
    if (!detail) return;
    try {
      await api(`/api/admin/survey-approval-queue/${detail.row.id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ reason: resolveReason, comment: resolveComment || undefined }),
      });
      setResolveOpen(false);
      setResolveComment("");
      setVersion((v) => v + 1);
    } catch (e) { setError(String(e)); }
  }

  const allChecked = !!detail && detail.row.checkQuality && detail.row.checkRepresentable && detail.row.checkRelevant;

  return (
    <NerveShell title={t("godkjenningsKo:undersoekelserGodkjenningsKoe")} subtitle="Survey-tilbud — UGC + intervju + negativ-svar" accent={ACCENT} nav={markedNav("godkjennings-ko")}>
      <HubTabs activeId="godkjennings-ko" tabs={UNDERSOKELSER_HUB_TABS} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, marginBottom: 16 }}>
        <KpiCard label={t("godkjenningsKo:iKoePending")} value={String(rows.filter((r) => r.status === "pending").length)} accent={ACCENT} />
        <KpiCard label="Over SLA (>7 d)" value={String(overSla)} accent={ACCENT} tone={overSla > 0 ? "warn" : "ok"} />
        <KpiCard label="Eldste forsinkelse" value={oldestOverdue > 0 ? `${oldestOverdue} d` : "—"} accent={ACCENT} />
      </div>

      <div style={{ display: "flex", gap: 4, marginBottom: 0, borderBottom: "1px solid #e5e7eb" }}>
        {(["image", "video", "interview", "support"] as const).map((t) => (
          <button key={t}
            type="button"
            data-testid={`tab-${t}`}
            onClick={() => { setTab(t); setSelectedId(null); }}
            style={{
              padding: "10px 18px",
              border: "none",
              borderBottom: tab === t ? "3px solid #db2777" : "3px solid transparent",
              background: "transparent",
              fontWeight: tab === t ? 600 : 400,
              cursor: "pointer",
            }}>
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, margin: "12px 0", flexWrap: "wrap" }}>
        {(["pending", "approved", "rejected"] as const).map((s) => (
          <button key={s}
            type="button"
            data-testid={`button-filter-status-${s}`}
            onClick={() => setStatusFilter(s)}
            style={{ padding: "6px 12px", border: statusFilter === s ? "2px solid #111" : "1px solid #ccc", background: statusFilter === s ? "#fce7f3" : "white", borderRadius: 4 }}>
            {s === "pending" ? "Venter" : s === "approved" ? (tab === "support" ? t("godkjenningsKo:loest") : "Godkjent") : "Avvist"}
          </button>
        ))}
        {/* Task #1603 — assignee-filter, kun for support-fanen. */}
        {tab === "support" && (
          <>
            <span style={{ width: 1, background: "#e5e7eb", margin: "0 4px" }} />
            {([
              { id: "all", label: t("godkjenningsKo:alle") },
              { id: "unassigned", label: "Ikke tatt" },
              { id: "me", label: "Tatt av meg" },
            ] as const).map((f) => (
              <button key={f.id}
                type="button"
                data-testid={`button-filter-assignee-${f.id}`}
                onClick={() => setAssigneeFilter(f.id)}
                style={{ padding: "6px 12px", border: assigneeFilter === f.id ? "2px solid #111" : "1px solid #ccc", background: assigneeFilter === f.id ? "#dbeafe" : "white", borderRadius: 4 }}>
                {f.label}
              </button>
            ))}
          </>
        )}
      </div>

      {error && <div style={{ color: "crimson", marginBottom: 12 }} data-testid="text-error">{error}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: 16 }}>
        <Card title={t("godkjenningsKo:koeen", { rowslength: rows.length })}>
          {loading && <p>Laster …</p>}
          {!loading && rows.length === 0 && <p>{t("godkjenningsKo:ingenElementerIDenneKoeen")}</p>}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 600, overflowY: "auto" }}>
            {rows.map((r) => (
              <div
                key={r.id}
                style={{ position: "relative" }}
                onMouseEnter={() => { setHoverAuditId(r.id); void ensureAuditLoaded(r.id); }}
                onMouseLeave={() => setHoverAuditId((cur) => (cur === r.id ? null : cur))}
              >
              <button
                type="button"
                data-testid={`row-queue-${r.id}`}
                onClick={() => setSelectedId(r.id)}
                onFocus={() => { setHoverAuditId(r.id); void ensureAuditLoaded(r.id); }}
                style={{
                  textAlign: "left",
                  padding: 10,
                  border: selectedId === r.id ? "2px solid #db2777" : "1px solid #e5e7eb",
                  background: "white",
                  borderRadius: 6,
                  cursor: "pointer",
                  width: "100%",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{r.kind === "ugc" ? "UGC" : r.kind === "interview" ? "Intervju" : "Negativ-svar"}</strong>
                  {isOverSla(r) ? (
                    <StatusPill tone="crit">SLA brutt</StatusPill>
                  ) : r.status === "pending" ? (
                    <StatusPill tone="info">Venter</StatusPill>
                  ) : r.status === "approved" ? (
                    <StatusPill tone="ok">{r.kind === "support_followup" ? t("godkjenningsKo:loest") : "Godkjent"}</StatusPill>
                  ) : (
                    <StatusPill tone="neutral">Avvist</StatusPill>
                  )}
                </div>
                <div style={{ fontSize: "0.78rem", color: "#666", marginTop: 4 }}>
                  {ageDays(r.createdAt)} d gammel · SLA {formatDate(r.slaDueAt)}
                </div>
                {/* Task #1388 — vis hvem som tok saken (klikket SLA-mailen)
                    eller om eskalering er sendt. Kun for support-fanen.
                    Task #1603 — i tillegg: manuell "Tildel meg"-ack fra
                    Kunde-Hub speiles til acknowledged*-feltene og vises
                    her som primær "Tatt av"-badge med tidspunkt. */}
                {r.kind === "support_followup" && (r.acknowledgedAt || r.assignee || r.escalatedAt || r.firstOpenedAt) && (
                  <div style={{ fontSize: "0.74rem", color: "#444", marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap" }} data-testid={`row-engagement-${r.id}`}>
                    {r.acknowledgedAt && (
                      <span style={{ background: "#dcfce7", color: "#166534", padding: "1px 6px", borderRadius: 3 }} data-testid={`badge-ack-${r.id}`}>
                        Tatt av {r.acknowledgedByName ?? r.acknowledgedBy ?? "agent"} · {formatDate(r.acknowledgedAt)}
                      </span>
                    )}
                    {!r.acknowledgedAt && r.assignee && (
                      <span style={{ background: "#dbeafe", color: "#1e40af", padding: "1px 6px", borderRadius: 3 }} data-testid={`badge-assignee-${r.id}`}>
                        Tatt av {r.assignee}
                      </span>
                    )}
                    {!r.acknowledgedAt && !r.assignee && r.firstOpenedAt && (
                      <span style={{ background: "#fef3c7", color: "#92400e", padding: "1px 6px", borderRadius: 3 }} data-testid={`badge-opened-${r.id}`}>
                        {t("godkjenningsKo:aapnetIkkeKlikket")}
                      </span>
                    )}
                    {r.escalatedAt && (
                      <span style={{ background: "#fee2e2", color: "#991b1b", padding: "1px 6px", borderRadius: 3 }} data-testid={`badge-escalated-${r.id}`}>
                        Eskalert
                      </span>
                    )}
                  </div>
                )}
                {/* Task #1574 — siste audit-rad: viser hvem som sist
                    hektet av sjekklisten / approvet / rejected. */}
                {r.lastAudit && (
                  <div
                    style={{ fontSize: "0.74rem", color: "#475569", marginTop: 4, fontStyle: "italic" }}
                    data-testid={`text-last-audit-${r.id}`}
                  >
                    {describeLastAudit(r.lastAudit)}
                  </div>
                )}
              </button>
              {/* Task #1574 — hover-popover med full audit-historikk
                  for denne kø-raden. */}
              {hoverAuditId === r.id && (
                <div
                  data-testid={`popover-audit-${r.id}`}
                  style={{
                    position: "absolute",
                    top: "100%",
                    left: 0,
                    right: 0,
                    marginTop: 4,
                    zIndex: 20,
                    background: "white",
                    border: "1px solid #cbd5e1",
                    borderRadius: 6,
                    padding: 10,
                    boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
                    fontSize: "0.78rem",
                    color: "#0f172a",
                    maxHeight: 260,
                    overflowY: "auto",
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Aktivitets-logg</div>
                  {auditLoading[r.id] && <div>Laster …</div>}
                  {!auditLoading[r.id] && (auditCache[r.id]?.length ?? 0) === 0 && (
                    <div style={{ color: "#64748b" }}>{t("godkjenningsKo:ingenOppfoeringerEnnaa")}</div>
                  )}
                  {(auditCache[r.id] ?? []).map((a) => (
                    <div
                      key={a.id}
                      style={{ borderTop: "1px solid #f1f5f9", padding: "4px 0" }}
                      data-testid={`popover-audit-entry-${a.id}`}
                    >
                      <div>
                        <strong>{a.actorName ?? "ukjent"}</strong>{" "}
                        {a.fieldLabel && (a.action === "check" || a.action === "uncheck")
                          ? (a.action === "check" ? `hakket «${a.fieldLabel}»` : t("godkjenningsKo:fjernetHakPaaAfieldlabel", { afieldLabel: a.fieldLabel }))
                          : a.actionLabel}
                      </div>
                      <div style={{ color: "#64748b" }}>{formatDate(a.createdAt)}</div>
                    </div>
                  ))}
                </div>
              )}
              </div>
            ))}
          </div>
        </Card>

        <Card title="Detaljer">
          {!detail && <p>{t("godkjenningsKo:velgEtElementFraKoeen")}</p>}
          {detail && (
            <div data-testid="panel-detail">
              <div style={{ marginBottom: 12, fontSize: "0.85rem", color: "#666" }}>
                {detail.row.kind === "support_followup" ? (
                  <>
                    <div>Type: <strong>Negativ-svar (support_followup)</strong></div>
                    {detail.invitation?.customerEmail && (
                      <div data-testid="text-support-recipient">Kunde: {detail.invitation.customerEmail}</div>
                    )}
                    {detail.survey?.title && <div>{t("godkjenningsKo:undersoekelse")}: {detail.survey.title}</div>}
                    {detail.response?.aiSentiment && (
                      <div>AI-sentiment: <strong>{detail.response.aiSentiment}</strong>{detail.response.aiBucket ? ` · ${detail.response.aiBucket}` : ""}</div>
                    )}
                    {detail.response?.completedAt && <div>Svar mottatt: {formatDate(detail.response.completedAt)}</div>}
                  </>
                ) : detail.offer ? (
                  <>
                    <div>Type: <strong>{detail.offer.offerType}</strong></div>
                    {detail.offer.rewardOre > 0 && <div>{t("godkjenningsKo:beloening")}: {Math.round(detail.offer.rewardOre / 100)} kr ({t("godkjenningsKo:gavekort")})</div>}
                    {detail.offer.customerEmail && <div>Kunde: {detail.offer.customerEmail}</div>}
                  </>
                ) : <em>Ingen tilbuds-rad funnet (slettet?)</em>}
              </div>

              {detail.row.kind === "ugc" && detail.subject && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: "0.78rem", color: "#666" }}>
                    Sti: <code>{String((detail.subject as { objectPath?: string }).objectPath ?? "")}</code>
                  </div>
                  {(() => {
                    const s = detail.subject as { objectPath?: string; kind?: string; mimeType?: string; aiPrescreenScore?: number; aiPrescreenLabel?: string };
                    const url = s.objectPath ?? "";
                    if (s.kind === "image") return <img src={url} alt="UGC" style={{ maxWidth: "100%", maxHeight: 320, marginTop: 8, borderRadius: 4 }} data-testid="img-ugc-preview" />;
                    if (s.kind === "video") return <video src={url} controls style={{ maxWidth: "100%", maxHeight: 320, marginTop: 8 }} data-testid="video-ugc-preview" />;
                    return null;
                  })()}
                  {(() => {
                    const s = detail.subject as { aiPrescreenScore?: number; aiPrescreenLabel?: string };
                    if (s.aiPrescreenScore == null) return null;
                    return (
                      <div style={{ marginTop: 8, fontSize: "0.85rem" }} data-testid="text-ai-prescreen">
                        AI-prescreen: <strong>{s.aiPrescreenScore}/100</strong> — {s.aiPrescreenLabel}
                      </div>
                    );
                  })()}
                </div>
              )}

              {detail.row.kind === "interview" && detail.subject && (
                <div style={{ marginBottom: 16, fontSize: "0.9rem" }} data-testid="panel-interview-intent">
                  <div>Kanal: {String((detail.subject as { preferredChannel?: string }).preferredChannel ?? "—")}</div>
                  <div>Tilgjengelighet: {String((detail.subject as { availability?: string }).availability ?? "—")}</div>
                  <div>Notat: {String((detail.subject as { notes?: string }).notes ?? "—")}</div>
                  <div>Status: <strong>{String((detail.subject as { status?: string }).status ?? "new")}</strong></div>
                  <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    {(["contacted", "scheduled", "completed", "declined"] as const).map((s) => (
                      <button key={s}
                        type="button"
                        data-testid={`button-interview-${s}`}
                        onClick={() => setInterviewStatus(s)}
                        style={{ padding: "4px 10px", border: "1px solid #ccc", background: "white", borderRadius: 4 }}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Task #1388 — SLA-mail-engagement-panel. Viser hvem som
                  åpnet/klikket varselmailen og om saken er eskalert.
                  Task #1603 — viser også manuell "Tildel meg"-ack hvis satt. */}
              {detail.row.kind === "support_followup" && (detail.row.acknowledgedAt || detail.row.firstOpenedAt || detail.row.firstClickedAt || detail.row.assignee || detail.row.escalatedAt) && (
                <div
                  style={{ marginBottom: 12, padding: 10, background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 6 }}
                  data-testid="panel-sla-engagement"
                >
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>SLA-mail-status</div>
                  <div style={{ fontSize: "0.85rem", display: "grid", gap: 4 }}>
                    {detail.row.acknowledgedAt && (
                      <div data-testid="text-sla-acknowledged" style={{ color: "#166534" }}>
                        Tatt manuelt: <strong>{detail.row.acknowledgedByName ?? detail.row.acknowledgedBy ?? "agent"}</strong> · {formatDate(detail.row.acknowledgedAt)}
                      </div>
                    )}
                    <div data-testid="text-sla-opened">
                      Åpnet: {detail.row.firstOpenedAt
                        ? <><strong>{detail.row.firstOpenedBy ?? "ukjent mottaker"}</strong> · {formatDate(detail.row.firstOpenedAt)}</>
                        : <em>{t("godkjenningsKo:ingenAapningRegistrert")}</em>}
                    </div>
                    <div data-testid="text-sla-clicked">
                      Klikket CTA: {detail.row.firstClickedAt
                        ? <><strong>{detail.row.firstClickedBy ?? "ukjent mottaker"}</strong> · {formatDate(detail.row.firstClickedAt)}</>
                        : <em>ingen klikk registrert</em>}
                    </div>
                    <div data-testid="text-sla-assignee">
                      Tildelt: {detail.row.assignee
                        ? <strong>{detail.row.assignee}</strong>
                        : <em>{t("godkjenningsKo:ingenFoersteKlikkerOvertarSaken")}</em>}
                    </div>
                    {detail.row.escalatedAt && (
                      <div style={{ color: "#991b1b" }} data-testid="text-sla-escalated">
                        Eskalert: {formatDate(detail.row.escalatedAt)} (re-send + SMS-fallback til support).
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Task #858 — visning av selve survey-svaret + tråden + skjemaer. */}
              {detail.row.kind === "support_followup" && detail.response && (
                <div style={{ marginBottom: 16 }} data-testid="panel-support-followup">
                  <div style={{ marginBottom: 10, padding: 10, background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6 }}>
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>Survey-svar</div>
                    {Object.entries(detail.response.starScores ?? {}).map(([qid, score]) => (
                      <div key={qid} style={{ fontSize: "0.85rem" }} data-testid={`text-star-${qid}`}>
                        <strong>{detail.questionLabels?.[qid] ?? qid}:</strong> {String(score)} ★
                      </div>
                    ))}
                    {Object.entries(detail.response.choices ?? {}).map(([qid, val]) => (
                      <div key={qid} style={{ fontSize: "0.85rem" }} data-testid={`text-choice-${qid}`}>
                        <strong>{detail.questionLabels?.[qid] ?? qid}:</strong> {Array.isArray(val) ? val.join(", ") : String(val)}
                      </div>
                    ))}
                    {Object.entries(detail.response.freeText ?? {}).map(([qid, txt]) => (
                      txt ? (
                        <div key={qid} style={{ marginTop: 6, fontSize: "0.85rem" }} data-testid={`text-freetext-${qid}`}>
                          <strong>{detail.questionLabels?.[qid] ?? qid}:</strong>
                          <div style={{ whiteSpace: "pre-wrap", padding: 6, background: "#fff", border: "1px solid #fde68a", borderRadius: 4, marginTop: 4 }}>{txt}</div>
                        </div>
                      ) : null
                    ))}
                  </div>

                  {detail.communications.length > 0 && (
                    <div style={{ marginBottom: 10, padding: 10, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 6 }}>
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>{t("godkjenningsKo:kommunikasjonsTraad")}</div>
                      <div style={{ maxHeight: 240, overflowY: "auto", fontSize: "0.82rem" }}>
                        {detail.communications.map((c) => {
                          // Task #908 — skill inbound (kunde→oss) fra outbound
                          // (oss→kunde) med pil + farge. Inbound-rader kommer
                          // fra Twilio inbound-webhooken og har metadata.direction
                          // === "inbound"; alt annet behandles som outbound.
                          const direction = (c.metadata as { direction?: string } | null)?.direction;
                          const isInbound = direction === "inbound" || c.type?.includes("_inbound");
                          const arrow = isInbound ? "←" : "→";
                          const dirLabel = isInbound ? "Fra kunde" : "Til kunde";
                          const bg = isInbound ? "#ecfdf5" : "#eff6ff";
                          const border = isInbound ? "#a7f3d0" : "#bfdbfe";
                          const dirColor = isInbound ? "#047857" : "#1d4ed8";
                          return (
                            <div
                              key={c.id}
                              style={{
                                borderBottom: "1px solid #e2e8f0",
                                padding: "8px",
                                marginBottom: 6,
                                background: bg,
                                border: `1px solid ${border}`,
                                borderRadius: 4,
                              }}
                              data-testid={`row-comm-${c.id}`}
                              data-direction={isInbound ? "inbound" : "outbound"}
                            >
                              <div style={{ color: "#475569", display: "flex", gap: 6, alignItems: "center" }}>
                                <span
                                  style={{ color: dirColor, fontWeight: 700 }}
                                  data-testid={`badge-direction-${c.id}`}
                                >
                                  {arrow} {dirLabel}
                                </span>
                                <span>· {formatDate(c.createdAt)} · {c.channel}/{c.type} · <em>{c.status}</em></span>
                              </div>
                              {c.subject && <div><strong>{c.subject}</strong></div>}
                              {c.textContent && <div style={{ whiteSpace: "pre-wrap", color: "#334155", marginTop: 4 }}>{c.textContent}</div>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {detail.row.status === "pending" && (() => {
                    // Task #884 — finn telefon-mottaker (invitasjon → offer
                    // som backup) og deaktiver SMS-knappen hvis ingen finnes.
                    const recipientPhone =
                      detail.invitation?.customerPhone ?? detail.offer?.customerPhone ?? null;
                    const recipientEmail =
                      detail.invitation?.customerEmail ?? detail.offer?.customerEmail ?? null;
                    const smsDisabled = !recipientPhone;
                    const sendDisabled =
                      replyBusy ||
                      (replyChannel === "sms" && (smsDisabled || !replySmsBody.trim())) ||
                      (replyChannel === "email" && replyMode === "freeform" && (!replySubject || !replyBody));
                    return (
                    <div style={{ marginBottom: 12, padding: 12, background: "#eef2ff", border: "1px solid #c7d2fe", borderRadius: 6 }} data-testid="panel-support-reply">
                      <div style={{ fontWeight: 600, marginBottom: 8 }}>Send svar til kunden</div>

                      {/* Task #884 — kanal-velger: e-post eller SMS. */}
                      <div style={{ display: "flex", gap: 12, marginBottom: 10 }}>
                        <label style={{ fontSize: "0.85rem" }}>
                          <input type="radio" data-testid="radio-channel-email"
                            checked={replyChannel === "email"}
                            onChange={() => setReplyChannel("email")} /> E-post {recipientEmail ? `(${recipientEmail})` : "(mangler)"}
                        </label>
                        <label style={{ fontSize: "0.85rem", color: smsDisabled ? "#94a3b8" : undefined }}>
                          <input type="radio" data-testid="radio-channel-sms"
                            checked={replyChannel === "sms"}
                            disabled={smsDisabled}
                            onChange={() => setReplyChannel("sms")} /> SMS {recipientPhone ? `(${recipientPhone})` : "(mangler telefonnummer)"}
                        </label>
                      </div>

                      {replyChannel === "email" && (
                        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                          <label style={{ fontSize: "0.85rem" }}>
                            <input type="radio" data-testid="radio-reply-template" checked={replyMode === "template"} onChange={() => setReplyMode("template")} /> Mal
                          </label>
                          <label style={{ fontSize: "0.85rem" }}>
                            <input type="radio" data-testid="radio-reply-freeform" checked={replyMode === "freeform"} onChange={() => setReplyMode("freeform")} /> Fritekst
                          </label>
                        </div>
                      )}

                      {replyChannel === "sms" ? (
                        <>
                          <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 4 }}>SMS-melding</label>
                          <textarea data-testid="textarea-reply-sms" value={replySmsBody}
                            onChange={(e) => setReplySmsBody(e.target.value)} rows={4}
                            placeholder="Skriv en kort SMS — husk at lange meldinger deles i flere segmenter."
                            style={{ width: "100%", padding: 6, marginBottom: 4, border: "1px solid #ccc", borderRadius: 4 }} />
                          <div style={{ fontSize: "0.75rem", color: "#475569", marginBottom: 8 }} data-testid="text-sms-counter">
                            {replySmsBody.length} tegn · ca. {Math.max(1, Math.ceil(replySmsBody.length / 160))} segment(er)
                          </div>
                        </>
                      ) : replyMode === "template" ? (
                        <>
                          <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 4 }}>Mal-type</label>
                          <select data-testid="select-template-type" value={replyTemplate}
                            onChange={(e) => setReplyTemplate(e.target.value)}
                            style={{ width: "100%", padding: 6, marginBottom: 8, border: "1px solid #ccc", borderRadius: 4 }}>
                            <option value="survey_followup_negative">{t("godkjenningsKo:surveyFollowupNegativeStandardOppfoelgin")}</option>
                            <option value="survey_thank_you_satisfaction">survey_thank_you_satisfaction — Takk for tilbakemelding</option>
                            <option value="portal_alert">portal_alert — Generelt portal-varsel</option>
                          </select>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                            <div>
                              <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 4 }}>Fornavn</label>
                              <input type="text" data-testid="input-first-name" value={replyFirstName}
                                onChange={(e) => setReplyFirstName(e.target.value)}
                                style={{ width: "100%", padding: 6, marginBottom: 8, border: "1px solid #ccc", borderRadius: 4 }} />
                            </div>
                            <div>
                              <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 4 }}>Support-telefon</label>
                              <input type="text" data-testid="input-support-phone" value={replySupportPhone}
                                onChange={(e) => setReplySupportPhone(e.target.value)}
                                style={{ width: "100%", padding: 6, marginBottom: 8, border: "1px solid #ccc", borderRadius: 4 }} />
                            </div>
                          </div>
                          <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 4 }}>Support-e-post</label>
                          <input type="text" data-testid="input-support-email" value={replySupportEmail}
                            onChange={(e) => setReplySupportEmail(e.target.value)}
                            style={{ width: "100%", padding: 6, marginBottom: 8, border: "1px solid #ccc", borderRadius: 4 }} />
                        </>
                      ) : (
                        <>
                          <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 4 }}>Emnefelt</label>
                          <input type="text" data-testid="input-reply-subject" value={replySubject}
                            onChange={(e) => setReplySubject(e.target.value)}
                            style={{ width: "100%", padding: 6, marginBottom: 8, border: "1px solid #ccc", borderRadius: 4 }} />
                          <label style={{ display: "block", fontSize: "0.8rem", marginBottom: 4 }}>Melding</label>
                          <textarea data-testid="textarea-reply-body" value={replyBody}
                            onChange={(e) => setReplyBody(e.target.value)} rows={6}
                            style={{ width: "100%", padding: 6, marginBottom: 8, border: "1px solid #ccc", borderRadius: 4 }} />
                        </>
                      )}

                      <button type="button" data-testid="button-send-reply" onClick={submitReply}
                        disabled={sendDisabled}
                        style={{ padding: "8px 16px", background: sendDisabled ? "#a3a3a3" : "#1d4ed8", color: "white", border: "none", borderRadius: 4 }}>
                        {replyBusy ? "Sender …" : replyChannel === "sms" ? "Send SMS" : "Send svar"}
                      </button>
                      {replyMessage && (
                        <div style={{ marginTop: 8, fontSize: "0.85rem", color: "#1d4ed8" }} data-testid="text-reply-status">
                          {replyMessage}
                        </div>
                      )}
                    </div>
                    );
                  })()}

                  {detail.row.status === "pending" && (
                    <div style={{ padding: 12, background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 6 }}>
                      {!resolveOpen ? (
                        <button type="button" data-testid="button-open-resolve" onClick={() => setResolveOpen(true)}
                          style={{ padding: "8px 16px", background: "#15803d", color: "white", border: "none", borderRadius: 4 }}>
                          {t("godkjenningsKo:markerSomLoest")}
                        </button>
                      ) : (
                        <div data-testid="panel-resolve-form">
                          <div style={{ fontWeight: 600, marginBottom: 6 }}>{t("godkjenningsKo:velgLukkingsAarsak")}</div>
                          <select data-testid="select-resolve-reason" value={resolveReason}
                            onChange={(e) => setResolveReason(e.target.value)}
                            style={{ width: "100%", padding: 6, marginBottom: 8 }}>
                            {Object.entries(supportResolutions).map(([k, label]) => (
                              <option key={k} value={k}>{label}</option>
                            ))}
                          </select>
                          <textarea data-testid="textarea-resolve-comment" value={resolveComment}
                            onChange={(e) => setResolveComment(e.target.value)}
                            placeholder="Valgfri intern kommentar" rows={3}
                            style={{ width: "100%", padding: 6, marginBottom: 8 }} />
                          <div style={{ display: "flex", gap: 8 }}>
                            <button type="button" data-testid="button-resolve-confirm" onClick={submitResolve}
                              style={{ padding: "6px 14px", background: "#15803d", color: "white", border: "none", borderRadius: 4 }}>
                              Lukk saken
                            </button>
                            <button type="button" data-testid="button-resolve-cancel" onClick={() => setResolveOpen(false)}
                              style={{ padding: "6px 14px", background: "white", border: "1px solid #ccc", borderRadius: 4 }}>
                              {t("godkjenningsKo:avbryt")}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* UGC + intervju: 3-checklist + approve/reject. Skjules for support_followup. */}
              {detail.row.kind !== "support_followup" && detail.row.status === "pending" && (
                <div style={{ marginBottom: 16, padding: 12, background: "#fafafa", borderRadius: 6 }}>
                  <div style={{ fontWeight: 600, marginBottom: 8 }}>{t("godkjenningsKo:sjekklisteAlle3MaaVaere")}</div>
                  {([
                    { field: "quality", label: "Kvalitet (lyd/lys/skarphet)", value: detail.row.checkQuality },
                    { field: "representable", label: "Representerbart (egnet offentlig bruk)", value: detail.row.checkRepresentable },
                    { field: "relevant", label: "Relevant for tema", value: detail.row.checkRelevant },
                  ] as const).map((c) => (
                    <label key={c.field} style={{ display: "block", marginBottom: 6 }}>
                      <input
                        type="checkbox"
                        data-testid={`checkbox-${c.field}`}
                        checked={c.value}
                        onChange={(e) => toggle(c.field, e.target.checked)}
                      />{" "}
                      {c.label}
                    </label>
                  ))}
                  <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                    <button
                      type="button"
                      data-testid="button-approve"
                      onClick={approve}
                      disabled={!allChecked}
                      style={{ padding: "8px 16px", background: allChecked ? "#15803d" : "#a3a3a3", color: "white", border: "none", borderRadius: 4 }}
                    >
                      Godkjenn
                    </button>
                    <button
                      type="button"
                      data-testid="button-reject"
                      onClick={() => setRejectOpen(true)}
                      style={{ padding: "8px 16px", background: "white", border: "1px solid #b91c1c", color: "#b91c1c", borderRadius: 4 }}
                    >
                      Avvis
                    </button>
                  </div>
                  {rejectOpen && (
                    <div style={{ marginTop: 12, padding: 12, border: "1px solid #fecaca", borderRadius: 6, background: "#fff" }} data-testid="panel-reject-form">
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>{t("godkjenningsKo:velgBegrunnelse")}</div>
                      <select
                        data-testid="select-reject-reason"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        style={{ width: "100%", padding: 6, marginBottom: 8 }}
                      >
                        {Object.entries(reasons).map(([k, label]) => (
                          <option key={k} value={k}>{label}</option>
                        ))}
                      </select>
                      <textarea
                        data-testid="textarea-reject-comment"
                        value={rejectComment}
                        onChange={(e) => setRejectComment(e.target.value)}
                        placeholder="Valgfri kommentar (sendes til kunden)"
                        rows={3}
                        style={{ width: "100%", padding: 6, marginBottom: 8 }}
                      />
                      <div style={{ display: "flex", gap: 8 }}>
                        <button type="button" data-testid="button-reject-confirm" onClick={submitReject}
                          style={{ padding: "6px 14px", background: "#b91c1c", color: "white", border: "none", borderRadius: 4 }}>
                          {t("godkjenningsKo:bekreftAvvisning")}
                        </button>
                        <button type="button" data-testid="button-reject-cancel" onClick={() => setRejectOpen(false)}
                          style={{ padding: "6px 14px", background: "white", border: "1px solid #ccc", borderRadius: 4 }}>
                          {t("godkjenningsKo:avbryt")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {detail.row.status === "approved" && detail.row.issuedGiftCardId && (
                <div style={{ padding: 12, background: "#dcfce7", borderRadius: 6, marginBottom: 12 }} data-testid="text-approval-result">
                  Godkjent {formatDate(detail.row.decidedAt)} — gavekort utstedt: <code>{detail.row.issuedGiftCardId}</code>
                </div>
              )}
              {detail.row.status === "approved" && detail.row.kind === "support_followup" && (
                <div style={{ padding: 12, background: "#dcfce7", borderRadius: 6, marginBottom: 12 }} data-testid="text-resolve-result">
                  Lukket {formatDate(detail.row.decidedAt)}{detail.row.rejectionReason ? ` — ${detail.row.rejectionReason}` : ""}
                </div>
              )}
              {detail.row.status === "rejected" && detail.row.rejectionReason && (
                <div style={{ padding: 12, background: "#fee2e2", borderRadius: 6, marginBottom: 12 }}>
                  Avvist: {detail.row.rejectionReason}
                </div>
              )}

              <div style={{ marginTop: 16 }}>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>Aktivitet</div>
                <div style={{ maxHeight: 200, overflowY: "auto", fontSize: "0.8rem", color: "#444" }}>
                  {detail.audit.length === 0 && <div>{t("godkjenningsKo:ingenOppfoeringerEnnaa")}</div>}
                  {detail.audit.map((a) => (
                    <div key={a.id} style={{ borderBottom: "1px solid #f3f4f6", padding: "4px 0" }} data-testid={`audit-entry-${a.id}`}>
                      {formatDate(a.createdAt)} — <strong>{a.actorName ?? "ukjent"}</strong>{" "}
                      {a.fieldLabel && (a.action === "check" || a.action === "uncheck")
                        ? (a.action === "check" ? `hakket «${a.fieldLabel}»` : t("godkjenningsKo:fjernetHakPaaAfieldlabel", { afieldLabel: a.fieldLabel }))
                        : a.actionLabel}
                      {Object.keys(a.details ?? {}).filter((k) => k !== "field").length > 0 && (
                        <span style={{ color: "#888" }}> · {JSON.stringify(
                          Object.fromEntries(Object.entries(a.details).filter(([k]) => k !== "field")),
                        )}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
