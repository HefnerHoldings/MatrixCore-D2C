// Task #821 — "Valuta og språk" per front.
//
// Tre faner:
//   1. Konfig (front-locales) — base/støttede valutaer, locales,
//      kurs-modus (manuell / ECB-daglig).
//   2. Kurser — siste registrerte kurser. Manuell override + "Hent
//      ECB-kurser nå".
//   3. Tekster — admin-redigerbare i18n-strings per (front, locale, key).
//      `frontId = global` lar admin endre felles fallback.
import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, matrixcoreNav } from "./_shell";
import { LoadingPanel, ErrorBanner, describeError } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

const SUPPORTED_CURRENCIES = ["NOK", "SEK", "DKK", "EUR", "USD"] as const;
const SUPPORTED_LOCALES = ["nb-NO", "nn-NO", "sv-SE", "da-DK", "en-GB"] as const;
const RATE_MODES = ["manual", "ecb_daily"] as const;

type Currency = typeof SUPPORTED_CURRENCIES[number];
type Locale = typeof SUPPORTED_LOCALES[number];
type RateMode = typeof RATE_MODES[number];

interface FrontLite { id: string; slug: string; name: string; isDefault: boolean }
interface FrontLocaleConfig {
  baseCurrency: Currency;
  supportedCurrencies: Currency[];
  defaultLocale: Locale;
  supportedLocales: Locale[];
  rateMode: RateMode;
  manualRates: Record<string, number>;
  priceSuffix: Record<string, string>;
}
interface RateRow {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  source: string;
  effectiveDate: string;
  fetchedAt: string;
  // Task #1439 — fra `include_orders=true` på /rates/history.
  validUntil?: string | null;
  orderCount?: number;
  orderNumbers?: string[];
}
interface I18nRow {
  id: string;
  frontId: string | null;
  locale: string;
  key: string;
  value: string;
  updatedAt: string;
}

type Tab = "konfig" | "kurser" | "tekster";

