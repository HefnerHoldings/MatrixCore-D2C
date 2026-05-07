// Drift-konsoll → Status & hendelser. Driver det offentlige /status-bildet:
// admin definerer komponenter (web, ordre, betaling, mail …) og åpner
// hendelser med oppdaterings-tråd. Når en hendelse løses settes
// komponentene tilbake til operational automatisk på serveren.
import { useMemo, useState } from "react";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

interface ComponentRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  currentStatus: string;
  sortOrder: number;
  isActive: boolean;
}

interface IncidentUpdateRow {
  id: string;
  incidentId: string;
  status: string;
  message: string;
  postedBy: string | null;
  postedAt: string;
}

interface IncidentRow {
  id: string;
  title: string;
  status: string;
  severity: string;
  componentKeys: string[] | null;
  affectedFronts: string[] | null;
  body: string | null;
  startedAt: string;
  resolvedAt: string | null;
  updates: IncidentUpdateRow[];
}

const STATUS_LABEL: Record<string, string> = {
  operational: "OK",
  degraded: "Treghet",
  partial: "Delvis nede",
  major: "Nede",
};

const STATUS_TONE: Record<string, "ok" | "warn" | "crit" | "neutral"> = {
  operational: "ok",
  degraded: "warn",
  partial: "crit",
  major: "crit",
};

const INCIDENT_STATUS_LABEL: Record<string, string> = {
  investigating: t("statusIncidenter:undersoeker"),
  identified: "Identifisert",
  monitoring: "Monitorerer",
  resolved: t("statusIncidenter:loest"),
};

const SEVERITY_LABEL: Record<string, string> = {
  minor: "Mindre",
  major: "Stor",
  critical: "Kritisk",
  maintenance: "Vedlikehold",
};

