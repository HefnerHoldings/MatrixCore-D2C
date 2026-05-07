import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell } from "./_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import {
  useMarketingConnections,
  useSnippets,
  adminModulesApi,
  type SnippetRow,
  type SnippetProvider,
  type SnippetLocation,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

const PROVIDER_OPTIONS: { value: SnippetProvider; label: string; icon: string }[] = [
  { value: "meta",      label: "Meta Pixel",          icon: "M" },
  { value: "ga4",       label: "Google Analytics 4",  icon: "G" },
  { value: "gtm",       label: "Google Tag Manager",  icon: "T" },
  { value: "tiktok",    label: "TikTok Pixel",        icon: "♪" },
  { value: "linkedin",  label: "LinkedIn Insight",    icon: "in" },
  { value: "pinterest", label: "Pinterest Tag",       icon: "P" },
  { value: "snapchat",  label: "Snap Pixel",          icon: "◆" },
  { value: "klaviyo",   label: "Klaviyo Onsite",      icon: "K" },
  { value: "custom",    label: "Egendefinert",        icon: "{}" },
];

const LOCATION_OPTIONS: { value: SnippetLocation; label: string }[] = [
  { value: "head_start", label: "Head — start" },
  { value: "head_end",   label: "Head — end" },
  { value: "body_start", label: "Body — start" },
  { value: "body_end",   label: "Body — end" },
];

function providerInfo(p: string): { label: string; icon: string } {
  return PROVIDER_OPTIONS.find((o) => o.value === p) ?? { label: p, icon: "?" };
}

function locationLabel(l: string): string {
  return LOCATION_OPTIONS.find((o) => o.value === l)?.label ?? l;
}

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function relTime(iso: string): string {
  const d = new Date(iso);
  const diffSec = (Date.now() - d.getTime()) / 1000;
  if (diffSec < 60) return t("sporingsSnippets:naa");
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min siden`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} t siden`;
  return d.toLocaleDateString("nb-NO");
}

interface DrawerState { open: boolean; editing: SnippetRow | null }

