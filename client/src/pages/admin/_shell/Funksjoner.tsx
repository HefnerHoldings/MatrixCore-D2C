// Task #783 — Funksjons-bryter 2.0.
//
// Enhetlig side med tre faner som dekker hele Funksjons-bryter-systemet:
//   - Storefront: gjenbruker eksisterende `FunksjonerPerFront` (Task #487)
//                 — per-front på/av/melding for storefront-kontrakten.
//   - Admin:      Hubs + Sider toggles via det nye `feature_toggles`-API-et
//                 (mode=on/off/rollout/test, presets-klar).
//   - Profiler:   ferdige presets ("Royal Tan standard", "B2B-faktura", ...)
//                 med ett-trykks anvendelse — atomisk batch på serveren.
//
// Sidemenyen (`_shell.tsx`) leser samme `/api/admin/feature-toggles/effective`-
// endepunkt og skjuler hub-/side-elementer som er av for innlogget bruker.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ACCENTS,
  Card,
  matrixcoreNav,
  NerveShell,
} from "./_shell";
import FunksjonerPerFront from "./FunksjonerPerFront";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";
import {
  FEATURE_TOGGLE_MODES,
  type FeatureToggleMode,
  type FeatureToggleScope,
} from "@shared/schema";

const accent = ACCENTS.cyan;

interface ResolvedToggle {
  scope: FeatureToggleScope;
  targetId: string | null;
  key: string;
  label: string;
  description: string;
  mode: FeatureToggleMode;
  defaultMode: FeatureToggleMode;
  rolloutPercent: number;
  targetSegments: string[];
  testUserIds: string[];
  testCustomerIds: string[];
  requiresSetupKeys: string[];
  disabledMessage: string | null;
  source: "override" | "default";
}

interface ToggleListResponse {
  scope: FeatureToggleScope;
  targetId: string | null;
  rows: ResolvedToggle[];
}

interface PresetMeta {
  id: string;
  label: string;
  description: string;
  summary: string;
  toggles: Array<{ scope: FeatureToggleScope; key: string; mode: FeatureToggleMode }>;
}

interface SetupKeyStatus {
  key: string;
  label: string;
  setupHref: string | null;
  satisfied: boolean;
}

interface CatalogResponse {
  adminModules: Array<{ key: string; label: string; description: string; defaultEnabled: boolean }>;
  adminPages: Array<{ key: string; label: string; description: string; defaultEnabled: boolean }>;
  presets: PresetMeta[];
  setupStatus?: SetupKeyStatus[];
}

type TabId = "storefront" | "admin" | "profiler";

export default function Funksjoner() {
  const [tab, setTab] = useState<TabId>("storefront");

  if (tab === "storefront") {
    // Gjenbruk eksisterende side. Vi viser tab-velgeren via en banner-strip
    // før vi delegerer til FunksjonerPerFront slik at NerveShell-en der
    // får styre nav + crumbs som før.
    return (
      <FunksjonerWrapperWithTabs activeTab={tab} onTabChange={setTab}>
        <FunksjonerPerFront />
      </FunksjonerWrapperWithTabs>
    );
  }

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Multi-front"
      pageCrumbs={["matrixCORE", "Multi-front", "Funksjoner"]}
      pageTitle="Funksjoner"
      pageSubtitle="Storefront, admin-hubs og admin-sider — alle bryterne på ett sted, med rullende utrulling, test-modus og ferdige profiler."
      nav={matrixcoreNav("funksjoner")}
      accent={accent}
      activeHub="matrixcore"
    >
      <TabStrip active={tab} onChange={setTab} />
      {tab === "admin" && <AdminTab />}
      {tab === "profiler" && <ProfilerTab />}
    </NerveShell>
  );
}

// Lett wrapper som overlapper FunksjonerPerFront uten å re-implementere
// NerveShell-en der. Vi rendrer tab-strippen som en sticky top-bar
// (utenfor NerveShell sin scroll) slik at admin alltid kan bytte fane.
function FunksjonerWrapperWithTabs({
  activeTab,
  onTabChange,
  children,
}: {
  activeTab: TabId;
  onTabChange: (t: TabId) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <div
        className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200 px-8 py-2"
        data-testid="strip-funksjoner-tabs"
      >
        <TabStrip active={activeTab} onChange={onTabChange} compact />
      </div>
      {children}
    </div>
  );
}