export default function StatusIncidenter() {
  const qc = useQueryClient();
  const componentsQ = useQuery({
    queryKey: ["/api/admin/status/components"],
    queryFn: () => fetchJson<{ rows: ComponentRow[] }>("/api/admin/status/components"),
  });
  const incidentsQ = useQuery({
    queryKey: ["/api/admin/status/incidents"],
    queryFn: () => fetchJson<{ rows: IncidentRow[] }>("/api/admin/status/incidents"),
  });

  const components = componentsQ.data?.rows ?? [];
  const incidents = incidentsQ.data?.rows ?? [];

  const [openComp, setOpenComp] = useState(false);
  const [openInc, setOpenInc] = useState(false);
  const [updateFor, setUpdateFor] = useState<IncidentRow | null>(null);

  const activeIncidents = useMemo(() => incidents.filter((i) => i.status !== "resolved"), [incidents]);
  const recent = useMemo(() => incidents.filter((i) => i.status === "resolved").slice(0, 10), [incidents]);

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Status & hendelser"]}
      pageTitle="Status & hendelser"
      pageSubtitle={t("statusIncidenter:holdDenOffentligeStatusSiden")}
      nav={matrixcoreNav("status-incidenter")}
      accent={accent}
      activeHub="matrixcore"
      headerActions={
        <div className="flex gap-2">
          <button onClick={() => setOpenComp(true)} className="text-sm bg-white border border-slate-200 px-3 py-1.5 rounded-md hover:bg-slate-50" data-testid="btn-ny-komponent">+ Komponent</button>
          <button onClick={() => setOpenInc(true)} className="text-sm bg-slate-900 text-white px-3 py-1.5 rounded-md hover:bg-slate-700" data-testid="btn-ny-hendelse">+ Ny hendelse</button>
          <a href="/status" target="_blank" rel="noreferrer" className="text-sm bg-amber-600 text-white px-3 py-1.5 rounded-md hover:bg-amber-700" data-testid="link-public-status">{t("statusIncidenter:aapneStatus")}</a>
        </div>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title="Komponent-status" className="col-span-7" subtitle={t("statusIncidenter:sisteStatusPerSystemEndringer")}>
          {componentsQ.isLoading && <div className="text-sm text-slate-500">Laster …</div>}
          {!componentsQ.isLoading && components.length === 0 && (
            <AdminEmptyState />
          )}
          <div className="space-y-1.5">
            {components.map((c) => (
              <div key={c.id} className="flex items-center justify-between border border-slate-200 rounded-md px-3 py-2" data-testid={`row-comp-${c.key}`}>
                <div>
                  <div className="text-sm font-semibold text-slate-900">{c.name}</div>
                  <div className="text-[11px] text-slate-500">{c.description ?? c.key}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill tone={STATUS_TONE[c.currentStatus] ?? "neutral"}>{STATUS_LABEL[c.currentStatus] ?? c.currentStatus}</StatusPill>
                  <ComponentStatusButton id={c.id} current={c.currentStatus} />
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Aktive hendelser" className="col-span-5" subtitle={t("statusIncidenter:paagaarNaaKlikkPaaEn")}>
          {activeIncidents.length === 0 && (
            <AdminEmptyState />
          )}
          <div className="space-y-2">
            {activeIncidents.map((i) => (
              <button
                key={i.id}
                onClick={() => setUpdateFor(i)}
                className="w-full text-left border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50"
                data-testid={`btn-active-${i.id}`}
              >
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-900">{i.title}</div>
                  <StatusPill tone={i.severity === "critical" ? "crit" : i.severity === "major" ? "warn" : "info"}>{SEVERITY_LABEL[i.severity]}</StatusPill>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{INCIDENT_STATUS_LABEL[i.status]} · startet {new Date(i.startedAt).toLocaleString("nb-NO")}</div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      <div className="mt-5">
        <Card title={t("statusIncidenter:siste10LoesteHendelser")} subtitle={t("statusIncidenter:visesIHistorikkenPaaDen")}>
          {recent.length === 0 && <div className="text-sm text-slate-500" data-testid="text-no-recent">{t("statusIncidenter:ingenHistorikkAaVise")}</div>}
          <div className="divide-y divide-slate-100">
            {recent.map((i) => (
              <div key={i.id} className="py-2.5 flex items-center justify-between" data-testid={`row-recent-${i.id}`}>
                <div>
                  <div className="text-sm font-medium text-slate-900">{i.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {t("statusIncidenter:loest")} {i.resolvedAt ? new Date(i.resolvedAt).toLocaleString("nb-NO") : "—"}
                    {" · "}{i.componentKeys?.join(", ") ?? "—"}
                  </div>
                </div>
                <StatusPill tone="ok">{t("statusIncidenter:loest")}</StatusPill>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {openComp && <ComponentModal onClose={() => { setOpenComp(false); qc.invalidateQueries({ queryKey: ["/api/admin/status/components"] }); }} />}
      {openInc && <IncidentModal components={components} onClose={() => { setOpenInc(false); qc.invalidateQueries({ queryKey: ["/api/admin/status/incidents"] }); }} />}
      {updateFor && <IncidentDetailModal incident={updateFor} onClose={() => { setUpdateFor(null); qc.invalidateQueries({ queryKey: ["/api/admin/status/incidents"] }); qc.invalidateQueries({ queryKey: ["/api/admin/status/components"] }); }} />}
    </NerveShell>
  );
}

function ComponentStatusButton({ id, current }: { id: string; current: string }) {
  const qc = useQueryClient();
  const mut = useMutation({
    mutationFn: async (status: string) => {
      const res = await apiRequest("PATCH", `/api/admin/status/components/${id}`, { currentStatus: status });
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/status/components"] }),
  });
  return (
    <select
      value={current}
      onChange={(e) => mut.mutate(e.target.value)}
      className="text-[11px] border border-slate-200 rounded px-2 py-1"
      data-testid={`select-comp-status-${id}`}
    >
      <option value="operational">OK</option>
      <option value="degraded">Treghet</option>
      <option value="partial">Delvis nede</option>
      <option value="major">Nede</option>
    </select>
  );
}

function ComponentModal({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/status/components", { key, name, description: description || null, sortOrder, isActive: true });
      return res.json();
    },
    onSuccess: () => onClose(),
    onError: (e: Error) => setError(e.message),
  });
  return (
    <ModalShell title="Ny komponent" onClose={onClose} testId="modal-comp">
      <Field label={t("statusIncidenter:noekkelKortUnik")}><input value={key} onChange={(e) => setKey(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2 font-mono" data-testid="input-comp-key" /></Field>
      <Field label="Navn (vises offentlig)"><input value={name} onChange={(e) => setName(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-comp-name" /></Field>
      <Field label="Beskrivelse"><input value={description} onChange={(e) => setDescription(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-comp-desc" /></Field>
      <Field label="Sortering"><input type="number" value={sortOrder} onChange={(e) => setSortOrder(parseInt(e.target.value, 10) || 0)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-comp-sort" /></Field>
      {error && <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-3 py-2">{error}</div>}
      <ModalFooter onClose={onClose} onSave={() => mut.mutate()} isSaving={mut.isPending} disabled={!key || !name} />
    </ModalShell>
  );
}

function IncidentModal({ components, onClose }: { components: ComponentRow[]; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [severity, setSeverity] = useState("minor");
  const [status, setStatus] = useState("investigating");
  const [selectedComps, setSelectedComps] = useState<Set<string>>(new Set());
  const [firstMessage, setFirstMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => {
      const body0 = {
        title,
        body: body || null,
        severity,
        status,
        componentKeys: Array.from(selectedComps),
        affectedFronts: [],
        firstMessage: firstMessage ||  t("statusIncidenter:hendelsenErAapnetStatus", { status: status }),
        componentStatus: severity === "critical" ? "major" : "degraded",
      };
      const res = await apiRequest("POST", "/api/admin/status/incidents", body0);
      return res.json();
    },
    onSuccess: () => onClose(),
    onError: (e: Error) => setError(e.message),
  });
  const toggleComp = (key: string) => {
    const next = new Set(selectedComps);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelectedComps(next);
  };
  return (
    <ModalShell title="Ny hendelse" onClose={onClose} testId="modal-inc" wide>
      <Field label="Tittel (kort, vises offentlig)"><input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-inc-title" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Alvorlighet">
          <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="select-inc-severity">
            <option value="minor">Mindre</option>
            <option value="major">Stor</option>
            <option value="critical">Kritisk</option>
            <option value="maintenance">Vedlikehold</option>
          </select>
        </Field>
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="select-inc-status">
            <option value="investigating">{t("statusIncidenter:undersoeker")}</option>
            <option value="identified">Identifisert</option>
            <option value="monitoring">Monitorerer</option>
          </select>
        </Field>
      </div>
      <Field label={t("statusIncidenter:paavirkedeKomponenter")}>
        <div className="flex flex-wrap gap-1.5">
          {components.length === 0 && <div className="text-[12px] text-slate-500">{t("statusIncidenter:ingenKomponenterDefinertEnnaa")}</div>}
          {components.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => toggleComp(c.key)}
              className={`text-[11px] px-2 py-1 rounded border ${selectedComps.has(c.key) ? "bg-amber-600 text-white border-amber-600" : "bg-white text-slate-700 border-slate-200"}`}
              data-testid={`chip-comp-${c.key}`}
            >{c.name}</button>
          ))}
        </div>
      </Field>
      <Field label={t("statusIncidenter:detaljerVisesOffentligKortKlar")}><textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-inc-body" /></Field>
      <Field label={t("statusIncidenter:foersteOppdateringVisesITraaden")}><input value={firstMessage} onChange={(e) => setFirstMessage(e.target.value)} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-inc-first" /></Field>
      {error && <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-3 py-2">{error}</div>}
      <ModalFooter onClose={onClose} onSave={() => mut.mutate()} isSaving={mut.isPending} disabled={!title} />
    </ModalShell>
  );
}

function IncidentDetailModal({ incident, onClose }: { incident: IncidentRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState(incident.status);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const updateMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/admin/status/incidents/${incident.id}/updates`, { status, message });
      return res.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/admin/status/incidents"] }); setMessage(""); },
    onError: (e: Error) => setError(e.message),
  });
  const resolveMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", `/api/admin/status/incidents/${incident.id}`, { status: "resolved" });
      return res.json();
    },
    onSuccess: () => onClose(),
    onError: (e: Error) => setError(e.message),
  });
  return (
    <ModalShell title={incident.title} onClose={onClose} testId={`modal-inc-detail-${incident.id}`} wide>
      <div className="text-[12px] text-slate-500">
        Startet {new Date(incident.startedAt).toLocaleString("nb-NO")} · {SEVERITY_LABEL[incident.severity]} · komponenter: {incident.componentKeys?.join(", ") ?? "—"}
      </div>
      {incident.body && <div className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-2">{incident.body}</div>}
      <div>
        <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("statusIncidenter:traad")}</div>
        <div className="space-y-2 max-h-64 overflow-auto">
          {incident.updates.map((u) => (
            <div key={u.id} className="border border-slate-200 rounded px-3 py-2" data-testid={`update-${u.id}`}>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>{INCIDENT_STATUS_LABEL[u.status]}</span>
                <span>{new Date(u.postedAt).toLocaleString("nb-NO")}</span>
              </div>
              <div className="text-sm text-slate-800 mt-1">{u.message}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-slate-200 pt-3 space-y-2">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">Legg til oppdatering</div>
        <div className="grid grid-cols-3 gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="text-sm border border-slate-200 rounded px-3 py-2" data-testid="select-update-status">
            <option value="investigating">{t("statusIncidenter:undersoeker")}</option>
            <option value="identified">Identifisert</option>
            <option value="monitoring">Monitorerer</option>
            <option value="resolved">{t("statusIncidenter:loest")}</option>
          </select>
          <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("statusIncidenter:hvaSkjerNaa")} className="col-span-2 text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-update-message" />
        </div>
        {error && <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded px-3 py-2">{error}</div>}
        <div className="flex justify-between">
          <button onClick={() => resolveMut.mutate()} disabled={resolveMut.isPending} className="text-sm bg-emerald-600 text-white px-3 py-1.5 rounded hover:bg-emerald-700 disabled:opacity-50" data-testid="btn-resolve">{resolveMut.isPending ? t("statusIncidenter:loeser") : t("statusIncidenter:markerSomLoest")}</button>
          <button onClick={() => updateMut.mutate()} disabled={!message || updateMut.isPending} className="text-sm bg-amber-600 text-white px-3 py-1.5 rounded hover:bg-amber-700 disabled:opacity-50" data-testid="btn-post-update">{updateMut.isPending ? "Sender …" : "Post oppdatering"}</button>
        </div>
      </div>
    </ModalShell>
  );
}

function ModalShell({ title, onClose, testId, children, wide }: { title: string; onClose: () => void; testId: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6" data-testid={testId}>
      <div className={`bg-white rounded-lg shadow-2xl w-full ${wide ? "max-w-2xl" : "max-w-lg"} border border-slate-200`}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div className="text-base font-semibold text-slate-900">{title}</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-lukk-modal">Lukk</button>
        </div>
        <div className="p-5 space-y-3">{children}</div>
      </div>
    </div>
  );
}

function ModalFooter({ onClose, onSave, isSaving, disabled }: { onClose: () => void; onSave: () => void; isSaving: boolean; disabled: boolean }) {
  return (
    <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 -mx-5 px-5">
      <button onClick={onClose} className="text-sm text-slate-600 px-3 py-1.5 rounded hover:bg-slate-100" data-testid="btn-cancel">{t("statusIncidenter:avbryt")}<//button>
      <button onClick={onSave} disabled={disabled || isSaving} className="text-sm bg-amber-600 text-white px-3 py-1.5 rounded hover:bg-amber-700 disabled:opacity-50" data-testid="btn-save">{isSaving ? t("statusIncidenter:lagrer") : t("statusIncidenter:lagre")}</button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[11px] tracking-wider text-slate-500 uppercase">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
