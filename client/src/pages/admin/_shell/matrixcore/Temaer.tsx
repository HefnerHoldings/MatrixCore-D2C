// Task #2098 — Unified Tema-hub.
//
// Slår sammen den gamle «Tema»-siden under Innhold (per-front theme
// overrides, tidligere `Tema.tsx`) og «Temaer»-siden under MatrixCore
// (Hello-Front-mal + kontrakt-sjekk + demo-data-rens, tidligere denne
// filen) til én felles flate med to faner. Sidebaren har bare én
// oppføring under MatrixCore → Multi-front. Begge gamle ruter
// (`/admin/innhold/tema` og `/admin/matrixcore/temaer`) lander her med
// riktig fane forhånds-valgt via `?tab=`-query.
//
// Det opprinnelige innholdet i denne filen lever videre som
// `TemaHelloFrontPanel` (intern), og overrides-flaten importeres som
// `TemaOverridesPanel` fra `Tema.tsx`.

import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { LoadingPanel, ErrorBanner, describeError } from "../shared/_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { EmptyState } from "@/components/admin/EmptyState";
import { getEmptyState } from "@/lib/admin-empty-states";
import { TemaOverridesPanel } from "../innhold/Tema";

const accent = ACCENTS.cyan;

type TabKey = "overrides" | "hello";

const TABS: Array<{ key: TabKey; label: string; sub: string }> = [
  {
    key: "overrides",
    label: "Per-front overstyringer",
    sub: "Velg en mal, finjuster farger/typografi per front, og se live-endring",
  },
  {
    key: "hello",
    label: "Hello-Front-håndtering",
    sub: "Hello-Front-mal, kontrakt-sjekk per front og trygg demo-data-rens",
  },
];

function readTabFromQuery(): TabKey | null {
  if (typeof window === "undefined") return null;
  const sp = new URLSearchParams(window.location.search);
  const t = sp.get("tab");
  return t === "hello" || t === "overrides" ? t : null;
}

interface FrontRow {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
  brandingExtra: Record<string, unknown> | null;
  contractCheckedAt?: string | null;
  contractStatus?: "ok" | "failed" | null;
  contractDetail?: string | null;
}

interface ContractRouteResult {
  route: string;
  path: string;
  status: number;
  ok: boolean;
  error?: string;
  durationMs: number;
}

interface ContractReport {
  baseUrl: string;
  frontSlug: string;
  passed: number;
  failed: number;
  skipped: number;
  results: ContractRouteResult[];
}

function isHelloFront(row: FrontRow): boolean {
  if (row.slug === "hello-front") return true;
  const extra = row.brandingExtra ?? {};
  return Boolean((extra as Record<string, unknown>).hello);
}

interface CopyDialogState {
  open: boolean;
  sourceSlug: string;
  slug: string;
  name: string;
  busy: boolean;
  log: string[];
  error: string | null;
}

const INITIAL_COPY_DIALOG: CopyDialogState = {
  open: false, sourceSlug: "", slug: "", name: "", busy: false, log: [], error: null,
};