function TabStrip({
  active,
  onChange,
  compact,
}: {
  active: TabId;
  onChange: (t: TabId) => void;
  compact?: boolean;
}) {
  const tabs: Array<{ id: TabId; label: string; hint: string }> = [
    { id: "storefront", label: "Storefront", hint: "Per-front på/av (eksisterende)" },
    { id: "admin", label: "Admin", hint: "Hubs + sider, med rollout/test" },
    { id: "profiler", label: "Profiler", hint: "Ferdige presets, ett-trykks anvendelse" },
  ];
  return (
    <div className={compact ? "flex gap-1" : "mb-4 flex gap-2"} data-testid="tabs-funksjoner">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={[
            "px-3 py-1.5 rounded-md text-[13px] font-medium border",
            active === t.id
              ? "bg-cyan-600 text-white border-cyan-600"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50",
          ].join(" ")}
          data-testid={`tab-${t.id}`}
          title={t.hint}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// =====================================================================
// Admin-fane: Hubs + Sider med mode-velger og rollout-slider.
// =====================================================================
function AdminTab() {
  const qc = useQueryClient();
  const catalogQ = useQuery({
    queryKey: ["/api/admin/feature-toggles/catalog"],
    queryFn: () => fetchJson<CatalogResponse>("/api/admin/feature-toggles/catalog"),
  });
  const modulesQ = useQuery({
    queryKey: ["/api/admin/feature-toggles", "admin_module", null],
    queryFn: () =>
      fetchJson<ToggleListResponse>("/api/admin/feature-toggles?scope=admin_module"),
  });
  const pagesQ = useQuery({
    queryKey: ["/api/admin/feature-toggles", "admin_page", null],
    queryFn: () => fetchJson<ToggleListResponse>("/api/admin/feature-toggles?scope=admin_page"),
  });

  const saveMutation = useMutation({
    mutationFn: async (update: {
      scope: FeatureToggleScope;
      key: string;
      mode: FeatureToggleMode;
      rolloutPercent?: number;
    }) => {
      const res = await apiRequest("PUT", "/api/admin/feature-toggles", {
        updates: [
          {
            scope: update.scope,
            targetId: null,
            key: update.key,
            mode: update.mode,
            rolloutPercent: update.rolloutPercent ?? 0,
          },
        ],
      });
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({
        queryKey: ["/api/admin/feature-toggles", vars.scope, null],
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/feature-toggles/effective"] });
    },
  });

  const isLoading = catalogQ.isLoading || modulesQ.isLoading || pagesQ.isLoading;
  if (isLoading) return <LoadingPanel label="Henter funksjoner …" />;
  if (catalogQ.isError) return <ErrorBanner detail={describeError(catalogQ.error)} />;

  // Task #1074 — Bygg en oppslags-tabell over setup-status slik at hver
  // ToggleRow kan vise hvilke nøkler som mangler og lenke til oppsett-siden.
  const setupByKey = useMemo(() => {
    const map = new Map<string, SetupKeyStatus>();
    for (const s of catalogQ.data?.setupStatus ?? []) map.set(s.key, s);
    return map;
  }, [catalogQ.data?.setupStatus]);

  return (
    <div className="space-y-4">
      <Card title="Admin-hubs" subtitle="Skru hele moduler av/på. Når en hub er av, skjules den fra venstremenyen.">
        <ToggleTable
          rows={modulesQ.data?.rows ?? []}
          isSaving={saveMutation.isPending}
          setupByKey={setupByKey}
          onSave={(key, mode, rolloutPercent) =>
            saveMutation.mutate({ scope: "admin_module", key, mode, rolloutPercent })
          }
        />
      </Card>
      <Card title="Admin-sider" subtitle="Tunge eller ikke-alle-trenger-sider. Default av — skru på for de brukerne som trenger dem.">
        <ToggleTable
          rows={pagesQ.data?.rows ?? []}
          isSaving={saveMutation.isPending}
          setupByKey={setupByKey}
          onSave={(key, mode, rolloutPercent) =>
            saveMutation.mutate({ scope: "admin_page", key, mode, rolloutPercent })
          }
        />
      </Card>
      {saveMutation.isError && (
        <ErrorBanner detail={describeError(saveMutation.error)} />
      )}
    </div>
  );
}

function ToggleTable({
  rows,
  isSaving,
  setupByKey,
  onSave,
}: {
  rows: ResolvedToggle[];
  isSaving: boolean;
  setupByKey: Map<string, SetupKeyStatus>;
  onSave: (key: string, mode: FeatureToggleMode, rolloutPercent: number) => void;
}) {
  if (rows.length === 0) {
    return <div className="text-[12px] text-slate-500">Ingen oppføringer i katalog.</div>;
  }
  return (
    <ul className="divide-y divide-slate-100" data-testid="list-toggle-rows">
      {rows.map((r) => (
        <ToggleRow
          key={r.key}
          row={r}
          disabled={isSaving}
          setupByKey={setupByKey}
          onSave={onSave}
        />
      ))}
    </ul>
  );
}

function ToggleRow({
  row,
  disabled,
  setupByKey,
  onSave,
}: {
  row: ResolvedToggle;
  disabled: boolean;
  setupByKey: Map<string, SetupKeyStatus>;
  onSave: (key: string, mode: FeatureToggleMode, rolloutPercent: number) => void;
}) {
  const [mode, setMode] = useState<FeatureToggleMode>(row.mode);
  const [pct, setPct] = useState(row.rolloutPercent);
  const dirty = mode !== row.mode || (mode === "rollout" && pct !== row.rolloutPercent);
  const requiresSetup = row.requiresSetupKeys.length > 0;
  // Task #1074 — Beregn hvilke setup-nøkler som mangler basert på katalog-
  // statusen. Ukjente nøkler (uten registrert sjekk) regnes som mangler
  // slik at admin ikke kan trykke "Lagre" og få avvist svar fra serveren.
  const missingSetup = useMemo(
    () =>
      row.requiresSetupKeys
        .map((k) => setupByKey.get(k) ?? { key: k, label: k, setupHref: null, satisfied: false })
        .filter((s) => !s.satisfied),
    [row.requiresSetupKeys, setupByKey],
  );
  const setupBlocked = missingSetup.length > 0;

  return (
    <li
      className="py-3 flex items-start justify-between gap-4"
      data-testid={`row-toggle-${row.key}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <div className="text-[13px] font-semibold text-slate-900" data-testid={`text-toggle-label-${row.key}`}>
            {row.label}
          </div>
          <code className="text-[10px] text-slate-500 bg-slate-100 px-1 rounded">{row.key}</code>
          {row.source === "override" && (
            <span className="text-[10px] font-semibold text-cyan-700 bg-cyan-50 border border-cyan-100 px-1 rounded">
              OVERSTYRT
            </span>
          )}
          {requiresSetup && mode !== "off" && (
            <span
              className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1 rounded"
              data-testid={`badge-requires-setup-${row.key}`}
              title={`Krever oppsett: ${row.requiresSetupKeys.join(", ")}`}
            >
              KREVER OPPSETT
            </span>
          )}
        </div>
        <div className="text-[12px] text-slate-600 mt-0.5">{row.description}</div>
        {setupBlocked && (
          <div
            className="mt-1.5 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1"
            data-testid={`text-setup-missing-${row.key}`}
          >
            <span className="font-semibold">Mangler oppsett:</span>{" "}
            {missingSetup.map((s, i) => (
              <span key={s.key}>
                {i > 0 ? ", " : ""}
                {s.setupHref ? (
                  <a
                    href={s.setupHref}
                    className="underline text-amber-900 hover:text-amber-700"
                    data-testid={`link-setup-${row.key}-${s.key}`}
                  >
                    {s.label}
                  </a>
                ) : (
                  <span>{s.label}</span>
                )}
              </span>
            ))}
            <span className="text-amber-700">
              {" "}
              — fullfør oppsettet før du kan endre denne bryteren.
            </span>
          </div>
        )}
        {mode === "rollout" && (
          <div className="mt-2 flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={pct}
              onChange={(e) => setPct(parseInt(e.target.value, 10))}
              className="w-48"
              data-testid={`range-rollout-${row.key}`}
            />
            <span className="font-mono text-[11px] text-slate-700 tabular-nums">{pct}%</span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as FeatureToggleMode)}
          disabled={setupBlocked}
          title={
            setupBlocked
              ? `Krever oppsett: ${missingSetup.map((s) => s.label).join(", ")}`
              : undefined
          }
          className="text-[12px] border border-slate-200 rounded px-1.5 py-1 disabled:opacity-40 disabled:cursor-not-allowed"
          data-testid={`select-mode-${row.key}`}
        >
          {FEATURE_TOGGLE_MODES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <button
          disabled={!dirty || disabled || setupBlocked}
          onClick={() => onSave(row.key, mode, pct)}
          title={
            setupBlocked
              ? `Krever oppsett: ${missingSetup.map((s) => s.label).join(", ")}`
              : undefined
          }
          className="text-[12px] px-2 py-1 rounded bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
          data-testid={`button-save-${row.key}`}
        >
          Lagre
        </button>
      </div>
    </li>
  );
}

// =====================================================================
// Profiler-fane: ferdige presets med ett-trykks anvendelse.
// =====================================================================
function ProfilerTab() {
  const qc = useQueryClient();
  const catalogQ = useQuery({
    queryKey: ["/api/admin/feature-toggles/catalog"],
    queryFn: () => fetchJson<CatalogResponse>("/api/admin/feature-toggles/catalog"),
  });
  const frontsQ = useQuery({
    queryKey: ["/api/admin/fronts"],
    queryFn: () =>
      fetchJson<Array<{ id: string; name: string; slug: string; isDefault: boolean }>>(
        "/api/admin/fronts",
      ),
  });
  const [targetFrontId, setTargetFrontId] = useState<string | null>(null);

  const defaultFrontId = useMemo(() => {
    const f = frontsQ.data ?? [];
    const def = f.find((x) => x.isDefault) ?? f[0];
    return def?.id ?? null;
  }, [frontsQ.data]);
  const effectiveTarget = targetFrontId ?? defaultFrontId;

  const applyMutation = useMutation({
    mutationFn: async (presetId: string) => {
      const res = await apiRequest("POST", "/api/admin/feature-toggles/apply-preset", {
        presetId,
        targetId: effectiveTarget,
      });
      return res.json() as Promise<{ ok: boolean; presetId: string; applied: number }>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/feature-toggles"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/feature-toggles/effective"] });
    },
  });

  if (catalogQ.isLoading) return <LoadingPanel label="Henter profiler …" />;
  if (catalogQ.isError) return <ErrorBanner detail={describeError(catalogQ.error)} />;

  const presets = catalogQ.data?.presets ?? [];

  return (
    <div className="space-y-4">
      <Card
        title="Velg front for storefront-toggles"
        subtitle="Front-spesifikke toggles (storefront) anvendes på denne fronten. Admin-hubs/sider er globale."
      >
        <select
          className="text-[13px] border border-slate-200 rounded px-2 py-1"
          value={effectiveTarget ?? ""}
          onChange={(e) => setTargetFrontId(e.target.value || null)}
          data-testid="select-preset-target-front"
        >
          {(frontsQ.data ?? []).map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} ({f.slug}){f.isDefault ? " — default" : ""}
            </option>
          ))}
        </select>
      </Card>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="grid-presets">
        {presets.map((p) => (
          <div
            key={p.id}
            className="border border-slate-200 rounded-md p-4 bg-white"
            data-testid={`card-preset-${p.id}`}
          >
            <div className="text-[14px] font-semibold text-slate-900">{p.label}</div>
            <div className="text-[12px] text-slate-600 mt-1">{p.description}</div>
            <div className="text-[11px] text-slate-500 mt-2">{p.summary}</div>
            <div className="text-[10px] text-slate-400 mt-2">
              {p.toggles.length} toggles på tvers av {new Set(p.toggles.map((t) => t.scope)).size} scope(r).
            </div>
            <div className="mt-3 flex justify-end">
              <button
                disabled={applyMutation.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      `Anvende profilen «${p.label}»? Dette skriver ${p.toggles.length} toggles atomisk og kan reverseres ved å bruke en annen profil eller endre individuelt.`,
                    )
                  ) {
                    applyMutation.mutate(p.id);
                  }
                }}
                className="text-[12px] bg-cyan-600 text-white px-3 py-1.5 rounded hover:bg-cyan-700 disabled:opacity-40"
                data-testid={`button-apply-preset-${p.id}`}
              >
                {applyMutation.isPending && applyMutation.variables === p.id
                  ? "Anvender …"
                  : "Anvend profil"}
              </button>
            </div>
          </div>
        ))}
      </div>
      {applyMutation.isSuccess && (
        <div
          className="text-[12px] text-emerald-800 bg-emerald-50 border border-emerald-100 rounded p-2"
          data-testid="text-preset-applied"
        >
          Profil anvendt: {applyMutation.data?.applied} toggles oppdatert.
        </div>
      )}
      {applyMutation.isError && (
        <ErrorBanner detail={describeError(applyMutation.error)} />
      )}
    </div>
  );
}
