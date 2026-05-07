import { useCallback, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { AdminEmptyState } from "./_states";
import { ProduktDetaljDrawerOverlay, ProduktRecord } from "./ProduktDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { useProducts, useProductStats, formatRelative, type ProductRow } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.blue;

const nav = nettbutikkNav("prod");

const GRADIENTS = [
  "from-amber-200 to-amber-500",
  "from-orange-200 to-orange-600",
  "from-rose-200 to-rose-500",
  "from-yellow-200 to-yellow-500",
  "from-sky-200 to-sky-500",
  "from-amber-100 to-rose-400",
  "from-amber-300 to-amber-700",
  "from-slate-200 to-slate-500",
];

function gradientFor(slug: string): string {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

function initialsFor(name: string): string {
  return name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "P";
}

function statusTone(s: string): "ok" | "warn" | "crit" | "neutral" {
  if (s === "active") return "ok";
  if (s === "draft") return "warn";
  if (s === "archived") return "crit";
  return "neutral";
}

function statusText(s: string): string {
  if (s === "active") return "Aktiv";
  if (s === "draft") return "Utkast";
  if (s === "archived") return t("produkter:utgaatt");
  return s;
}

// Task #1101 — `basePrice` lagres i mindre enhet (øre) av store-importen.
// Vi viser kr med norsk tallformat + valuta-suffiks. Tom pris vises som
// "—" slik at uimporterte produkter er tydelige (ikke "0 kr" som ville
// vært misvisende).
function formatPrice(basePrice: number | null | undefined, currency: string | null | undefined): string {
  if (basePrice === null || basePrice === undefined) return "—";
  const kr = basePrice / 100;
  const formatted = kr.toLocaleString("nb-NO", {
    minimumFractionDigits: kr % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${currency || "NOK"}`;
}

type SortMode = "updated" | "price-asc" | "price-desc";

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

export default function Produkter() {
  const productsQ = useProducts({ limit: 100 });
  const statsQ = useProductStats();

  const all = productsQ.data || [];
  const stats = statsQ.data;
  const [sortMode, setSortMode] = useState<SortMode>("updated");

  // Task #1101 — sortering på pris. Produkter uten basePrice plasseres
  // alltid sist (uavhengig av retning) slik at den importerte katalogen
  // er sammenligningsbar.
  const sorted = useMemo(() => {
    const copy = [...all];
    if (sortMode === "updated") {
      copy.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else {
      const dir = sortMode === "price-asc" ? 1 : -1;
      copy.sort((a, b) => {
        const av = a.basePrice;
        const bv = b.basePrice;
        if (av === null || av === undefined) return bv === null || bv === undefined ? 0 : 1;
        if (bv === null || bv === undefined) return -1;
        return (av - bv) * dir;
      });
    }
    return copy;
  }, [all, sortMode]);
  const visible = useMemo(() => sorted.slice(0, 8), [sorted]);

  const filterChips: { label: string; active?: boolean }[] = [
    { label: t("produkter:alle"), active: true },
    { label: t("produkter:aktive") },
    { label: "Utkast" },
    { label: t("produkter:utgaatt") },
  ];

  const recentlyUpdated = useMemo(() => {
    const sorted = [...all].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return sorted.slice(0, 5);
  }, [all]);

  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const p = all.find((x: ProductRow) => x.id === id);
    if (!p) return null;
    return { id: p.id, navn: p.name, sku: p.slug, pris: formatPrice(p.basePrice, p.currency), lager: statusText(p.status), initialer: initialsFor(p.name), grad: gradientFor(p.slug) };
  }, [all]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Produkter"]}
      pageTitle={t("produkter:produkter")}
      pageSubtitle={stats ? `${stats.total} produkter i katalogen` : "Henter katalog…"}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-importer">↧ Importer CSV</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-nytt-produkt">+ Nytt produkt</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{t("produkter:produkter")}</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          {stats ? t("produkter:statsSummary", { total: stats.total, active: stats.active, draft: stats.draft, archived: stats.archived }) : t("produkter:henterStatistikk")}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label={t("produkter:produkter")} value={stats ? String(stats.total) : "—"} sub={t("produkter:iKatalogen")} delta={stats ? t("produkter:activePublisert", { count: stats.active }) : t("produkter:henter")} deltaTone={stats ? "up" : "neutral"} icon="▣" />
        <KpiCard accent={accent} label="AKTIVE" value={stats ? String(stats.active) : "—"} sub="publisert" delta={stats && stats.total ? `${Math.round((stats.active / stats.total) * 100)}% av katalog` : ""} deltaTone="up" icon="●" />
        <KpiCard accent={accent} label="UTKAST" value={stats ? String(stats.draft) : "—"} sub="venter publisering" delta={stats && stats.draft > 0 ? t("produkter:kreverOppfoelging") : "ingen utkast"} deltaTone={stats && stats.draft > 0 ? "neutral" : "up"} icon="✎" />
        <KpiCard accent={accent} label={t("produkter:uTGaaTT")} value={stats ? String(stats.archived) : "—"} sub="ute av sortiment" delta={stats && stats.archived > 0 ? "arkivert" : "ingen arkiverte"} deltaTone="neutral" icon="◯" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "PRODUKT-FORSLAG",
            text: statsQ.isError ? "Produktstatistikk utilgjengelig" : (statsQ.isSuccess ? (stats!.draft > 0 ? `${stats!.draft} produkter venter publisering` : "Ingen utkast — katalog er oppdatert") : "Henter katalogdata…"),
            sub: statsQ.isError ? `Feil: ${(statsQ.error as Error).message}` : "Gå gjennom utkast og publiser klare produkter for å øke synlighet.", onClick: goto("rapport"), testId: "ai-prod-0" },
          { tone: "advarsel", label: "INNHOLD",
            text: statsQ.isError ? "Innholdsstatus utilgjengelig" : (statsQ.isSuccess ? (stats!.total > 0 ? `Sjekk at alle ${stats!.active} aktive produkter har bilde og beskrivelse` : "Ingen produkter ennå") : "Henter katalogdata…"),
            sub: statsQ.isError ? `Feil: ${(statsQ.error as Error).message}` : "Manglende innhold reduserer konverteringsrate på produktsiden.", onClick: goto("prod"), testId: "ai-prod-1" },
        ]}
      />

      <Card title="Katalog" subtitle={all.length ? `${visible.length} av ${all.length} produkter viste — bla videre eller filtrer` : "Henter…"} className="col-span-12"
        action={
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-slate-200 rounded-md px-2 py-1 text-[11px] text-slate-500">
              <span className="mr-1.5">⌕</span>
              <input
                className="outline-none w-40 placeholder:text-slate-400"
                placeholder={t("produkter:soekNavnEllerSlug")}
                data-testid="input-sok-produkt"
              />
            </div>
            <div className="flex gap-1.5">
              {filterChips.map((c, i) => (
                <button
                  key={i}
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${c.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  data-testid={`chip-status-${c.label.toLowerCase()}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-200">
              <span className="text-[10px] uppercase tracking-wide text-slate-400 mr-1">Sortér</span>
              {([
                { key: "updated", label: "Sist endret" },
                { key: "price-asc", label: "Pris ↑" },
                { key: "price-desc", label: "Pris ↓" },
              ] as { key: SortMode; label: string }[]).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSortMode(opt.key)}
                  className={`text-[11px] px-2.5 py-1 rounded-full border ${sortMode === opt.key ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  data-testid={`chip-sort-${opt.key}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        }
      >
        {productsQ.isLoading && <StateNote testId="state-prod-loading">Henter produktkatalog…</StateNote>}
        {productsQ.error && <StateNote testId="state-prod-error">Kunne ikke hente produkter: {String((productsQ.error as Error).message)}</StateNote>}
        {!productsQ.isLoading && !productsQ.error && visible.length === 0 && (
          <AdminEmptyState />
        )}
        {visible.length > 0 && (
          <div className="grid grid-cols-4 gap-3">
            {visible.map((p) => {
              const init = initialsFor(p.name);
              const grad = gradientFor(p.slug);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setValgtProdukt({ id: p.id, navn: p.name, sku: p.slug, pris: formatPrice(p.basePrice, p.currency), lager: statusText(p.status), initialer: init, grad }, p.id)}
                  className="text-left border border-slate-200 rounded-md p-3 hover:border-slate-300 transition bg-white"
                  data-testid={`card-produkt-${p.id}`}
                >
                  <div className={`relative w-full aspect-square rounded-md bg-gradient-to-br ${grad} grid place-items-center mb-3 overflow-hidden`}>
                    {p.primaryImageUrl ? (
                      <img
                        src={p.primaryImageUrl}
                        alt={p.name}
                        loading="lazy"
                        className="absolute inset-0 w-full h-full object-cover"
                        data-testid={`img-produkt-${p.id}`}
                      />
                    ) : (
                      <>
                        <span className="text-white text-2xl font-bold tracking-tight drop-shadow-sm">{init}</span>
                        <span
                          className="absolute bottom-1 right-1 text-[9px] uppercase tracking-wider bg-white/90 text-slate-600 rounded px-1.5 py-0.5 font-semibold"
                          data-testid={`badge-no-image-${p.id}`}
                        >
                          Mangler bilde
                        </span>
                      </>
                    )}
                  </div>
                  <div className="font-medium text-sm text-slate-800 truncate">{p.name}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">slug: {p.slug}</div>
                  <div
                    className={`mt-1.5 text-sm font-semibold ${p.basePrice === null || p.basePrice === undefined ? "text-slate-400" : "text-slate-800"}`}
                    data-testid={`text-pris-${p.id}`}
                  >
                    {formatPrice(p.basePrice, p.currency)}
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="text-[11px] text-slate-500">{formatRelative(p.updatedAt)}</div>
                    <StatusPill tone={statusTone(p.status)}>{statusText(p.status)}</StatusPill>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Sist oppdatert" subtitle="5 nyeste endringer" className="col-span-12">
        {recentlyUpdated.length === 0 && <StateNote testId="state-updated-empty">{t("produkter:ingenOppdateringerAaVise")}</StateNote>}
        {recentlyUpdated.length > 0 && (
          <ul className="space-y-2.5">
            {recentlyUpdated.map((r, i) => (
              <li key={r.id} className="flex items-center gap-2.5 pb-2.5 border-b border-slate-50 last:border-0 last:pb-0" data-testid={`row-oppdatering-${i}`}>
                {r.primaryImageUrl ? (
                  <img
                    src={r.primaryImageUrl}
                    alt={r.name}
                    loading="lazy"
                    className="w-9 h-9 rounded object-cover border border-slate-100 shrink-0"
                    data-testid={`img-oppdatering-${r.id}`}
                  />
                ) : (
                  <div
                    className={`w-9 h-9 rounded bg-gradient-to-br ${gradientFor(r.slug)} grid place-items-center shrink-0`}
                    data-testid={`placeholder-oppdatering-${r.id}`}
                  >
                    <span className="text-white text-[10px] font-bold tracking-tight">{initialsFor(r.name)}</span>
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{r.name}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">slug: {r.slug} · {formatRelative(r.updatedAt)}</div>
                </div>
                <div
                  className={`text-[12px] tabular-nums ${r.basePrice === null || r.basePrice === undefined ? "text-slate-400" : "text-slate-700 font-medium"}`}
                  data-testid={`text-pris-oppdatering-${r.id}`}
                >
                  {formatPrice(r.basePrice, r.currency)}
                </div>
                <StatusPill tone={statusTone(r.status)}>{statusText(r.status)}</StatusPill>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </NerveShell>
    {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    </>
  );
}