function SnippetDrawer({
  state,
  onClose,
  onSaved,
}: {
  state: DrawerState;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = state.editing;
  const [name, setName] = useState(editing?.name ?? "");
  const [provider, setProvider] = useState<SnippetProvider>(editing?.provider ?? "custom");
  const [location, setLocation] = useState<SnippetLocation>(editing?.location ?? "head_end");
  const [payload, setPayload] = useState(editing?.payload ?? "");
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!state.open) return null;

  const handleSave = async () => {
    setSaving(true); setError(null);
    try {
      const body = {
        name: name.trim(),
        provider, location,
        payload: payload.trim(),
        isActive,
      };
      if (editing) {
        await adminModulesApi.updateSnippet(editing.id, body);
      } else {
        await adminModulesApi.createSnippet(body);
      }
      onSaved(); onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const syntaxHint = provider === "ga4" || provider === "meta" || provider === "gtm"
    ? t("sporingsSnippets:limInnHeleScriptScript")
    : provider === "custom"
      ? "Egendefinert HTML/<script>…</script> {t("sporingsSnippets:huskAaPakkeInnIt("sporingsSnippets:scriptScriptHvisDetSkal")
      : t("sporingsSnippets:limInnPixelTagBlokken");

  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-snippet-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[560px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold" data-testid="text-drawer-title">
            {editing ? t("sporingsSnippets:redigerSnippet") : "Ny snippet"}
          </h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
              placeholder="Meta Pixel — produksjon"
              data-testid="input-snippet-name"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">{t("sporingsSnippets:leverandoer")}</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as SnippetProvider)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                data-testid="select-snippet-provider"
              >
                {PROVIDER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Lokasjon</label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value as SnippetLocation)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2"
                data-testid="select-snippet-location"
              >
                {LOCATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Payload</label>
            <textarea
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              rows={10}
              className="mt-1 w-full text-[12px] font-mono border border-slate-200 rounded-md px-3 py-2"
              placeholder="<script>...</script>"
              data-testid="input-snippet-payload"
            />
            <div className="text-[11px] text-slate-500 mt-1">{syntaxHint}</div>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-slate-700 select-none">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              data-testid="toggle-snippet-active"
            />
            Aktiv — leveres til frontend
          </label>
          {error && <div className="text-[12px] text-rose-600" data-testid="text-snippet-error">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">{t("sporingsSnippets:avbryt")}<//button>
            <button
              disabled={!name.trim() || !payload.trim() || saving}
              onClick={handleSave}
              className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-snippet"
            >{saving ? t("sporingsSnippets:lagrer") : editing ? t("sporingsSnippets:lagreEndringer") : "Opprett snippet"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SporingsSnippets() {
  const qc = useQueryClient();
  const connQ = useMarketingConnections();
  const snippetsQ = useSnippets({ page: 1 });
  const platformsConnected = new Set((connQ.data ?? []).map((c) => c.platform.toLowerCase()));

  const [drawer, setDrawer] = useState<DrawerState>({ open: false, editing: null });

  const rows: SnippetRow[] = snippetsQ.data?.rows ?? [];
  const total = snippetsQ.data?.total ?? 0;
  const activeCount = snippetsQ.data?.activeCount ?? 0;

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/snippets"] });

  const toggleActive = async (s: SnippetRow) => {
    try {
      await adminModulesApi.updateSnippet(s.id, { isActive: !s.isActive });
      refresh();
    } catch (e) {
      // eslint-disable-next-line no-alert
      alert(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDelete = async (s: SnippetRow) => {
    // eslint-disable-next-line no-alert
    if (!confirm(`Slette snippet «${s.name}»?`)) return;
    try {
      await adminModulesApi.deleteSnippet(s.id);
      refresh();
    } catch (e) {
      // eslint-disable-next-line no-alert
      alert(e instanceof Error ? e.message : String(e));
    }
  };

  const providerCoverage = useMemo(() => {
    const seen = new Set(rows.map((r) => r.provider));
    return seen.size;
  }, [rows]);

  return (
    <>
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Infrastruktur", "Sporings-snippets"]}
      pageTitle="Sporings-snippets"
      pageSubtitle={t("sporingsSnippets:tredjepartsPikslerOgAnalytiskeTagger")}
      nav={useKoblingerNav("tracking")}
      accent={accent}
      headerActions={
        <button
          onClick={() => setDrawer({ open: true, editing: null })}
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          data-testid="btn-new-snippet"
        >+ Ny snippet</button>
      }
    >
      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard
          accent={accent}
          label="SNIPPETS REGISTRERT"
          value={snippetsQ.isLoading ? "—" : String(total)}
          sub={total === 0 ? t("sporingsSnippets:ingenSnippetsEnnaa") : t("sporingsSnippets:providerCoverageUlikeLeverandoerer", { providerCoverage: providerCoverage })}
          icon="≡"
        />
        <KpiCard
          accent={accent}
          label={t("sporingsSnippets:aKTIVE")}
          value={snippetsQ.isLoading ? "—" : String(activeCount)}
          sub={activeCount === 0 ? "ingen aktive" : "leveres via /api/snippets/active"}
          icon="✓"
        />
        <KpiCard
          accent={accent}
          label="HENDELSER 24T"
          value="—"
          sub={t("sporingsSnippets:ikkeAktivertEnnaa")}
          icon="◔"
        />
        <KpiCard
          accent={accent}
          label={t("sporingsSnippets:mEDFeil")}
          value="—"
          sub={t("sporingsSnippets:ikkeAktivertEnnaa")}
          icon="!"
        />
      </div>

      <AiInsightRow
        items={[
          {
            tone: total === 0 ? "advarsel" : "mulighet",
            label: "LIVE-INJEKSJON",
            text: total === 0
              ? t("sporingsSnippets:ingenSnippetsRegistrertEnnaa")
              : t("sporingsSnippets:activeCountAktiveSnippetActivecount1S", { activeCount: activeCount, activeCount1__s: activeCount === 1 ? "" : "s" }),
            sub: t("sporingsSnippets:endringerErSynligePaaFrontend"),
          },
          {
            tone: "mulighet",
            label: t("sporingsSnippets:mARKEDSFoeRINGSKoblinger"),
            text: connQ.isLoading
              ? "Henter status fra marketing-koblinger …"
              : connQ.error
                ? "Kunne ikke lese marketing-koblinger."
                : t("sporingsSnippets:platformsConnectedSizeMarkedsfoeringsplattformPlat", { platformsConnectedsi: platformsConnected.size === 1 ? "" : "er" }),
            sub: "Pixels og tags installeres normalt parallelt med plattform-tilkobling.",
          },
        ]}
      />

      <Card
        title="Registrerte snippets"
        subtitle={snippetsQ.isLoading ? "Henter…" : t("sporingsSnippets:totalTotaltActivecountAktive", { total: total, activeCount: activeCount })}
        action={
          <button
            onClick={() => setDrawer({ open: true, editing: null })}
            className={`text-[11px] ${accent.text} font-medium`}
            data-testid="btn-add-snippet-card"
          >+ Ny snippet</button>
        }
      >
        {snippetsQ.isLoading && <StateNote testId="state-snippets-loading">Henter snippets…</StateNote>}
        {snippetsQ.isError && (
          <StateNote testId="state-snippets-error" tone="warn">
            Feil: {(snippetsQ.error as Error).message}
          </StateNote>
        )}
        {snippetsQ.isSuccess && rows.length === 0 && (
          <div className="py-10 text-center" data-testid="empty-snippets">
            <div className="text-sm text-slate-700 font-medium">{t("sporingsSnippets:ingenSnippetsEnnaa")}</div>
            <div className="text-[12px] text-slate-500 mt-1 mb-3">
              {t("sporingsSnippets:opprettDinFoersteSnippetFor")}
            </div>
            <button
              onClick={() => setDrawer({ open: true, editing: null })}
              className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`}
              data-testid="btn-empty-create-snippet"
            >{t("sporingsSnippets:opprettDinFoersteSnippet")}</button>
          </div>
        )}
        {rows.length > 0 && (
          <div className="overflow-x-auto" data-testid="table-snippets">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-200">
                  <th className="py-2 pr-3 font-medium">Snippet</th>
                  <th className="py-2 px-3 font-medium">{t("sporingsSnippets:leverandoer")}</th>
                  <th className="py-2 px-3 font-medium">Lokasjon</th>
                  <th className="py-2 px-3 font-medium">Aktiv</th>
                  <th className="py-2 px-3 font-medium">Sist endret</th>
                  <th className="py-2 px-3 font-medium text-right">Handlinger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((s) => {
                  const info = providerInfo(s.provider);
                  return (
                    <tr key={s.id} data-testid={`row-snippet-${s.id}`}>
                      <td className="py-3 pr-3 font-medium text-slate-800">{s.name}</td>
                      <td className="py-3 px-3 text-slate-600">
                        <span className="inline-flex items-center gap-2">
                          <span className={`w-5 h-5 rounded ${accent.soft} ${accent.text} grid place-items-center text-[10px] font-bold`}>{info.icon}</span>
                          {info.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-600 font-mono text-[11px]">{locationLabel(s.location)}</td>
                      <td className="py-3 px-3">
                        <button
                          onClick={() => toggleActive(s)}
                          className={`relative inline-flex items-center w-9 h-5 rounded-full transition ${s.isActive ? accent.bg : "bg-slate-300"}`}
                          data-testid={`toggle-snippet-active-${s.id}`}
                          aria-pressed={s.isActive}
                          aria-label={`${s.isActive ? "Deaktiver" : "Aktiver"} ${s.name}`}
                        >
                          <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${s.isActive ? "translate-x-4" : ""}`} />
                        </button>
                      </td>
                      <td className="py-3 px-3 text-slate-500 text-[11px]">{relTime(s.updatedAt)}</td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => setDrawer({ open: true, editing: s })}
                          className={`text-[11px] ${accent.text} font-medium hover:underline mr-3`}
                          data-testid={`btn-edit-snippet-${s.id}`}
                        >{t("sporingsSnippets:rediger")}<//button>
                        <button
                          onClick={() => handleDelete(s)}
                          className="text-[11px] text-rose-600 hover:underline"
                          data-testid={`btn-delete-snippet-${s.id}`}
                        >{t("sporingsSnippets:slett")}<//button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </NerveShell>
    <SnippetDrawer
      state={drawer}
      onClose={() => setDrawer({ open: false, editing: null })}
      onSaved={refresh}
    />
    </>
  );
}
