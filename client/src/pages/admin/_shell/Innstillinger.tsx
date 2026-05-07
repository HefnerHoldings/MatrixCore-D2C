import { useEffect, useMemo, useState } from "react";
import { NerveShell, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "./_states";
import { apiRequest } from "@/lib/queryClient";
import { InviterMedlemModal } from "./InviterMedlemModal";
import {
  formatDateNb,
  formatRelative,
  useAdminApiKeys,
  useAdminSites,
  useAdminUsers,
  useAuditLogs,
  useAutopilotDashboard,
  useContentAutoFillSettings,
  useContentAutoFillToday,
  useOrgSettings,
  useSiteSettings,
  useSystemStats,
  useUpdateSiteSettingsMutation,
  useUpdateSupportRecipientsMutation,
  type AdminApiKeyRow,
  type AdminUser,
  type ContentAutoFillSettingsDto,
  type SupportRecipient,
} from "@/hooks/useAdminApi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SiteSettings } from "@/hooks/useAdminApi";

const accent = ACCENTS.cyan;

const initials = (name: string | null | undefined) => {
  if (!name) return "?";
  return name.split(/\s+/).map((p) => p[0] ?? "").slice(0, 2).join("").toUpperCase();
};

const ROLE_TONE: Record<string, "info" | "warn" | "ok" | "neutral"> = {
  superadmin: "warn",
  admin: "warn",
  editor: "info",
  analyst: "ok",
  viewer: "neutral",
};

const ROLE_LABEL: Record<string, string> = {
  superadmin: "Superadmin",
  admin: "Admin",
  editor: "Redaktør",
  analyst: "Analytiker",
  viewer: "Lese",
};

const PALETTE = ["#0891B2", "#7C3AED", "#DB2777", "#059669", "#F59E0B", "#3B82F6"];
const colorFor = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
};

const PLATFORM_MODE_OPTIONS: Array<{ value: "woo_only" | "hybrid" | "standalone"; label: string; desc: string }> = [
  { value: "woo_only",   label: "WooCommerce-only", desc: "Legacy. Woo er sannhets-kilden." },
  { value: "hybrid",     label: "Hybrid",           desc: "Woo + Matrixcore side om side." },
  { value: "standalone", label: "Standalone",       desc: "Full Matrixcore. Woo er av." },
];

function PlatformModeBryter() {
  const [mode, setMode] = useState<"woo_only" | "hybrid" | "standalone" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/setup/health", { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.platformMode) setMode(data.platformMode);
        else if (!cancelled) setMode("hybrid");
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const save = async (next: "woo_only" | "hybrid" | "standalone") => {
    setSaving(true); setError(null);
    try {
      await apiRequest("PATCH", "/api/admin/system-settings", { platform_mode: { mode: next } });
      setMode(next);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Plattform-modus" subtitle="Styrer hvordan baksiden snakker med WooCommerce" className="col-span-12"
      action={savedAt && <span className="text-[11px] text-emerald-600">Lagret</span>}
    >
      <div className="grid grid-cols-3 gap-3">
        {PLATFORM_MODE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            disabled={saving}
            onClick={() => save(opt.value)}
            className={`text-left rounded-lg border p-4 transition disabled:opacity-50 ${
              mode === opt.value
                ? "border-cyan-400 bg-cyan-50"
                : "border-slate-200 hover:border-cyan-300 bg-white"
            }`}
            data-testid={`btn-platform-mode-${opt.value}`}
          >
            <div className="flex items-center gap-2">
              <div className="text-sm font-semibold text-slate-800">{opt.label}</div>
              {mode === opt.value && <StatusPill tone="ok">Aktiv</StatusPill>}
            </div>
            <div className="text-[12px] text-slate-500 mt-1">{opt.desc}</div>
            <div className="text-[11px] text-slate-400 mt-2 font-mono">{opt.value}</div>
          </button>
        ))}
      </div>
      {error && <div className="text-[12px] text-red-600 mt-2" data-testid="text-platform-error">{error}</div>}
      {mode === null && <div className="text-[12px] text-slate-500 mt-2">Laster …</div>}
    </Card>
  );
}

