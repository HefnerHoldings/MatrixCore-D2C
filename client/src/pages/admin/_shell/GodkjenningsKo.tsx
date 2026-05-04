// Admin-godkjennings-kø for survey-tilbud (UGC + intervju).
// Liste til venstre, detalj til høyre. 3-checkbox-checklist må være satt
// før approve aktiveres. SLA-brytere (>7 dager) markeres som "SLA brutt".

import { useEffect, useMemo, useState } from "react";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill, markedNav, type NerveAccent } from "./_shell";

const ACCENT: NerveAccent = ACCENTS.pink ?? Object.values(ACCENTS)[0];

interface QueueRow {
  id: string;
  offerId: string;
  frontId: string;
  kind: "ugc" | "interview";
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
  audit: Array<{ id: string; action: string; createdAt: string; details: Record<string, unknown>; actorName: string | null }>;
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

function isOverSla(row: QueueRow): boolean {
  return row.status === "pending" && new Date(row.slaDueAt).getTime() < Date.now();
}

function ageDays(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000));
}

type Tab = "image" | "video" | "interview";
const TAB_LABELS: Record<Tab, string> = { image: "Bilder", video: "Videoer", interview: "Intervju-kandidater" };

export default function GodkjenningsKo(): JSX.Element {
  const [statusFilter, setStatusFilter] = useState<"pending" | "approved" | "rejected">("pending");
  const [tab, setTab] = useState<Tab>("image");
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [overSla, setOverSla] = useState(0);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OfferDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("kvalitet_for_lav");
  const [rejectComment, setRejectComment] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ status: statusFilter, tab });
    api<{ rows: QueueRow[]; overSla: number; reasons: Record<string, string> }>(`/api/admin/survey-approval-queue?${params.toString()}`)
      .then((d) => {
        if (cancelled) return;
        setRows(d.rows);
        setOverSla(d.overSla);
        if (d.reasons) setReasons(d.reasons);
        if (d.rows.length > 0 && !selectedId) setSelectedId(d.rows[0].id);
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [statusFilter, tab, version]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let cancelled = false;
    api<OfferDetail>(`/api/admin/survey-approval-queue/${selectedId}`)
      .then((d) => !cancelled && setDetail(d))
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

  const allChecked = !!detail && detail.row.checkQuality && detail.row.checkRepresentable && detail.row.checkRelevant;

  return (
    <NerveShell title="Godkjennings-kø" subtitle="Survey-tilbud — UGC + intervju" accent={ACCENT} nav={markedNav("godkjennings-ko")}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, marginBottom: 16 }}>
        <KpiCard label="I kø (pending)" value={String(rows.filter((r) => r.status === "pending").length)} accent={ACCENT} />
        <KpiCard label="Over SLA (>7 d)" value={String(overSla)} accent={ACCENT} tone={overSla > 0 ? "warn" : "ok"} />
        <KpiCard label="Eldste forsinkelse" value={oldestOverdue > 0 ? `${oldestOverdue} d` : "—"} accent={ACCENT} />
      </div>

      <div style={{ display: "flex", gap: 4, marginBottom: 0, borderBottom: "1px solid #e5e7eb" }}>
        {(["image", "video", "interview"] as const).map((t) => (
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
            {s === "pending" ? "Venter" : s === "approved" ? "Godkjent" : "Avvist"}
          </button>
        ))}
      </div>

      {error && <div style={{ color: "crimson", marginBottom: 12 }} data-testid="text-error">{error}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: 16 }}>
        <Card title={`Køen (${rows.length})`}>
          {loading && <p>Laster …</p>}
          {!loading && rows.length === 0 && <p>Ingen elementer i denne køen.</p>}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 600, overflowY: "auto" }}>
            {rows.map((r) => (
              <button
                key={r.id}
                type="button"
                data-testid={`row-queue-${r.id}`}
                onClick={() => setSelectedId(r.id)}
                style={{
                  textAlign: "left",
                  padding: 10,
                  border: selectedId === r.id ? "2px solid #db2777" : "1px solid #e5e7eb",
                  background: "white",
                  borderRadius: 6,
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{r.kind === "ugc" ? "UGC" : "Intervju"}</strong>
                  {isOverSla(r) ? (
                    <StatusPill tone="crit">SLA brutt</StatusPill>
                  ) : r.status === "pending" ? (
                    <StatusPill tone="info">Venter</StatusPill>
                  ) : r.status === "approved" ? (
                    <StatusPill tone="ok">Godkjent</StatusPill>
                  ) : (
                    <StatusPill tone="neutral">Avvist</StatusPill>
                  )}
                </div>
                <div style={{ fontSize: "0.78rem", color: "#666", marginTop: 4 }}>
                  {ageDays(r.createdAt)} d gammel · SLA {formatDate(r.slaDueAt)}
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card title="Detaljer">
          {!detail && <p>Velg et element fra køen.</p>}
          {detail && (
            <div data-testid="panel-detail">
              <div style={{ marginBottom: 12, fontSize: "0.85rem", color: "#666" }}>
                {detail.offer ? (
                  <>
                    <div>Type: <strong>{detail.offer.offerType}</strong></div>
                    {detail.offer.rewardOre > 0 && <div>Belønning: {Math.round(detail.offer.rewardOre / 100)} kr (gavekort)</div>}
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

              {detail.row.status === "pending" && (
                <div style={{ marginBottom: 16, padding: 12, background: "#fafafa", borderRadius: 6 }}>
                  <div style={{ fontWeight: 600, marginBottom: 8 }}>Sjekkliste — alle 3 må være krysset</div>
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
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>Velg begrunnelse</div>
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
                          Bekreft avvisning
                        </button>
                        <button type="button" data-testid="button-reject-cancel" onClick={() => setRejectOpen(false)}
                          style={{ padding: "6px 14px", background: "white", border: "1px solid #ccc", borderRadius: 4 }}>
                          Avbryt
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
              {detail.row.status === "rejected" && detail.row.rejectionReason && (
                <div style={{ padding: 12, background: "#fee2e2", borderRadius: 6, marginBottom: 12 }}>
                  Avvist: {detail.row.rejectionReason}
                </div>
              )}

              <div style={{ marginTop: 16 }}>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>Aktivitet</div>
                <div style={{ maxHeight: 200, overflowY: "auto", fontSize: "0.8rem", color: "#444" }}>
                  {detail.audit.length === 0 && <div>Ingen oppføringer ennå.</div>}
                  {detail.audit.map((a) => (
                    <div key={a.id} style={{ borderBottom: "1px solid #f3f4f6", padding: "4px 0" }}>
                      {formatDate(a.createdAt)} — <strong>{a.action}</strong>
                      {a.actorName ? ` (${a.actorName})` : ""}
                      {Object.keys(a.details ?? {}).length > 0 && (
                        <span style={{ color: "#888" }}> · {JSON.stringify(a.details)}</span>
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