export default function ValutaSprak() {
  const [tab, setTab] = useState<Tab>("konfig");
  const [selectedFrontId, setSelectedFrontId] = useState<string>("");

  const frontsQuery = useQuery({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });

  const fronts = frontsQuery.data ?? [];
  const activeFrontId = selectedFrontId || fronts.find(f => f.isDefault)?.id || fronts[0]?.id || "";

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Multi-front"
      pageCrumbs={["matrixCORE", "Multi-front", t("valutaSprak:valutaOgSpraak")]}
      pageTitle={t("valutaSprak:valutaOgSpraak")}
      pageSubtitle={t("valutaSprak:perFrontKonfigAvStoettede")}
      nav={matrixcoreNav("valuta-sprak")}
      accent={accent}
      activeHub="matrixcore"
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title={t("valutaSprak:velgFront")} className="col-span-3">
          {frontsQuery.isLoading ? <LoadingPanel /> : frontsQuery.error ? (
            <ErrorBanner detail={describeError(frontsQuery.error)} />
          ) : (
            <ul className="space-y-1" data-testid="list-fronts">
              {fronts.map(f => (
                <li key={f.id}>
                  <button
                    type="button"
                    data-testid={`button-select-front-${f.id}`}
                    onClick={() => setSelectedFrontId(f.id)}
                    className={`w-full text-left px-3 py-2 rounded ${activeFrontId === f.id ? "bg-cyan-900/40 text-cyan-100" : "hover:bg-zinc-800/40 text-zinc-300"}`}
                  >
                    <div className="text-sm font-medium">{f.name}</div>
                    <div className="text-xs opacity-60">{f.slug}{f.isDefault ? " · default" : ""}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="col-span-9 space-y-4">
          <div className="flex gap-2 border-b border-zinc-800">
            {(["konfig", "kurser", "tekster"] as Tab[]).map(t => (
              <button
                key={t}
                type="button"
                data-testid={`tab-${t}`}
                onClick={() => setTab(t)}
                className={`px-4 py-2 text-sm ${tab === t ? "border-b-2 border-cyan-400 text-cyan-100" : "text-zinc-400"}`}
              >
                {t === "konfig" ? "Konfig" : t === "kurser" ? "Kurser" : "Tekster"}
              </button>
            ))}
          </div>

          {tab === "konfig" && activeFrontId && <KonfigTab frontId={activeFrontId} />}
          {tab === "kurser" && <KurserTab />}
          {tab === "tekster" && activeFrontId && <TeksterTab frontId={activeFrontId} fronts={fronts} />}
        </div>
      </div>
    </NerveShell>
  );
}

function KonfigTab({ frontId }: { frontId: string }) {
  const qc = useQueryClient();
  const cfgQuery = useQuery({
    queryKey: ["/api/admin/i18n/fronts", frontId, "config"],
    queryFn: () => fetchJson<FrontLocaleConfig>(`/api/admin/i18n/fronts/${frontId}/config`),
  });
  const [draft, setDraft] = useState<FrontLocaleConfig | null>(null);
  const cfg = draft ?? cfgQuery.data ?? null;

  const save = useMutation({
    mutationFn: async (next: FrontLocaleConfig) => {
      const res = await apiRequest("PUT", `/api/admin/i18n/fronts/${frontId}/config`, next);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/i18n/fronts", frontId, "config"] });
      setDraft(null);
    },
  });

  if (cfgQuery.isLoading) return <LoadingPanel />;
  if (cfgQuery.error) return <ErrorBanner detail={describeError(cfgQuery.error)} />;
  if (!cfg) return null;

  const toggle = <T extends string>(arr: T[], val: T): T[] =>
    arr.includes(val) ? arr.filter(x => x !== val) : [...arr, val];

  return (
    <Card title="Locale-konfig">
      <div className="space-y-4 text-sm">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Base-valuta (regnskap)</label>
          <select
            data-testid="select-base-currency"
            value={cfg.baseCurrency}
            onChange={e => setDraft({ ...cfg, baseCurrency: e.target.value as Currency })}
            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
          >
            {SUPPORTED_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">{t("valutaSprak:stoettedeValutaerVisesIKassen")}</label>
          <div className="flex gap-2 flex-wrap">
            {SUPPORTED_CURRENCIES.map(c => (
              <label key={c} className="flex items-center gap-1 px-2 py-1 bg-zinc-900 rounded">
                <input
                  type="checkbox"
                  data-testid={`checkbox-currency-${c}`}
                  checked={cfg.supportedCurrencies.includes(c)}
                  onChange={() => setDraft({ ...cfg, supportedCurrencies: toggle(cfg.supportedCurrencies, c) })}
                />
                <span>{c}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">{t("valutaSprak:defaultSpraak")}</label>
          <select
            data-testid="select-default-locale"
            value={cfg.defaultLocale}
            onChange={e => setDraft({ ...cfg, defaultLocale: e.target.value as Locale })}
            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
          >
            {SUPPORTED_LOCALES.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">{t("valutaSprak:stoettedeSpraak")}</label>
          <div className="flex gap-2 flex-wrap">
            {SUPPORTED_LOCALES.map(l => (
              <label key={l} className="flex items-center gap-1 px-2 py-1 bg-zinc-900 rounded">
                <input
                  type="checkbox"
                  data-testid={`checkbox-locale-${l}`}
                  checked={cfg.supportedLocales.includes(l)}
                  onChange={() => setDraft({ ...cfg, supportedLocales: toggle(cfg.supportedLocales, l) })}
                />
                <span>{l}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">Kurs-modus</label>
          <div className="flex gap-3">
            {RATE_MODES.map(m => (
              <label key={m} className="flex items-center gap-2">
                <input
                  type="radio"
                  data-testid={`radio-rate-mode-${m}`}
                  checked={cfg.rateMode === m}
                  onChange={() => setDraft({ ...cfg, rateMode: m })}
                />
                <span>{m === "manual" ? "Manuelt satte kurser" : "ECB daglig (auto)"}</span>
              </label>
            ))}
          </div>
        </div>

        {cfg.rateMode === "manual" && (
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Manuelle kurser fra {cfg.baseCurrency} (faktor)</label>
            <div className="grid grid-cols-2 gap-2">
              {cfg.supportedCurrencies.filter(c => c !== cfg.baseCurrency).map(quote => (
                <label key={quote} className="flex items-center gap-2 text-xs">
                  <span className="w-16 text-zinc-400">{cfg.baseCurrency}→{quote}</span>
                  <input
                    data-testid={`input-manual-rate-${quote}`}
                    value={cfg.manualRates[quote] ?? ""}
                    onChange={e => {
                      const v = e.target.value;
                      const num = v === "" ? undefined : Number(v);
                      const next = { ...cfg.manualRates };
                      if (num == null || !Number.isFinite(num) || num <= 0) delete next[quote];
                      else next[quote] = num;
                      setDraft({ ...cfg, manualRates: next });
                    }}
                    placeholder="0.085"
                    className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 font-mono"
                  />
                </label>
              ))}
            </div>
            <p className="text-[10px] text-zinc-500 mt-1">{t("valutaSprak:tommeFeltRegnesSomIkke")}</p>
          </div>
        )}

        <div className="flex gap-2 pt-2 border-t border-zinc-800">
          <button
            type="button"
            data-testid="button-save-config"
            disabled={!draft || save.isPending}
            onClick={() => draft && save.mutate(draft)}
            className="px-4 py-2 bg-cyan-700 hover:bg-cyan-600 rounded text-sm disabled:opacity-50"
          >
            {save.isPending ? t("valutaSprak:lagrer") : t("valutaSprak:lagre")}
          </button>
          {draft && (
            <button
              type="button"
              data-testid="button-discard-config"
              onClick={() => setDraft(null)}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 rounded text-sm"
            >
              Forkast endringer
            </button>
          )}
          {save.error && <ErrorBanner detail={describeError(save.error)} />}
        </div>
      </div>
    </Card>
  );
}

function KurserTab() {
  const qc = useQueryClient();
  const ratesQuery = useQuery({
    queryKey: ["/api/admin/i18n/rates"],
    queryFn: () => fetchJson<RateRow[]>("/api/admin/i18n/rates"),
  });
  // Task #942 — invalidér både siste-kurser og historikk-cachen så
  // revisjons-panelet umiddelbart viser nye rader etter sync/manuell skriv.
  const invalidateRates = () => {
    qc.invalidateQueries({ queryKey: ["/api/admin/i18n/rates"] });
    qc.invalidateQueries({ queryKey: ["/api/admin/i18n/rates/history"] });
  };
  const sync = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/i18n/rates/sync", {});
      return res.json();
    },
    onSuccess: invalidateRates,
  });
  const [form, setForm] = useState({ baseCurrency: "NOK", quoteCurrency: "EUR", rate: "0.085" });
  const manual = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/i18n/rates", form);
      return res.json();
    },
    onSuccess: invalidateRates,
  });

  return (
    <div className="space-y-4">
      <Card title="ECB-sync">
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="button-sync-ecb"
            onClick={() => sync.mutate()}
            disabled={sync.isPending}
            className="px-4 py-2 bg-cyan-700 hover:bg-cyan-600 rounded text-sm disabled:opacity-50"
          >
            {sync.isPending ? "Henter …" : t("valutaSprak:hentEcbKurserNaa")}
          </button>
          {sync.data && <span className="text-xs text-zinc-400" data-testid="text-sync-result">Hentet {sync.data.written} kurser ({sync.data.date ?? "ukjent dato"})</span>}
        </div>
      </Card>

      <Card title="Manuell override">
        <div className="grid grid-cols-4 gap-2 text-sm">
          <select data-testid="select-manual-base" className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
            value={form.baseCurrency} onChange={e => setForm({ ...form, baseCurrency: e.target.value })}>
            {SUPPORTED_CURRENCIES.map(c => <option key={c}>{c}</option>)}
          </select>
          <select data-testid="select-manual-quote" className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
            value={form.quoteCurrency} onChange={e => setForm({ ...form, quoteCurrency: e.target.value })}>
            {SUPPORTED_CURRENCIES.map(c => <option key={c}>{c}</option>)}
          </select>
          <input
            data-testid="input-manual-rate"
            value={form.rate}
            onChange={e => setForm({ ...form, rate: e.target.value })}
            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
            placeholder="rate"
          />
          <button
            type="button"
            data-testid="button-save-manual-rate"
            onClick={() => manual.mutate()}
            disabled={manual.isPending}
            className="px-3 py-1 bg-zinc-700 hover:bg-zinc-600 rounded text-sm disabled:opacity-50"
          >
            {t("valutaSprak:lagreKurs")}
          </button>
        </div>
      </Card>

      <Card title="Siste kurser">
        {ratesQuery.isLoading ? <LoadingPanel /> : ratesQuery.error ? (
          <ErrorBanner detail={describeError(ratesQuery.error)} />
        ) : (
          <table className="w-full text-sm" data-testid="table-rates">
            <thead className="text-xs text-zinc-400">
              <tr><th className="text-left p-1">Par</th><th className="text-right p-1">Kurs</th><th className="text-left p-1">Kilde</th><th className="text-left p-1">Dato</th></tr>
            </thead>
            <tbody>
              {(ratesQuery.data ?? []).map(r => (
                <tr key={r.id} className="border-t border-zinc-800" data-testid={`row-rate-${r.baseCurrency}-${r.quoteCurrency}`}>
                  <td className="p-1">{r.baseCurrency} → {r.quoteCurrency}</td>
                  <td className="p-1 text-right font-mono">{Number(r.rate).toFixed(6)}</td>
                  <td className="p-1">{r.source}</td>
                  <td className="p-1">{r.effectiveDate}</td>
                </tr>
              ))}
              {(ratesQuery.data ?? []).length === 0 && (
                <tr><td colSpan={4} className="p-4 text-center text-zinc-500">{t("valutaSprak:ingenKurserLagretKjoerEcb")}</td></tr>
              )}
            </tbody>
          </table>
        )}
      </Card>

      <KursHistorikk />
    </div>
  );
}

// Task #942 — Historikk-panel for revisjon. Viser alle ECB/manuelle rader
// (read-only) per valuta-par og dato-intervall, slik at finansteamet kan
// finne hvilken kurs som var aktiv da en gammel ordre / refusjon ble
// bokført. CSV-eksport for regnskap.
function KursHistorikk() {
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  // Task #1438 — Deep-link fra ordre-detaljen: ?base=&quote=&from=&to=&highlight=
  // Pre-fyller filter slik at den aktuelle raden faktisk dukker opp i tabellen,
  // og highlighter raden med en bakgrunns-pulse + scroll-into-view.
  const initialParams = useMemo(() => {
    if (typeof window === "undefined") return null;
    const sp = new URLSearchParams(window.location.search);
    const has = sp.has("base") || sp.has("quote") || sp.has("from") || sp.has("to") || sp.has("highlight");
    if (!has) return null;
    return {
      base: sp.get("base") ?? "",
      quote: sp.get("quote") ?? "",
      from: sp.get("from") ?? "",
      to: sp.get("to") ?? "",
      highlight: sp.get("highlight") ?? "",
    };
  }, []);
  const [filter, setFilter] = useState<{ base: string; quote: string; from: string; to: string }>({
    base: initialParams?.base ?? "",
    quote: initialParams?.quote ?? "",
    from: initialParams?.from || monthAgo,
    to: initialParams?.to || today,
  });
  const highlightId = initialParams?.highlight ?? "";
  const highlightRef = useRef<HTMLTableRowElement | null>(null);
  // Task #1439 — la regnskap velge om CSV skal inkludere ordre-kolonne, og
  // fyr alltid include_orders i JSON så "Vis ordre"-knappen kan vise antall
  // berørte ordrer per rad.
  const [includeOrdersInCsv, setIncludeOrdersInCsv] = useState(false);

  const params = useMemo(() => {
    const sp = new URLSearchParams();
    if (filter.base) sp.set("base", filter.base);
    if (filter.quote) sp.set("quote", filter.quote);
    if (filter.from) sp.set("from", filter.from);
    if (filter.to) sp.set("to", filter.to);
    sp.set("limit", "2000");
    return sp.toString();
  }, [filter]);

  const historyQuery = useQuery({
    queryKey: ["/api/admin/i18n/rates/history", params, "with_orders"],
    queryFn: () => fetchJson<RateRow[]>(`/api/admin/i18n/rates/history?${params}&include_orders=true`),
  });

  const csvHref = `/api/admin/i18n/rates/history?${params}&format=csv${includeOrdersInCsv ? "&include_orders=true" : ""}`;

  // Beregner sluttdato (inklusiv) for "Vis ordre"-lenken: dagen før neste
  // kurs for samme par. Hvis ingen senere kurs, bruker vi dagens dato slik
  // at filteret er endelig snarere enn åpent.
  function endDateForRow(r: RateRow): string {
    if (r.validUntil) {
      const d = new Date(r.validUntil + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    }
    return today;
  }
  function ordersHref(r: RateRow): string {
    const sp = new URLSearchParams();
    sp.append("displayCurrency", r.quoteCurrency);
    sp.set("dateFrom", r.effectiveDate);
    sp.set("dateTo", endDateForRow(r));
    return `/admin/nettbutikk/ordre?${sp.toString()}`;
  }

  // Scroll/highlight til riktig rad så snart historikken er lastet og
  // raden er synlig i tabellen.
  useEffect(() => {
    if (!highlightId) return;
    if (!historyQuery.data) return;
    const found = historyQuery.data.some(r => r.id === highlightId);
    if (!found) return;
    const t = setTimeout(() => {
      highlightRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    return () => clearTimeout(t);
  }, [highlightId, historyQuery.data]);

  return (
    <Card title="Historikk (revisjon)">
      <div className="grid grid-cols-12 gap-2 mb-3 text-sm items-end">
        <label className="col-span-2 flex flex-col">
          <span className="text-xs text-zinc-400 mb-1">Base</span>
          <select
            data-testid="select-history-base"
            value={filter.base}
            onChange={e => setFilter({ ...filter, base: e.target.value })}
            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
          >
            <option value="">(alle)</option>
            {SUPPORTED_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="col-span-2 flex flex-col">
          <span className="text-xs text-zinc-400 mb-1">Quote</span>
          <select
            data-testid="select-history-quote"
            value={filter.quote}
            onChange={e => setFilter({ ...filter, quote: e.target.value })}
            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
          >
            <option value="">(alle)</option>
            {SUPPORTED_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="col-span-3 flex flex-col">
          <span className="text-xs text-zinc-400 mb-1">Fra dato</span>
          <input
            type="date"
            data-testid="input-history-from"
            value={filter.from}
            onChange={e => setFilter({ ...filter, from: e.target.value })}
            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
          />
        </label>
        <label className="col-span-3 flex flex-col">
          <span className="text-xs text-zinc-400 mb-1">Til dato</span>
          <input
            type="date"
            data-testid="input-history-to"
            value={filter.to}
            onChange={e => setFilter({ ...filter, to: e.target.value })}
            className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
          />
        </label>
        <a
          data-testid="link-history-csv"
          href={csvHref}
          className="col-span-2 text-center px-3 py-1 bg-zinc-700 hover:bg-zinc-600 rounded text-sm"
        >
          Last ned CSV
        </a>
      </div>
      <label className="flex items-center gap-2 text-xs text-zinc-400 mb-2">
        <input
          type="checkbox"
          data-testid="checkbox-include-orders"
          checked={includeOrdersInCsv}
          onChange={e => setIncludeOrdersInCsv(e.target.checked)}
        />
        <span>{t("valutaSprak:inkluderBeroerteOrdrenummerICsv")} <code>valid_until</code>, <code>order_count</code>, <code>order_numbers</code>)</span>
      </label>

      {historyQuery.isLoading ? <LoadingPanel /> : historyQuery.error ? (
        <ErrorBanner detail={describeError(historyQuery.error)} />
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-sm" data-testid="table-rates-history">
            <thead className="text-xs text-zinc-400 sticky top-0 bg-zinc-950">
              <tr>
                <th className="text-left p-1">Dato</th>
                <th className="text-left p-1">Par</th>
                <th className="text-right p-1">Kurs</th>
                <th className="text-left p-1">Kilde</th>
                <th className="text-left p-1">Hentet</th>
                <th className="text-right p-1">{t("valutaSprak:beroerteOrdre")}</th>
              </tr>
            </thead>
            <tbody>
              {(historyQuery.data ?? []).map(r => {
                const count = r.orderCount ?? 0;
                const tooltip = count > 0 && r.validUntil
                  ? `Aktiv ${r.effectiveDate} → ${r.validUntil} (eksklusiv)`
                  : count > 0
                    ? `Aktiv fra ${r.effectiveDate} (gjeldende kurs)`
                    : "Ingen ordrer brukte denne kursen";
                return (
                <tr
                  key={r.id}
                  id={`rate-${r.id}`}
                  ref={r.id === highlightId ? highlightRef : undefined}
                  className={`border-t border-zinc-800 ${r.id === highlightId ? "bg-cyan-900/40 ring-1 ring-cyan-500" : ""}`}
                  data-testid={`row-history-${r.id}`}
                >
                  <td className="p-1 font-mono text-xs">{r.effectiveDate}</td>
                  <td className="p-1">{r.baseCurrency} → {r.quoteCurrency}</td>
                  <td className="p-1 text-right font-mono">{Number(r.rate).toFixed(6)}</td>
                  <td className="p-1">{r.source}</td>
                  <td className="p-1 text-xs text-zinc-400">{r.fetchedAt ? new Date(r.fetchedAt).toLocaleString("nb-NO") : "—"}</td>
                  <td className="p-1 text-right">
                    {count > 0 ? (
                      <a
                        href={ordersHref(r)}
                        title={tooltip}
                        data-testid={`link-show-orders-${r.id}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-cyan-900/40 hover:bg-cyan-800/60 text-cyan-100 rounded text-xs"
                      >
                        Vis ordre ({count})
                      </a>
                    ) : (
                      <span className="text-xs text-zinc-600" data-testid={`text-no-orders-${r.id}`} title={tooltip}>—</span>
                    )}
                  </td>
                </tr>
                );
              })}
              {(historyQuery.data ?? []).length === 0 && (
                <tr><td colSpan={6} className="p-4 text-center text-zinc-500">Ingen rader for valgt filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[10px] text-zinc-500 mt-2">{t("valutaSprak:readOnlyHistoriskeRaderKan")}</p>
    </Card>
  );
}

function TeksterTab({ frontId, fronts }: { frontId: string; fronts: FrontLite[] }) {
  const qc = useQueryClient();
  const [scope, setScope] = useState<"front" | "global">("front");
  const [locale, setLocale] = useState<Locale>("nb-NO");
  const targetId = scope === "global" ? "global" : frontId;

  const stringsQuery = useQuery({
    queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale],
    queryFn: () => fetchJson<I18nRow[]>(`/api/admin/i18n/fronts/${targetId}/strings?locale=${locale}`),
  });
  const [form, setForm] = useState({ key: "", value: "" });
  const upsert = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", `/api/admin/i18n/fronts/${targetId}/strings`, { ...form, locale });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale] });
      setForm({ key: "", value: "" });
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/admin/i18n/strings/${id}`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/i18n/fronts", targetId, "strings", locale] }),
  });

  const frontName = useMemo(
    () => fronts.find(f => f.id === frontId)?.name ?? frontId,
    [fronts, frontId],
  );

  return (
    <Card title={`Tekster (${scope === "global" ? "Global fallback" : frontName} · ${locale})`}>
      <div className="flex gap-3 mb-3 text-sm">
        <select data-testid="select-scope" value={scope} onChange={e => setScope(e.target.value as "front" | "global")}
          className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1">
          <option value="front">Kun denne fronten</option>
          <option value="global">Global fallback</option>
        </select>
        <select data-testid="select-locale" value={locale} onChange={e => setLocale(e.target.value as Locale)}
          className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1">
          {SUPPORTED_LOCALES.map(l => <option key={l}>{l}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-12 gap-2 mb-3 text-sm">
        <input
          data-testid="input-string-key"
          placeholder="key (f.eks. checkout.pay)"
          value={form.key}
          onChange={e => setForm({ ...form, key: e.target.value })}
          className="col-span-4 bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
        />
        <input
          data-testid="input-string-value"
          placeholder="value"
          value={form.value}
          onChange={e => setForm({ ...form, value: e.target.value })}
          className="col-span-6 bg-zinc-900 border border-zinc-700 rounded px-2 py-1"
        />
        <button
          type="button"
          data-testid="button-upsert-string"
          onClick={() => upsert.mutate()}
          disabled={!form.key || !form.value || upsert.isPending}
          className="col-span-2 px-3 py-1 bg-cyan-700 hover:bg-cyan-600 rounded text-sm disabled:opacity-50"
        >
          {t("valutaSprak:lagre")}
        </button>
      </div>

      {stringsQuery.isLoading ? <LoadingPanel /> : stringsQuery.error ? (
        <ErrorBanner detail={describeError(stringsQuery.error)} />
      ) : (
        <table className="w-full text-sm" data-testid="table-strings">
          <thead className="text-xs text-zinc-400">
            <tr><th className="text-left p-1">{t("valutaSprak:noekkel")}</th><th className="text-left p-1">Verdi</th><th></th></tr>
          </thead>
          <tbody>
            {(stringsQuery.data ?? []).map(r => (
              <tr key={r.id} className="border-t border-zinc-800" data-testid={`row-string-${r.key}`}>
                <td className="p-1 font-mono text-xs">{r.key}</td>
                <td className="p-1">{r.value}</td>
                <td className="p-1 text-right">
                  <button
                    type="button"
                    data-testid={`button-delete-string-${r.id}`}
                    onClick={() => remove.mutate(r.id)}
                    className="text-xs text-red-400 hover:text-red-300"
                  >
                    {t("valutaSprak:slett")}
                  </button>
                </td>
              </tr>
            ))}
            {(stringsQuery.data ?? []).length === 0 && (
              <tr><td colSpan={3} className="p-4 text-center text-zinc-500">Ingen overstyringer for valgt locale.</td></tr>
            )}
          </tbody>
        </table>
      )}
    </Card>
  );
}