function TemaHelloFrontPanel() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [reports, setReports] = useState<Record<string, ContractReport | null>>({});
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [copyDialog, setCopyDialog] = useState<CopyDialogState>(INITIAL_COPY_DIALOG);

  const fronts = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontRow[]>("/api/admin/fronts"),
  });

  const cleanup = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/admin/temaer/hello-cleanup"),
    onSuccess: async (data) => {
      const json = await (data as Response).json().catch(() => ({}));
      const removed = (json && (json as { removed?: Record<string, number> }).removed) ?? {};
      const sum = Object.values(removed).reduce((a, b) => a + b, 0);
      toast({ title: "Demo-data slettet", description: `Fjernet ${sum} rader fra ${Object.keys(removed).length} tabeller.` });
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
    },
    onError: (err) => toast({ title: "Kunne ikke tømme demo-data", description: describeError(err), variant: "destructive" }),
  });

  const reseed = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/admin/temaer/hello-seed"),
    onSuccess: async () => {
      toast({ title: "Hello-Front seedet", description: "Demo-data er tilgjengelig igjen." });
      qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
    },
    onError: (err) => toast({ title: "Re-seed feilet", description: describeError(err), variant: "destructive" }),
  });

  async function handleContractCheck(slug: string) {
    setBusySlug(slug);
    try {
      const res = await apiRequest("POST", "/api/admin/temaer/contract-check", { slug });
      const json = await (res as Response).json() as ContractReport;
      setReports(prev => ({ ...prev, [slug]: json }));
      const tag = json.failed === 0 ? "OK" : "FEIL";
      toast({
        title: `Kontrakt-sjekk: ${tag}`,
        description: `${slug} — passed ${json.passed}, failed ${json.failed}, skipped ${json.skipped}`,
        variant: json.failed === 0 ? "default" : "destructive",
      });
    } catch (err) {
      toast({ title: "Kontrakt-sjekk feilet", description: describeError(err), variant: "destructive" });
    } finally {
      setBusySlug(null);
    }
  }

  function openCopyDialog(sourceSlug: string) {
    setCopyDialog({
      open: true,
      sourceSlug,
      slug: `${sourceSlug}-kopi`.slice(0, 60),
      name: `${sourceSlug} kopi`,
      busy: false, log: [], error: null,
    });
  }

  async function submitCopyDialog() {
    if (!copyDialog.slug || !copyDialog.name) {
      toast({ title: "Slug og navn er påkrevd", variant: "destructive" });
      return;
    }
    setCopyDialog(d => ({ ...d, busy: true, log: [], error: null }));
    try {
      const res = await apiRequest("POST", "/api/admin/temaer/create-front", {
        slug: copyDialog.slug,
        name: copyDialog.name,
      });
      const json = await (res as Response).json() as {
        ok: boolean; slug: string; log?: string[]; error?: string;
      };
      setCopyDialog(d => ({ ...d, busy: false, log: json.log ?? [], error: json.error ?? null }));
      if (json.ok) {
        toast({ title: "Front opprettet", description: `${json.slug} er klar.` });
        qc.invalidateQueries({ queryKey: ["/api/admin/fronts"] });
      } else {
        toast({
          title: "Kunne ikke opprette front",
          description: json.error ?? "Ukjent feil",
          variant: "destructive",
        });
      }
    } catch (err) {
      const msg = describeError(err);
      setCopyDialog(d => ({ ...d, busy: false, error: msg }));
      toast({ title: "Lag kopi feilet", description: msg, variant: "destructive" });
    }
  }

  function closeCopyDialog() {
    if (copyDialog.busy) return;
    setCopyDialog(INITIAL_COPY_DIALOG);
  }

  const isLoading = fronts.isLoading;
  const isError = fronts.isError;
  const rows = fronts.data ?? [];

  return (
    <>
      {isLoading ? <LoadingPanel label={"Laster fronter..."} /> : null}
      {isError ? <ErrorBanner detail={describeError(fronts.error)} /> : null}

      {!isLoading && !isError && rows.length === 0 ? (
        <EmptyState
          {...getEmptyState("Temaer")}
          testIdPrefix="empty-temaer"
          primaryAction={{
            label: "Lag Hello-Front",
            onClick: () => reseed.mutate(),
            testId: "button-reseed-hello",
          }}
        />
      ) : null}

      {!isLoading && !isError && rows.length > 0 ? (
        <div className="space-y-4" data-testid="temaer-list">
          <div className="border border-stone-200 bg-white">
            <div className="px-5 py-3 border-b border-stone-100 flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-stone-900">Fronter ({rows.length})</div>
                <div className="text-[11px] text-stone-500 mt-0.5">
                  {"Hver rad er én storefront-instans. Bruk knappene til høyre for trygg kopi og kontrakt-sjekk."}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => reseed.mutate()}
                  disabled={reseed.isPending}
                  className="border border-stone-300 bg-white text-stone-800 text-[12px] px-3 py-1.5 hover:bg-stone-50 disabled:opacity-50"
                  data-testid="button-reseed-hello"
                >
                  {reseed.isPending ? "Seeder..." : "Re-seed Hello-Front"}
                </button>
                <button
                  type="button"
                  onClick={() => cleanup.mutate()}
                  disabled={cleanup.isPending}
                  className="border border-stone-300 bg-white text-stone-800 text-[12px] px-3 py-1.5 hover:bg-stone-50 disabled:opacity-50"
                  data-testid="button-cleanup-demo"
                >
                  {cleanup.isPending ? "Tømmer..." : "Tøm demo-data"}
                </button>
              </div>
            </div>

            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500 border-b border-stone-100">
                  <th className="px-5 py-2">Slug</th>
                  <th className="px-3 py-2">Navn</th>
                  <th className="px-3 py-2">Domene</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Handlinger</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const report = reports[row.slug];
                  return (
                    <tr key={row.id} className="border-b border-stone-50 align-top" data-testid={`row-front-${row.slug}`}>
                      <td className="px-5 py-3 font-mono text-[12px] text-stone-800">
                        {row.slug}
                        {isHelloFront(row) ? (
                          <span className="ml-2 text-[10px] uppercase tracking-wider text-stone-500 border border-stone-300 px-1.5 py-0.5">
                            hello
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-stone-800">{row.name}</td>
                      <td className="px-3 py-3 text-stone-600">{row.domain ?? "—"}</td>
                      <td className="px-3 py-3 text-stone-600">
                        {row.isDefault ? <span className="mr-1 text-[10px] uppercase tracking-wider border border-stone-300 px-1.5 py-0.5">default</span> : null}
                        <span className="text-[10px] uppercase tracking-wider">{row.isActive ? "aktiv" : "inaktiv"}</span>
                        {report ? (
                          <div className="mt-1 text-[10px] font-mono" data-testid={`status-contract-live-${row.slug}`}>
                            kontrakt: {report.failed === 0 ? "OK" : "FEIL"} ({report.passed}/{report.passed + report.failed})
                          </div>
                        ) : row.contractStatus ? (
                          <div className="mt-1 text-[10px] font-mono text-stone-500" data-testid={`status-contract-persisted-${row.slug}`}>
                            sist sjekket: {row.contractStatus === "ok" ? "OK" : "FEIL"}
                            {row.contractCheckedAt ? ` · ${new Date(row.contractCheckedAt).toLocaleString("no-NO")}` : ""}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleContractCheck(row.slug)}
                          disabled={busySlug === row.slug}
                          className="border border-stone-300 bg-white text-stone-800 text-[11px] px-2 py-1 mr-1 hover:bg-stone-50 disabled:opacity-50"
                          data-testid={`button-contract-${row.slug}`}
                        >
                          {busySlug === row.slug ? "..." : "Sjekk kontrakt"}
                        </button>
                        <button
                          type="button"
                          onClick={() => openCopyDialog(row.slug)}
                          className="border border-stone-300 bg-white text-stone-800 text-[11px] px-2 py-1 hover:bg-stone-50"
                          data-testid={`button-copy-${row.slug}`}
                        >
                          Lag kopi
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {Object.entries(reports).filter(([, r]) => r && r.failed > 0).map(([slug, r]) => (
            <div key={slug} className="border border-stone-300 bg-stone-50 px-5 py-4" data-testid={`contract-fail-${slug}`}>
              <div className="text-[12px] font-medium text-stone-900 mb-2">
                Kontrakt-feil for {slug}
              </div>
              <ul className="space-y-1 text-[12px] text-stone-700 font-mono">
                {r!.results.filter(rr => !rr.ok).map((rr, i) => (
                  <li key={`${i}-${rr.route}`}>
                    {rr.route} ({rr.path}) — {rr.error ?? `HTTP ${rr.status}`}
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="border border-stone-200 bg-white px-5 py-4 text-[12px] text-stone-700">
            <div className="font-medium text-stone-900 mb-1">Slik bruker du «Lag kopi»</div>
            <p>{"Knappen åpner en dialog der du velger slug og navn for den nye fronten. Server kopierer storefront-malen, oppretter front-raden via"} <code className="bg-stone-100 px-1">POST /api/admin/fronts</code>{", og kjører kontrakt-smoke-en. Ved feil rulles alt tilbake automatisk."}</p>
            <p className="mt-2">{"Trenger du å gjøre det fra terminal i stedet? Kjør:"}</p>
            <pre className="mt-2 bg-stone-100 px-3 py-2 text-[12px] font-mono overflow-x-auto">npx tsx scripts/create-front.ts --slug=&lt;ny-slug&gt; --name=&quot;Nytt navn&quot;</pre>
          </div>
        </div>
      ) : null}

      {copyDialog.open ? (
        <div
          className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4"
          onClick={closeCopyDialog}
          data-testid="dialog-copy-front"
        >
          <div
            className="bg-white border border-stone-300 max-w-xl w-full max-h-[80vh] overflow-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
              <div className="text-sm font-medium text-stone-900">
                Lag kopi av «{copyDialog.sourceSlug}»
              </div>
              <button
                type="button"
                onClick={closeCopyDialog}
                disabled={copyDialog.busy}
                className="text-[11px] text-stone-500 hover:text-stone-800 disabled:opacity-50"
                data-testid="button-copy-close"
              >
                Lukk
              </button>
            </div>

            <div className="px-5 py-4 space-y-3">
              <label className="block text-[12px] text-stone-700">
                Slug (lowercase, bindestrek)
                <input
                  type="text"
                  value={copyDialog.slug}
                  onChange={e => setCopyDialog(d => ({ ...d, slug: e.target.value.toLowerCase() }))}
                  disabled={copyDialog.busy}
                  className="mt-1 block w-full border border-stone-300 px-2 py-1 text-[13px] font-mono"
                  data-testid="input-copy-slug"
                />
              </label>
              <label className="block text-[12px] text-stone-700">
                Navn (vises i admin)
                <input
                  type="text"
                  value={copyDialog.name}
                  onChange={e => setCopyDialog(d => ({ ...d, name: e.target.value }))}
                  disabled={copyDialog.busy}
                  className="mt-1 block w-full border border-stone-300 px-2 py-1 text-[13px]"
                  data-testid="input-copy-name"
                />
              </label>
              <p className="text-[11px] text-stone-500">
                {"Server kopierer storefront-malen, oppretter front-raden via API, skrur på alle storefront-features, og kjører kontrakt-smoke-en. Hvis smoke-en feiler rulles alt tilbake."}
              </p>

              {copyDialog.log.length > 0 ? (
                <pre className="bg-stone-100 px-3 py-2 text-[11px] font-mono overflow-x-auto max-h-48" data-testid="text-copy-log">
                  {copyDialog.log.join("\n")}
                </pre>
              ) : null}
              {copyDialog.error ? (
                <div className="border border-stone-300 bg-stone-50 px-3 py-2 text-[12px] text-stone-800" data-testid="text-copy-error">
                  Feil: {copyDialog.error}
                </div>
              ) : null}
            </div>

            <div className="px-5 py-3 border-t border-stone-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeCopyDialog}
                disabled={copyDialog.busy}
                className="border border-stone-300 bg-white text-stone-800 text-[12px] px-3 py-1.5 hover:bg-stone-50 disabled:opacity-50"
                data-testid="button-copy-cancel"
              >
                {"Avbryt"}
              </button>
              <button
                type="button"
                onClick={submitCopyDialog}
                disabled={copyDialog.busy}
                className="border border-stone-800 bg-stone-800 text-white text-[12px] px-3 py-1.5 hover:bg-stone-900 disabled:opacity-50"
                data-testid="button-copy-submit"
              >
                {copyDialog.busy ? "Oppretter..." : "Opprett front"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * Default-tab for den unifiserte hubben når URL-en ikke spesifiserer
 * `?tab=`. Den gamle MatrixCore → Temaer-ruten viste Hello-Front-
 * håndteringen, så bare /admin/matrixcore/temaer kanoniseres til
 * `?tab=hello`. Innhold-redirecten setter `?tab=overrides` eksplisitt
 * og trenger derfor ingen endring her.
 */
const DEFAULT_TAB: TabKey = "hello";

export default function TemaerPage() {
  const [location, setLocation] = useLocation();
  const [tab, setTab] = useState<TabKey>(() => readTabFromQuery() ?? DEFAULT_TAB);

  // Kanoniser bare-URL-en til `?tab=hello` så deep-links og
  // adresselinje speiler aktiv fane (Begge gamle ruter redirecter til
  // riktig fane — MatrixCore-ruten = Hello-Front-tab).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (!sp.get("tab")) {
      sp.set("tab", DEFAULT_TAB);
      setLocation(`${window.location.pathname}?${sp.toString()}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hold tab i sync med ?tab=-query (også når brukeren navigerer via
  // wouter, f.eks. fra redirect på den gamle innhold/tema-ruten).
  useEffect(() => {
    const next = readTabFromQuery();
    if (next && next !== tab) setTab(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location]);

  const activeTab = useMemo(() => TABS.find((t) => t.key === tab) ?? TABS[0], [tab]);

  function selectTab(next: TabKey) {
    setTab(next);
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    sp.set("tab", next);
    setLocation(`${window.location.pathname}?${sp.toString()}`, { replace: true });
  }

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Temaer", activeTab.label]}
      pageTitle="Temaer"
      pageSubtitle={activeTab.sub}
      accent={accent}
      nav={matrixcoreNav("temaer")}
    >
      <div
        className="flex items-center gap-1 border-b border-stone-200 mb-4"
        role="tablist"
        data-testid="tema-tabs"
      >
        {TABS.map((tabDef) => {
          const isActive = tabDef.key === tab;
          return (
            <button
              key={tabDef.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => selectTab(tabDef.key)}
              className={`px-4 py-2 text-[12px] border-b-2 -mb-px transition ${
                isActive
                  ? "border-cyan-500 text-stone-900 font-medium"
                  : "border-transparent text-stone-500 hover:text-stone-800"
              }`}
              data-testid={`tab-tema-${tabDef.key}`}
            >
              {tabDef.label}
            </button>
          );
        })}
      </div>

      {tab === "overrides" ? (
        <div data-testid="tema-tab-content-overrides">
          <TemaOverridesPanel inlineToolbar accentTone={accent} />
        </div>
      ) : (
        <div data-testid="tema-tab-content-hello">
          <TemaHelloFrontPanel />
        </div>
      )}
    </NerveShell>
  );
}
