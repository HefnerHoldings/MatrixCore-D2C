import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatCurrency } from "@/lib/admin-utils";
import { motion } from "framer-motion";
import {
  BarChart3,
  Globe,
  GitBranch,
  Clock,
  Users,
  TrendingUp,
  Repeat,
  CalendarDays,
  Brain,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const dayNames = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];

function SectionCard({ title, subtitle, icon: Icon, tooltip, children }: {
  title: string; subtitle: string; icon: any; tooltip?: string; children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="border border-stone-200 rounded-lg p-5 bg-white"
    >
      <div className="flex items-center gap-3 mb-4">
        <div className="w-8 h-8 bg-stone-100 flex items-center justify-center rounded">
          <Icon size={14} className="text-stone-500" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-1.5">
            {title}
            {tooltip && <InfoTooltip text={tooltip} size={12} />}
          </h3>
          <p className="text-[11px] text-stone-500">{subtitle}</p>
        </div>
      </div>
      {children}
    </motion.div>
  );
}

function MiniTable({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-stone-200">
            {headers.map((h, i) => (
              <th key={i} className={`py-2 text-[11px] font-semibold text-stone-500 uppercase tracking-wider ${i === 0 ? "text-left" : "text-right"} px-2`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-b border-stone-100 hover:bg-stone-50">
              {row.map((cell, ci) => (
                <td key={ci} className={`py-2 px-2 ${ci === 0 ? "text-left text-stone-700 font-medium" : "text-right tabular-nums text-stone-600"} text-[13px]`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EmptySection({ text }: { text: string }) {
  return <p className="text-sm text-stone-500 text-center py-6">{text}</p>;
}

function ErrorSection() {
  return <p className="text-sm text-red-400 text-center py-6">Kunne ikke laste data. Prøv igjen senere.</p>;
}

export function AdvancedAnalyticsTab() {
  const [days, setDays] = useState("30");
  const daysNum = parseInt(days);

  const { data: cohorts, isLoading: cohortsLoading, isError: cohortsError } = useQuery({
    queryKey: ["cohorts", daysNum],
    queryFn: () => apiRequest<any>(`/api/analytics/cohorts?days=${daysNum}`),
    retry: 1,
  });

  const { data: geo, isLoading: geoLoading, isError: geoError } = useQuery({
    queryKey: ["geo", daysNum],
    queryFn: () => apiRequest<any>(`/api/analytics/geo?days=${daysNum}`),
    retry: 1,
  });

  const { data: attribution, isLoading: attrLoading, isError: attrError } = useQuery({
    queryKey: ["attribution", daysNum],
    queryFn: () => apiRequest<any>(`/api/analytics/attribution?days=${daysNum}`),
    retry: 1,
  });

  const { data: behavior, isLoading: behaviorLoading, isError: behaviorError } = useQuery({
    queryKey: ["behavior", daysNum],
    queryFn: () => apiRequest<any>(`/api/analytics/behavior?days=${daysNum}`),
    retry: 1,
  });

  const { data: retention, isLoading: retentionLoading, isError: retentionError } = useQuery({
    queryKey: ["retention", daysNum * 3],
    queryFn: () => apiRequest<any>(`/api/analytics/retention?days=${daysNum * 3}`),
    retry: 1,
  });

  const { data: intelligence, isLoading: intelLoading, isError: intelError } = useQuery({
    queryKey: ["customer-intelligence"],
    queryFn: () => apiRequest<any>("/api/analytics/customer-intelligence"),
    retry: 1,
  });

  const fmt = (n: number | null | undefined) => {
    if (n == null || isNaN(n as number)) return "0";
    return (n as number).toLocaleString("nb-NO");
  };

  return (
    <div className="space-y-6" data-testid="advanced-analytics-tab">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Avansert analyse</h2>
          <p className="text-sm text-stone-500">Kohorter, geografi, attribusjon, atferd, retensjon og kundeintelligens</p>
        </div>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-36 h-9 text-xs border-stone-300 bg-stone-50 text-stone-700" data-testid="select-days-advanced">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Siste 7 dager</SelectItem>
            <SelectItem value="14">Siste 14 dager</SelectItem>
            <SelectItem value="30">Siste 30 dager</SelectItem>
            <SelectItem value="90">Siste 90 dager</SelectItem>
            <SelectItem value="180">Siste 180 dager</SelectItem>
            <SelectItem value="365">Siste 365 dager</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <SectionCard title="Kohorte-analyse" subtitle="Ukentlige kohorter etter kilde" icon={BarChart3} tooltip="Grupperer besøkende etter uke og kilde for å vise konverteringsrate over tid.">
          {cohortsLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : cohortsError ? (
            <ErrorSection />
          ) : cohorts?.cohorts?.length > 0 ? (
            <MiniTable
              headers={["Uke", "Kilde", "Sesjoner", "Besøkende", "Ordre", "Konv.rate"]}
              rows={cohorts.cohorts.slice(0, 15).map((c: any) => [
                c.week, c.source, fmt(c.sessions), fmt(c.visitors), c.orders, `${c.conversionRate}%`
              ])}
            />
          ) : (
            <EmptySection text="Ingen kohortedata ennå" />
          )}
        </SectionCard>

        <SectionCard title="Geografisk fordeling" subtitle="Besøkende og ordre per region" icon={Globe} tooltip="Viser hvor besøkende og kunder befinner seg geografisk.">
          {geoLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : geoError ? (
            <ErrorSection />
          ) : geo?.regions?.length > 0 ? (
            <>
              <MiniTable
                headers={["By", "Region", "Besøkende", "Sesjoner"]}
                rows={geo.regions.slice(0, 10).map((r: any) => [
                  r.city, r.region, fmt(r.visitors), fmt(r.sessions)
                ])}
              />
              {geo.ordersByCity?.length > 0 && (
                <div className="mt-4 pt-4 border-t border-stone-200">
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Ordre per by</p>
                  <MiniTable
                    headers={["By", "Ordre", "Omsetning"]}
                    rows={geo.ordersByCity.slice(0, 8).map((o: any) => [
                      o.city, o.orders, formatCurrency(o.revenue)
                    ])}
                  />
                </div>
              )}
            </>
          ) : (
            <EmptySection text="Ingen geografisk data ennå" />
          )}
        </SectionCard>

        <SectionCard title="Multi-touch attribusjon" subtitle="Første og siste berøringspunkt" icon={GitBranch} tooltip="Sammenligner første og siste trafikkilde før kjøp for å forstå kundereisen.">
          {attrLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : attrError ? (
            <ErrorSection />
          ) : attribution ? (
            <div className="space-y-4">
              {attribution.firstTouch?.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Første berøring</p>
                  <MiniTable
                    headers={["Kilde", "Ordre", "Omsetning"]}
                    rows={attribution.firstTouch.map((f: any) => [
                      f.source, f.orders, formatCurrency(f.revenue)
                    ])}
                  />
                </div>
              )}
              {attribution.lastTouch?.length > 0 && (
                <div className="pt-3 border-t border-stone-200">
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Siste berøring</p>
                  <MiniTable
                    headers={["Kilde", "Ordre", "Omsetning"]}
                    rows={attribution.lastTouch.map((l: any) => [
                      l.source, l.orders, formatCurrency(l.revenue)
                    ])}
                  />
                </div>
              )}
            </div>
          ) : (
            <EmptySection text="Ingen attribusjonsdata ennå" />
          )}
        </SectionCard>

        <SectionCard title="Tid til kjøp" subtitle="Tid fra første besøk til ordre" icon={Clock} tooltip="Hvor lang tid det tar fra første besøk til kunden gjennomfører et kjøp.">
          {attrLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : attrError ? (
            <ErrorSection />
          ) : attribution?.timeToConvert?.length > 0 ? (
            <MiniTable
              headers={["Kilde", "Snitt tid", "Min", "Maks", "Ordre"]}
              rows={attribution.timeToConvert.map((t: any) => {
                const fmtTime = (ms: number) => {
                  const hrs = Math.floor(ms / 3600000);
                  if (hrs < 1) return `${Math.round(ms / 60000)} min`;
                  if (hrs < 24) return `${hrs} t`;
                  return `${Math.round(hrs / 24)} d`;
                };
                return [t.source, fmtTime(t.avgTimeMs), fmtTime(t.minTimeMs), fmtTime(t.maxTimeMs), t.orders];
              })}
            />
          ) : (
            <EmptySection text="Ingen konverteringstiddata ennå" />
          )}
        </SectionCard>

        <SectionCard title="Returrate per kanal" subtitle="Besøkende som kommer tilbake" icon={Repeat} tooltip="Andel besøkende fra hver kilde som returnerer til nettstedet.">
          {attrLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : attrError ? (
            <ErrorSection />
          ) : attribution?.returnRate?.length > 0 ? (
            <MiniTable
              headers={["Kilde", "Totalt", "Returnerer", "Returrate"]}
              rows={attribution.returnRate.map((r: any) => [
                r.source, fmt(r.totalVisitors), fmt(r.returningVisitors), `${r.returnRate}%`
              ])}
            />
          ) : (
            <EmptySection text="Ingen returratedata ennå" />
          )}
        </SectionCard>

        <SectionCard title="Atferdsanalyse" subtitle="Tid på side, scroll og CTA-klikk" icon={TrendingUp} tooltip="Analyse av brukeratferd: tid på side, CTA-klikk, og forskjeller mellom kjøpere og ikke-kjøpere.">
          {behaviorLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : behaviorError ? (
            <ErrorSection />
          ) : behavior ? (
            <div className="space-y-4">
              {behavior.timeOnPage?.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Tid på side (sek)</p>
                  <MiniTable
                    headers={["Side", "Snitt", "Kjøpere", "Ikke-kjøpere", "Vis."]}
                    rows={behavior.timeOnPage.slice(0, 8).map((t: any) => [
                      t.page.length > 30 ? t.page.slice(0, 30) + "…" : t.page,
                      Math.round(t.avgDuration / 1000),
                      Math.round(t.converterAvg / 1000),
                      Math.round(t.nonConverterAvg / 1000),
                      fmt(t.views),
                    ])}
                  />
                </div>
              )}
              {behavior.ctaClicks?.length > 0 && (
                <div className="pt-3 border-t border-stone-200">
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">CTA-klikk</p>
                  <MiniTable
                    headers={["CTA", "Side", "Klikk"]}
                    rows={behavior.ctaClicks.slice(0, 8).map((c: any) => [
                      c.ctaId, c.page.length > 20 ? c.page.slice(0, 20) + "…" : c.page, fmt(c.clicks)
                    ])}
                  />
                </div>
              )}
            </div>
          ) : (
            <EmptySection text="Ingen atferdsdata ennå" />
          )}
        </SectionCard>

        <SectionCard title="Retensjon og gjenkjøp" subtitle="Kundelojalitet og gjenkjøpsmønstre" icon={Users} tooltip="Viser gjenkjøpsrate, snitt dager mellom ordrer og månedlig retensjon.">
          {retentionLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : retentionError ? (
            <ErrorSection />
          ) : retention ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Kunder totalt", value: fmt(retention.summary?.totalCustomers || 0) },
                  { label: "Gjenkjøp", value: `${retention.summary?.repeatRate || 0}%` },
                  { label: "Snitt ordre/kunde", value: retention.summary?.avgOrdersPerCustomer || 0 },
                  { label: "Dager mellom", value: retention.summary?.avgDaysBetweenOrders || "–" },
                ].map((kpi, i) => (
                  <div key={i} className="bg-stone-50 border border-stone-200 rounded p-3 text-center">
                    <p className="text-[10px] text-stone-500 uppercase tracking-wider">{kpi.label}</p>
                    <p className="text-lg font-bold text-stone-900 tabular-nums mt-1">{kpi.value}</p>
                  </div>
                ))}
              </div>

              {retention.monthlyRetention?.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Månedlig retensjon</p>
                  <MiniTable
                    headers={["Måned", "Nye", "Returnerer", "Ordre", "Omsetning"]}
                    rows={retention.monthlyRetention.map((m: any) => [
                      m.month, m.newCustomers, m.returningCustomers, m.orders, formatCurrency(m.revenue)
                    ])}
                  />
                </div>
              )}

              {retention.topCustomers?.length > 0 && (
                <div className="pt-3 border-t border-stone-200">
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Topp kunder</p>
                  <MiniTable
                    headers={["Telefon", "Ordre", "Omsetning", "Dager mellom"]}
                    rows={retention.topCustomers.map((c: any) => [
                      c.phone, c.orders, formatCurrency(c.revenue), c.avgDaysBetween ?? "–"
                    ])}
                  />
                </div>
              )}
            </div>
          ) : (
            <EmptySection text="Ingen retensjonsdata ennå" />
          )}
        </SectionCard>

        <SectionCard title="Sesongmønstre" subtitle="Når kundene handler" icon={CalendarDays} tooltip="Viser hvilke ukedager som har flest ordrer for å optimalisere kampanjetiming.">
          {retentionLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : retentionError ? (
            <ErrorSection />
          ) : retention?.seasonal?.length > 0 ? (
            <div>
              <div className="grid grid-cols-7 gap-1 mb-3">
                {dayNames.map((d, i) => {
                  const dayData = retention.seasonal.filter((s: any) => s.dayOfWeek === i);
                  const totalOrders = dayData.reduce((sum: number, s: any) => sum + s.orders, 0);
                  const maxOrders = Math.max(...retention.seasonal.map((s: any) => s.orders), 1);
                  const intensity = totalOrders / maxOrders;
                  return (
                    <div key={d} className="text-center">
                      <p className="text-[10px] text-stone-500 mb-1">{d}</p>
                      <div
                        className="h-8 rounded"
                        style={{
                          backgroundColor: intensity > 0.5 ? `rgba(16, 185, 129, ${intensity})` : `rgba(120, 113, 108, ${0.1 + intensity * 0.3})`,
                        }}
                      />
                      <p className="text-[10px] tabular-nums text-stone-600 mt-1">{totalOrders}</p>
                    </div>
                  );
                })}
              </div>
              <p className="text-[10px] text-stone-500 text-center">Ordre per ukedag</p>
            </div>
          ) : (
            <EmptySection text="Ingen sesongdata ennå" />
          )}
        </SectionCard>

        <SectionCard title="RFM-segmentering" subtitle="Kundesegmenter basert på RFM-analyse" icon={Brain} tooltip="Recency, Frequency, Monetary – segmenterer kunder etter kjøpshistorikk og verdi.">
          {intelLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : intelError ? (
            <ErrorSection />
          ) : intelligence?.rfmSegments?.length > 0 ? (
            <div className="space-y-3">
              {intelligence.rfmSegments.map((seg: any, i: number) => {
                const colors: Record<string, string> = {
                  Champions: "bg-emerald-100 text-emerald-800 border-emerald-200",
                  Lojale: "bg-blue-100 text-blue-800 border-blue-200",
                  Nye: "bg-amber-100 text-amber-800 border-amber-200",
                  "I fare": "bg-orange-100 text-orange-800 border-orange-200",
                  Tapte: "bg-red-100 text-red-800 border-red-200",
                };
                return (
                  <div key={i} className={`flex items-center justify-between p-3 rounded border ${colors[seg.segment] || "bg-stone-100 text-stone-700 border-stone-200"}`}>
                    <div>
                      <span className="font-semibold text-sm">{seg.segment}</span>
                      <span className="text-[11px] ml-2 opacity-70">{seg.customers} kunder</span>
                    </div>
                    <div className="text-right text-[11px]">
                      <span className="font-medium">Snitt: {formatCurrency(seg.avgRevenue)}</span>
                      <span className="ml-3 opacity-70">{seg.avgOrders} ordre</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptySection text="Ingen RFM-data ennå" />
          )}
        </SectionCard>

        <SectionCard title="Prediktiv LTV" subtitle="Forventet kundeverdi basert på atferd" icon={TrendingUp} tooltip="Estimert kundelivstidsverdi basert på antall sider besøkt og kjøpsatferd.">
          {intelLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : intelError ? (
            <ErrorSection />
          ) : intelligence?.predictiveLTV?.length > 0 ? (
            <MiniTable
              headers={["Sider sett", "Snitt LTV", "Kunder", "Snitt ordre"]}
              rows={intelligence.predictiveLTV.map((p: any) => [
                p.pagesViewed, formatCurrency(p.avgLTV), p.customers, p.avgOrders
              ])}
            />
          ) : (
            <EmptySection text="Ingen LTV-data ennå" />
          )}
        </SectionCard>

        <SectionCard title="Lookalike-profiler" subtitle="Fellesnevnere blant kjøpere" icon={Users} tooltip="Identifiserer fellestrekk blant kjøpere for bedre målretting av annonser.">
          {intelLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse rounded" />
          ) : intelError ? (
            <ErrorSection />
          ) : intelligence?.lookalike?.length > 0 ? (
            <MiniTable
              headers={["Kilde", "Enhet", "By", "Snitt sider", "Kunder"]}
              rows={intelligence.lookalike.slice(0, 10).map((l: any) => [
                l.source, l.device, l.city, l.avgPages, l.customers
              ])}
            />
          ) : (
            <EmptySection text="Ingen lookalike-data ennå" />
          )}
        </SectionCard>
      </div>
    </div>
  );
}