function AutoFyllAiKoCard() {
  const settingsQ = useContentAutoFillSettings();
  const todayQ = useContentAutoFillToday();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<ContentAutoFillSettingsDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (settingsQ.data && draft === null) setDraft(settingsQ.data);
  }, [settingsQ.data, draft]);

  const save = async (patch: Partial<ContentAutoFillSettingsDto>) => {
    setSaving(true); setError(null);
    try {
      const updated = await apiRequest("PATCH", "/api/admin/content/autofill/settings", patch);
      const json = (await updated.json()) as ContentAutoFillSettingsDto;
      setDraft(json);
      setSavedAt(Date.now());
      void qc.invalidateQueries({ queryKey: ["/api/admin/content/autofill/settings"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (settingsQ.isLoading || !draft) {
    return (
      <Card title="Auto-fyll AI-kø" subtitle="SEO-radar + cluster-gap → AI-genereringskø" className="col-span-12">
        <div className="text-[12px] text-slate-500">Laster …</div>
      </Card>
    );
  }
  if (settingsQ.error) {
    return (
      <Card title="Auto-fyll AI-kø" subtitle="SEO-radar + cluster-gap → AI-genereringskø" className="col-span-12">
        <div className="text-[12px] text-red-600">Kunne ikke laste innstillinger</div>
      </Card>
    );
  }

  const sources = draft.sourcesEnabled || {};

  return (
    <Card
      title="Auto-fyll AI-kø"
      subtitle="Holder AI-genereringskøen full ved å trekke neste emner fra SEO-radar, cluster-gap og sesong-radar"
      className="col-span-12"
      action={
        <div className="flex items-center gap-2">
          {todayQ.data && (
            <span className="text-[11px] text-slate-500" data-testid="text-autofill-today-count">
              Auto-fylt i dag: <span className="font-semibold text-slate-700">{todayQ.data.count}</span>
            </span>
          )}
          {savedAt && <span className="text-[11px] text-emerald-600">Lagret</span>}
        </div>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        {draft.budget && !draft.budget.ok && (
          <div
            className="col-span-12 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-800"
            data-testid="warn-autofill-budget-exhausted"
          >
            <strong>Auto-fyll deaktivert:</strong> Månedsbudsjett brukt opp ({draft.budget.spentNok.toLocaleString("nb-NO")} / {draft.budget.capNok.toLocaleString("nb-NO")} NOK).
            Auto-fyll-jobben pauses inntil neste måned eller budsjettet økes. Eksisterende kø fortsetter å bli generert.
          </div>
        )}
        {draft.budget && draft.budget.ok && draft.budget.remainingNok < draft.budget.capNok * 0.1 && (
          <div
            className="col-span-12 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[12px] text-amber-700"
            data-testid="warn-autofill-budget-low"
          >
            Budsjett snart oppbrukt: kun {draft.budget.remainingNok.toLocaleString("nb-NO")} NOK igjen av {draft.budget.capNok.toLocaleString("nb-NO")} NOK.
          </div>
        )}
        {/* Master-bryter */}
        <div className="col-span-12 flex items-center justify-between rounded-lg border border-slate-200 p-3">
          <div>
            <div className="text-sm font-semibold text-slate-800">Master-bryter</div>
            <div className="text-[12px] text-slate-500">Skru av for å pause all auto-fyll. Eksisterende kø fortsetter å bli generert.</div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => save({ enabled: !draft.enabled })}
            className={`text-[11px] px-3 py-1.5 rounded-md border ${draft.enabled ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}
            data-testid="btn-autofill-toggle"
          >
            {draft.enabled ? "● PÅ" : "○ AV"}
          </button>
        </div>

        {/* Tall-konfig */}
        <div className="col-span-4">
          <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor="autofill-threshold">Terskel (kø + utkast)</label>
          <input
            id="autofill-threshold"
            type="number" min={1} max={50}
            value={draft.threshold}
            onChange={(e) => setDraft({ ...draft, threshold: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
            onBlur={() => settingsQ.data && draft.threshold !== settingsQ.data.threshold && save({ threshold: draft.threshold })}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
            data-testid="input-autofill-threshold"
          />
          <div className="text-[11px] text-slate-400 mt-1">Kjør auto-fyll når kø + utkast &lt; terskel.</div>
        </div>
        <div className="col-span-4">
          <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor="autofill-daily-cap">Daglig cap</label>
          <input
            id="autofill-daily-cap"
            type="number" min={1} max={50}
            value={draft.dailyCap}
            onChange={(e) => setDraft({ ...draft, dailyCap: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
            onBlur={() => settingsQ.data && draft.dailyCap !== settingsQ.data.dailyCap && save({ dailyCap: draft.dailyCap })}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
            data-testid="input-autofill-daily-cap"
          />
          <div className="text-[11px] text-slate-400 mt-1">Maks antall auto-fylte emner per dag.</div>
        </div>
        <div className="col-span-4">
          <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor="autofill-budget">Månedsbudsjett (NOK)</label>
          <input
            id="autofill-budget"
            type="number" min={0} max={1_000_000} step={100}
            value={draft.monthlyBudgetNok}
            onChange={(e) => setDraft({ ...draft, monthlyBudgetNok: Math.max(0, Math.min(1_000_000, Number(e.target.value) || 0)) })}
            onBlur={() => settingsQ.data && draft.monthlyBudgetNok !== settingsQ.data.monthlyBudgetNok && save({ monthlyBudgetNok: draft.monthlyBudgetNok })}
            className="mt-1 w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
            data-testid="input-autofill-budget"
          />
          <div className="text-[11px] text-slate-400 mt-1">Auto-fyll stopper når månedsforbruk når denne grensen.</div>
        </div>

        {/* Kilder */}
        <div className="col-span-12">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Aktive kilder</div>
          <div className="grid grid-cols-3 gap-2">
            {([
              { key: "seoGap", label: "SEO-radar (tema-hull)", desc: "Kategorier med svak dekning eller lav trafikk" },
              { key: "clusterGap", label: "Cluster-gap", desc: "Pillar-klynger som mangler spokes (<3)" },
              { key: "seasonal", label: "Sesong-radar", desc: "Friske ubrukte godkjente nøkkelord" },
            ] as const).map((opt) => {
              const on = (sources as Record<string, boolean | undefined>)[opt.key] !== false;
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={saving}
                  onClick={() => save({ sourcesEnabled: { ...sources, [opt.key]: !on } })}
                  className={`text-left rounded-lg border p-3 transition disabled:opacity-50 ${on ? "border-cyan-400 bg-cyan-50" : "border-slate-200 bg-white"}`}
                  data-testid={`btn-autofill-source-${opt.key}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-slate-800">{opt.label}</div>
                    <StatusPill tone={on ? "ok" : "neutral"}>{on ? "Aktiv" : "Av"}</StatusPill>
                  </div>
                  <div className="text-[12px] text-slate-500 mt-1">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {error && <div className="col-span-12 text-[12px] text-red-600" data-testid="text-autofill-error">{error}</div>}
      </div>
    </Card>
  );
}

type EnvironmentsResponse = { environments: { key: "prod" | "staging" | "dev"; host: string | null }[] };

function MiljoerCard() {
  const settingsQ = useSiteSettings();
  const envQ = useQuery<EnvironmentsResponse>({
    queryKey: ["/api/admin/environments"],
    queryFn: async () => {
      const res = await fetch("/api/admin/environments", { credentials: "include" });
      if (!res.ok) throw new Error(`environments: ${res.status}`);
      return (await res.json()) as EnvironmentsResponse;
    },
  });
  const updateMut = useUpdateSiteSettingsMutation();
  const [draft, setDraft] = useState<{ envProdHost: string; envStagingHost: string; envDevHost: string } | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settingsQ.data && draft === null) {
      setDraft({
        envProdHost: settingsQ.data.envProdHost ?? "",
        envStagingHost: settingsQ.data.envStagingHost ?? "",
        envDevHost: settingsQ.data.envDevHost ?? "",
      });
    }
  }, [settingsQ.data, draft]);

  const effectiveByKey = useMemo(() => {
    const map = new Map<"prod" | "staging" | "dev", string | null>();
    for (const e of envQ.data?.environments ?? []) map.set(e.key, e.host);
    return map;
  }, [envQ.data]);

  const fields: Array<{ key: "envProdHost" | "envStagingHost" | "envDevHost"; envKey: "prod" | "staging" | "dev"; label: string; placeholder: string; tone: string }> = [
    { key: "envProdHost",    envKey: "prod",    label: "Produksjon (PROD)", placeholder: "f.eks. royaltan.no",        tone: "emerald" },
    { key: "envStagingHost", envKey: "staging", label: "Staging",            placeholder: "f.eks. staging.royaltan.no", tone: "amber" },
    { key: "envDevHost",     envKey: "dev",     label: "Utvikling (DEV)",    placeholder: "f.eks. dev.royaltan.no",     tone: "cyan" },
  ];

  const dirty = !!(settingsQ.data && draft && (
    (settingsQ.data.envProdHost ?? "") !== draft.envProdHost ||
    (settingsQ.data.envStagingHost ?? "") !== draft.envStagingHost ||
    (settingsQ.data.envDevHost ?? "") !== draft.envDevHost
  ));

  const save = async () => {
    if (!draft) return;
    setError(null);
    try {
      await updateMut.mutateAsync({
        envProdHost: draft.envProdHost.trim() || null,
        envStagingHost: draft.envStagingHost.trim() || null,
        envDevHost: draft.envDevHost.trim() || null,
      } as Partial<SiteSettings>);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Card
      title="Miljøer"
      subtitle="Verts-navn for PROD / STAGING / DEV som brukes i miljø-velgeren i topbaren"
      className="col-span-12"
      action={
        <div className="flex items-center gap-2">
          {savedAt && !dirty && <span className="text-[11px] text-emerald-600" data-testid="text-envs-saved">Lagret</span>}
          <button
            type="button"
            disabled={!dirty || updateMut.isPending}
            onClick={save}
            className={`text-[11px] px-3 py-1.5 rounded-md border ${dirty ? "bg-cyan-600 text-white border-cyan-600 hover:bg-cyan-700" : "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"}`}
            data-testid="btn-save-environments"
          >
            {updateMut.isPending ? "Lagrer …" : "Lagre miljøer"}
          </button>
        </div>
      }
    >
      {settingsQ.isLoading || !draft ? (
        <div className="text-[12px] text-slate-500">Laster …</div>
      ) : (
        <div className="grid grid-cols-3 gap-3">
          {fields.map((f) => {
            const effective = effectiveByKey.get(f.envKey);
            const overrideSet = (draft[f.key] ?? "").trim().length > 0;
            return (
              <div key={f.key} className="rounded-lg border border-slate-200 p-3 bg-white">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase" htmlFor={`input-${f.key}`}>{f.label}</label>
                  <StatusPill tone={overrideSet ? "info" : "neutral"}>
                    {overrideSet ? "Overstyrt" : "Runtime"}
                  </StatusPill>
                </div>
                <input
                  id={`input-${f.key}`}
                  type="text"
                  value={draft[f.key]}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                  placeholder={f.placeholder}
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5 font-mono"
                  data-testid={`input-${f.key}`}
                />
                <div className="text-[11px] text-slate-500 mt-1.5" data-testid={`text-effective-${f.envKey}`}>
                  Aktivt: <span className="font-mono text-slate-700">{effective ?? "ikke konfigurert"}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="text-[11px] text-slate-500 mt-3">
        Tom verdi nullstiller overstyringen og lar runtime-fallback (REPLIT_DOMAINS / REPLIT_DEV_DOMAIN) ta over.
      </div>
      {error && <div className="text-[12px] text-red-600 mt-2" data-testid="text-envs-error">{error}</div>}
    </Card>
  );
}

// Task #1387 — Vedlikehold av support-mottakere fra Innstillinger.
// Speilet av "Faktura-mottakere"-mønsteret i FakturaAbo, men forenklet:
// support-listen har bare navn / e-post / på-bryter (ingen type-skille).
// Lagres i `site_settings.supportRecipients` og leses av
// support-followup-SLA-varsleren med env som fallback.
function SupportMottakereCard() {
  const orgQ = useOrgSettings();
  const updateMut = useUpdateSupportRecipientsMutation();
  const [draft, setDraft] = useState<SupportRecipient[] | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (orgQ.data && draft === null) {
      setDraft(orgQ.data.supportRecipients ?? []);
    }
  }, [orgQ.data, draft]);

  const dirty = useMemo(() => {
    if (!orgQ.data || !draft) return false;
    const a = JSON.stringify(orgQ.data.supportRecipients ?? []);
    const b = JSON.stringify(draft);
    return a !== b;
  }, [orgQ.data, draft]);

  const validationError = useMemo(() => {
    if (!draft) return null;
    if (draft.length > 20) return "Maks 20 mottakere";
    for (const r of draft) {
      if (!r.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) {
        return `Ugyldig e-postadresse: ${r.email || "(tom)"}`;
      }
    }
    const lower = draft.map((r) => r.email.trim().toLowerCase());
    const dupe = lower.find((e, i) => lower.indexOf(e) !== i);
    if (dupe) return `Duplikat e-post: ${dupe}`;
    return null;
  }, [draft]);

  const save = async () => {
    if (!draft || validationError) return;
    setError(null);
    try {
      await updateMut.mutateAsync(
        draft.map((r) => ({ name: r.name.trim(), email: r.email.trim(), enabled: r.enabled })),
      );
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const updateRow = (idx: number, patch: Partial<SupportRecipient>) => {
    if (!draft) return;
    setDraft(draft.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRow = (idx: number) => {
    if (!draft) return;
    setDraft(draft.filter((_, i) => i !== idx));
  };

  const addRow = () => {
    setDraft([...(draft ?? []), { name: "", email: "", enabled: true }]);
  };

  return (
    <Card
      title="Support-mottakere"
      subtitle="E-postadresser som får varsel om SLA-brudd på support-svar (negative tilbakemeldinger). Tom liste = bruk SUPPORT_EMAIL/ADMIN_EMAIL."
      className="col-span-12"
      action={
        <div className="flex items-center gap-2">
          {savedAt && !dirty && <span className="text-[11px] text-emerald-600" data-testid="text-support-recipients-saved">Lagret</span>}
          <button
            type="button"
            onClick={addRow}
            className="text-[11px] px-3 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50"
            data-testid="btn-add-support-recipient"
            disabled={(draft?.length ?? 0) >= 20}
          >
            + Legg til mottaker
          </button>
          <button
            type="button"
            disabled={!dirty || !!validationError || updateMut.isPending}
            onClick={save}
            className={`text-[11px] px-3 py-1.5 rounded-md border ${dirty && !validationError ? "bg-cyan-600 text-white border-cyan-600 hover:bg-cyan-700" : "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"}`}
            data-testid="btn-save-support-recipients"
          >
            {updateMut.isPending ? "Lagrer …" : "Lagre"}
          </button>
        </div>
      }
    >
      {orgQ.isLoading || !draft ? (
        <div className="text-[12px] text-slate-500">Laster …</div>
      ) : draft.length === 0 ? (
        <div className="text-[12px] text-slate-500" data-testid="text-no-support-recipients">
          Ingen mottakere lagt til. Varslene faller tilbake på <span className="font-mono">SUPPORT_EMAIL</span> / <span className="font-mono">ADMIN_EMAIL</span>.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {draft.map((r, i) => (
            <div key={i} className="py-2 grid grid-cols-12 gap-3 items-center" data-testid={`row-support-recipient-${i}`}>
              <div className="col-span-3">
                <input
                  type="text"
                  value={r.name}
                  onChange={(e) => updateRow(i, { name: e.target.value })}
                  placeholder="Navn"
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5"
                  data-testid={`input-support-recipient-name-${i}`}
                />
              </div>
              <div className="col-span-6">
                <input
                  type="email"
                  value={r.email}
                  onChange={(e) => updateRow(i, { email: e.target.value })}
                  placeholder="navn@royaltan.no"
                  className="w-full text-sm border border-slate-200 rounded-md px-2 py-1.5 font-mono"
                  data-testid={`input-support-recipient-email-${i}`}
                />
              </div>
              <div className="col-span-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => updateRow(i, { enabled: !r.enabled })}
                  className={`text-[11px] px-2.5 py-1 rounded-md border ${r.enabled ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500 border-slate-200"}`}
                  data-testid={`btn-toggle-support-recipient-${i}`}
                >
                  {r.enabled ? "● Aktiv" : "○ Av"}
                </button>
              </div>
              <div className="col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
                  data-testid={`btn-remove-support-recipient-${i}`}
                >
                  Slett
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {validationError && <div className="text-[12px] text-amber-700 mt-2" data-testid="text-support-recipients-validation">{validationError}</div>}
      {error && <div className="text-[12px] text-red-600 mt-2" data-testid="text-support-recipients-error">{error}</div>}
    </Card>
  );
}

export default function Innstillinger() {
  const settings = useSiteSettings();
  const sites = useAdminSites();
  const users = useAdminUsers();
  const apiKeys = useAdminApiKeys();
  const audit = useAuditLogs({ limit: 1 });
  const sysStats = useSystemStats();
  const autopilot = useAutopilotDashboard();
  const [visInviter, setVisInviter] = useState(false);

  const errorList = [
    settings.error,
    sites.error,
    users.error,
    apiKeys.error,
    audit.error,
    sysStats.error,
    autopilot.error,
  ].filter(Boolean) as Error[];

  const refetchAll = () => {
    settings.refetch();
    sites.refetch();
    users.refetch();
    apiKeys.refetch();
    audit.refetch();
    sysStats.refetch();
    autopilot.refetch();
  };

  const visibleUsers = (users.data ?? []).slice(0, 6);
  const adminCount = (users.data ?? []).filter((u) => u.role === "admin" || u.role === "superadmin").length;

  const quickNav = useMemo(() => [
    {
      slug: "org-profil",
      icon: "⌂",
      label: "Org-profil",
      status: settings.data
        ? `${settings.data.companyName ?? settings.data.siteName ?? "—"}`
        : settings.isLoading ? "Laster …" : "—",
    },
    {
      slug: "domener",
      icon: "◎",
      label: "Domener & lokaler",
      status: sites.data
        ? `${sites.data.length} sider · ${sites.data.filter((s) => s.isActive).length} aktive`
        : sites.isLoading ? "Laster …" : "—",
    },
    {
      slug: "audit-logg",
      icon: "≡",
      label: "Audit-logg",
      status: audit.data
        ? `${audit.data.total} hendelser totalt`
        : audit.isLoading ? "Laster …" : "—",
    },
    {
      slug: "ai-policies",
      icon: "◔",
      label: "AI-policies",
      status: autopilot.data
        ? `Autopilot ${autopilot.data.config.enabled ? "på" : "av"} · ${autopilot.data.totalRunsCount} kjøringer`
        : autopilot.isLoading ? "Laster …" : "—",
    },
    {
      slug: "team-roller",
      icon: "◉",
      label: "Team & roller",
      status: users.data
        ? `${users.data.length} brukere · ${adminCount} admin`
        : users.isLoading ? "Laster …" : "—",
    },
    {
      slug: "sikkerhet",
      icon: "⚙",
      label: "Sikkerhet",
      status: apiKeys.data
        ? `${apiKeys.data.filter((k) => k.isActive).length} aktive nøkler`
        : apiKeys.isLoading ? "Laster …" : "—",
    },
  ], [settings.data, settings.isLoading, sites.data, sites.isLoading, audit.data, audit.isLoading, autopilot.data, autopilot.isLoading, users.data, users.isLoading, adminCount, apiKeys.data, apiKeys.isLoading]);

  const orgFields = settings.data ? [
    { label: "Navn", value: settings.data.companyName ?? settings.data.siteName ?? "—" },
    { label: "Visnings-navn (site)", value: settings.data.siteName ?? "—" },
    { label: "Tagline", value: settings.data.tagline ?? "—" },
    { label: "Hovedkontakt", value: settings.data.contactEmail ?? "—" },
    { label: "Telefon", value: settings.data.contactPhone ?? "—" },
    { label: "Adresse", value: [settings.data.contactAddress, settings.data.contactZipCode, settings.data.contactCity].filter(Boolean).join(", ") || "—" },
  ] : [];

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  const inactiveUsers = (users.data ?? []).filter((u) => !u.active);
  if (inactiveUsers.length > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: "INAKTIVE BRUKERE",
      text: `${inactiveUsers.length} bruker(e) er deaktivert`,
      sub: "Vurder å rydde i kontoer som ikke lenger er i bruk.",
    });
  }
  const oldKeys = (apiKeys.data ?? []).filter((k) => {
    if (!k.createdAt) return false;
    const ageDays = (Date.now() - new Date(k.createdAt).getTime()) / 86_400_000;
    return ageDays > 180 && k.isActive;
  });
  if (oldKeys.length > 0) {
    aiInsights.push({
      tone: "advarsel",
      label: "NØKKEL-ROTASJON",
      text: `${oldKeys.length} API-nøkkel/-ler er eldre enn 180 dager`,
      sub: "Anbefalt rotasjon for å redusere risiko ved kompromittering.",
    });
  }
  if (sysStats.data && sysStats.data.unreadNotifications > 0) {
    aiInsights.push({
      tone: "mulighet",
      label: "ULESTE VARSLER",
      text: `${sysStats.data.unreadNotifications} uleste varsler i systemet`,
      sub: "Gjennomgå i Varsler-innboksen.",
    });
  }

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger"]}
      pageTitle="Innstillinger"
      pageSubtitle="Konfigurer organisasjon, team, modeller og sikkerhet"
      nav={matrixcoreNav("innst")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-cancel">Avbryt</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-save-settings">Lagre endringer</button>
        </>
      }
    >
      {errorList.length > 0 && (
        <ErrorBanner
          title="Kunne ikke laste alle innstillinger"
          detail={errorList.map((e) => describeError(e)).join(" · ")}
          onRetry={refetchAll}
        />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900">Organisasjons-innstillinger</div>
        <div className="text-sm text-slate-500 mt-0.5">Sentrale verdier som gjelder for hele organisasjonen</div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {quickNav.map((q) => (
          <button
            key={q.slug}
            type="button"
            className="text-left rounded-lg border border-slate-200 hover:border-cyan-300 cursor-pointer p-4 bg-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            data-testid={`card-quicknav-${q.slug}`}
          >
            <div className={`w-8 h-8 rounded-full ${accent.soft} ${accent.text} grid place-items-center text-base mb-2`}>{q.icon}</div>
            <div className="text-sm font-semibold text-slate-800">{q.label}</div>
            <div className="text-xs text-slate-500 mt-0.5">{q.status}</div>
          </button>
        ))}
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
        <PlatformModeBryter />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <AutoFyllAiKoCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <MiljoerCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <SupportMottakereCard />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Organisasjon" subtitle="Grunnleggende informasjon" className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-edit-org">Rediger →</button>}
        >
          {settings.isLoading && <LoadingPanel label="Laster organisasjon …" />}
          {settings.error && (
            <ErrorBanner title="Kunne ikke hente org-innstillinger" detail={describeError(settings.error)} onRetry={() => settings.refetch()} />
          )}
          {settings.data && (
            <div className="divide-y divide-slate-100">
              {orgFields.map((f, i) => (
                <div key={i} className="py-3 grid grid-cols-12 gap-3 items-center" data-testid={`field-${i}`}>
                  <div className="col-span-4 text-[11px] tracking-wider text-slate-500 uppercase">{f.label}</div>
                  <div className="col-span-8 text-sm text-slate-800">{f.value}</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Team-medlemmer" subtitle={users.data ? `${users.data.length} brukere · ${visibleUsers.length} vist` : "—"} className="col-span-6"
          action={<button onClick={() => setVisInviter(true)} className={`text-[11px] ${accent.text}`} data-testid="btn-invite-member">+ Inviter →</button>}
        >
          {users.isLoading && <LoadingPanel label="Laster brukere …" />}
          {users.error && (
            <ErrorBanner title="Kunne ikke hente brukere" detail={describeError(users.error)} onRetry={() => users.refetch()} />
          )}
          {users.data && visibleUsers.length === 0 && (
            <AdminEmptyState />
          )}
          {users.data && visibleUsers.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {visibleUsers.map((m: AdminUser) => {
                const display = m.displayName ?? m.username;
                return (
                  <li key={m.id} className="py-3 flex items-center gap-3" data-testid={`member-row-${m.id}`}>
                    <div
                      className="w-9 h-9 rounded-full grid place-items-center text-white text-[12px] font-semibold shrink-0"
                      style={{ background: colorFor(m.username) }}
                      aria-label={display}
                    >
                      {initials(display)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-800 truncate">{display}</div>
                      <div className="text-[11px] text-slate-500 truncate">{m.email}</div>
                    </div>
                    <StatusPill tone={ROLE_TONE[m.role] ?? "neutral"}>{ROLE_LABEL[m.role] ?? m.role}</StatusPill>
                    <div className="text-[11px] text-slate-400 font-mono whitespace-nowrap w-24 text-right">
                      {m.lastLoginAt ? formatRelative(m.lastLoginAt) : "aldri"}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="API-nøkler" subtitle="Aktive integrasjons-nøkler i systemet" className="col-span-12"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-ai-key">+ Legg til nøkkel →</button>}
        >
          {apiKeys.isLoading && <LoadingPanel label="Laster API-nøkler …" />}
          {apiKeys.error && (
            <ErrorBanner title="Kunne ikke hente API-nøkler" detail={describeError(apiKeys.error)} onRetry={() => apiKeys.refetch()} />
          )}
          {apiKeys.data && apiKeys.data.length === 0 && (
            <AdminEmptyState />
          )}
          {apiKeys.data && apiKeys.data.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Navn</th>
                  <th className="text-left">Nøkkel</th>
                  <th className="text-left">Scope</th>
                  <th className="text-left">Lagt til</th>
                  <th className="text-left">Sist brukt</th>
                  <th className="text-left">Status</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {apiKeys.data.map((k: AdminApiKeyRow) => (
                  <tr key={k.id} className="border-b border-slate-50 last:border-0" data-testid={`ai-key-row-${k.id}`}>
                    <td className="py-3 font-medium text-slate-800">{k.name}</td>
                    <td className="font-mono text-[11px] text-slate-500">{k.keyPrefix} ••••</td>
                    <td className="text-[12px] text-slate-600">{(k.permissions ?? []).join(", ") || "—"}</td>
                    <td className="text-[11px] text-slate-500">{formatDateNb(k.createdAt)}</td>
                    <td className="text-[11px] text-slate-500">{k.lastUsedAt ? formatRelative(k.lastUsedAt) : "aldri"}</td>
                    <td>
                      {k.isActive
                        ? <StatusPill tone="ok">Aktiv</StatusPill>
                        : <StatusPill tone="neutral">Inaktiv</StatusPill>}
                    </td>
                    <td className="text-right">
                      <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-rotate-key-${k.id}`}>↻ Roter nøkkel</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      {visInviter && <InviterMedlemModal onClose={() => setVisInviter(false)} />}
    </NerveShell>
  );
}
