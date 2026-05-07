import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatKr } from "@/lib/admin-utils";
import { motion } from "framer-motion";
import {
  BarChart3, Globe, GitBranch, Clock, Users, TrendingUp,
  Repeat, CalendarDays, Brain, Monitor, Activity,
} from "lucide-react";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FullScreenHeader } from "@/components/admin/shared/FullScreenHeader";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip,
  PieChart, Pie, Cell, AreaChart, Area, CartesianGrid, Legend,
} from "recharts";

import { useTranslation } from "react-i18next";
const dayNames = [t("advancedAnalyticsTab:soen"), "Man", "Tir", "Ons", "Tor", "Fre", t("advancedAnalyticsTab:loer")];

const CHART_COLORS = ["#D4AF37", "#78716c", "#1C1C1C", "#a8a29e", "#d6d3d1", "#57534e"];
const GEO_COLORS = ["#D4AF37", "#B8941F", "#9A7B12", "#78716c", "#57534e"];

function SectionCard({ title, subtitle, icon: Icon, tooltip, children, className }: {
  title: string; subtitle: string; icon: any; tooltip?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`border border-stone-200 p-5 bg-white ${className || ""}`}
    >
      <div className="flex items-center gap-3 mb-4">
        <div className="w-8 h-8 bg-stone-100 flex items-center justify-center">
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
  return <p className="text-sm text-stone-400 text-center py-6">{t("advancedAnalyticsTab:kunneIkkeLasteDataProev")}</p>;
}

function DonutChart({ data, centerLabel }: { data: { name: string; value: number }[]; centerLabel?: string }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return <EmptySection text={t("advancedAnalyticsTab:ingenData")} />;

  return (
    <div className="flex items-center gap-4">
      <div className="relative" style={{ width: 140, height: 140 }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" cx="50%" cy="50%" innerRadius={40} outerRadius={65} paddingAngle={2} stroke="none">
              {data.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
            </Pie>
            <RTooltip formatter={(val: number) => `${val} (${Math.round(val / total * 100)}%)`} />
          </PieChart>
        </ResponsiveContainer>
        {centerLabel && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span className="text-xs font-bold text-stone-700">{centerLabel}</span>
          </div>
        )}
      </div>
      <div className="flex-1 space-y-1.5">
        {data.map((d, i) => (
          <div key={i} className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
              <span className="text-stone-700">{d.name}</span>
            </div>
            <span className="tabular-nums text-stone-500 font-medium">{d.value} ({total > 0 ? Math.round(d.value / total * 100) : 0}%)</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function NorwayGeoMap({ points }: { points: { city: string; lat: number; lon: number; visitors: number; sessions: number }[] }) {
  if (points.length === 0) return <EmptySection text={t("advancedAnalyticsTab:ingenGeografiskDataMedKoordinater")} />;

  const minLat = 57.5, maxLat = 71.5, minLon = 4, maxLon = 31;
  const width = 260, height = 340;

  const project = (lat: number, lon: number) => {
    const x = ((lon - minLon) / (maxLon - minLon)) * width;
    const y = height - ((lat - minLat) / (maxLat - minLat)) * height;
    return { x, y };
  };

  const maxVisitors = Math.max(...points.map(p => p.visitors), 1);

  return (
    <div className="relative bg-stone-50 border border-stone-200 overflow-hidden" style={{ width, height }}>
      <svg width={width} height={height} className="absolute inset-0">
        <defs>
          <radialGradient id="glow">
            <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path
          d="M120,20 L140,30 L155,25 L170,35 L175,50 L180,65 L185,70 L175,85 L170,100 L165,115 L155,130 L145,145 L140,160 L135,175 L130,190 L125,205 L120,220 L115,235 L110,250 L105,260 L100,270 L95,275 L90,280 L85,290 L80,295 L75,300 L70,305 L65,300 L60,290 L55,280 L50,270 L55,255 L60,240 L65,225 L70,210 L75,195 L80,180 L85,165 L90,150 L95,135 L100,120 L105,105 L110,90 L115,75 L110,60 L105,45 L110,30 L120,20"
          fill="none" stroke="#d6d3d1" strokeWidth="1.5" opacity="0.5"
        />
        {points.map((p, i) => {
          const { x, y } = project(p.lat, p.lon);
          const radius = Math.max(4, Math.min(16, (p.visitors / maxVisitors) * 16));
          return (
            <g key={i}>
              <circle cx={x} cy={y} r={radius * 2.5} fill="url(#glow)" />
              <circle cx={x} cy={y} r={radius} fill="#D4AF37" opacity="0.85" stroke="#1C1C1C" strokeWidth="0.5" />
              <text x={x} y={y + radius + 10} textAnchor="middle" className="text-[9px] fill-stone-600 font-medium">{p.city}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-stone-200 px-3 py-2 text-xs">
      <p className="font-medium text-stone-900 mb-1">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} className="text-stone-600">
          <span style={{ color: p.color }}>{p.name}: </span>
          <span className="font-medium">{typeof p.value === 'number' && p.value > 1000 ? p.value.toLocaleString("nb-NO") : p.value}</span>
        </p>
      ))}
    </div>
  );
};

interface AdvancedAnalyticsTabProps {
  onBack?: () => void;
}

export function AdvancedAnalyticsTab({ onBack }: AdvancedAnalyticsTabProps = {}) {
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

  const { data: demographics, isLoading: demoLoading, isError: demoError } = useQuery({
    queryKey: ["demographics", daysNum],
    queryFn: () => apiRequest<any>(`/api/analytics/demographics?days=${daysNum}`),
    retry: 1,
  });

  const fmt = (n: number | null | undefined) => {
    if (n == null || isNaN(n as number)) return "0";
    return (n as number).toLocaleString("nb-NO");
  };

  const cohortChartData = cohorts?.cohorts?.reduce((acc: any[], c: any) => {
    const weekLabel = c.week.slice(5);
    let existing = acc.find((a: any) => a.week === weekLabel);
    if (!existing) {
      existing = { week: weekLabel };
      acc.push(existing);
    }
    existing[c.source || "direct"] = (existing[c.source || "direct"] || 0) + c.sessions;
    return acc;
  }, []) || [];

  const cohortSources = [...new Set(cohorts?.cohorts?.map((c: any) => c.source || "direct") || [])];

  return (
    <div className="space-y-6" data-testid="advanced-analytics-tab">
      {onBack && (
        <FullScreenHeader
          title="Avansert analyse"
          icon={<TrendingUp size={16} />}
          onBack={onBack}
        />
      )}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Avansert analyse</h2>
          <p className="text-sm text-stone-500">Kohorter, geografi, demografi, attribusjon og kundeintelligens</p>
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

        <SectionCard title="Trafikkilder" subtitle={t("advancedAnalyticsTab:fordelingAvBesoekendeEtterKilde")} icon={BarChart3} tooltip=t("advancedAnalyticsTab:viserHvorBesoekendeKommerFra")>
          {demoLoading ? (
            <div className="h-48 bg-stone-50 animate-pulse" />
          ) : demoError ? (
            <ErrorSection />
          ) : demographics?.trafficSources?.length > 0 ? (
            <div className="space-y-4">
              <div style={{ height: 200 }}>
                <ResponsiveContainer>
                  <BarChart data={demographics.trafficSources.slice(0, 8)} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                    <XAxis type="number" tick={{ fontSize: 10, fill: "#78716c" }} />
                    <YAxis type="category" dataKey="source" width={70} tick={{ fontSize: 10, fill: "#78716c" }} />
                    <RTooltip content={<CustomTooltip />} />
                    <Bar dataKey="visitors" name=t("advancedAnalyticsTab:besoekende") fill="#D4AF37" radius={[0, 2, 2, 0]} />
                    <Bar dataKey="orders" name="Ordre" fill="#1C1C1C" radius={[0, 2, 2, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <MiniTable
                headers={["Kilde", t("advancedAnalyticsTab:besoekende"), "Sesjoner", "Ordre", "Omsetning"]}
                rows={demographics.trafficSources.slice(0, 6).map((t: any) => [
                  t.source, fmt(t.visitors), fmt(t.sessions), t.orders, formatKr(t.revenue)
                ])}
              />
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenTrafikkdataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title="Geografisk fordeling" subtitle={t("advancedAnalyticsTab:besoekendePaaKartet")} icon={Globe} tooltip=t("advancedAnalyticsTab:viserHvorBesoekendeOgKunder")>
          {geoLoading || demoLoading ? (
            <div className="h-48 bg-stone-50 animate-pulse" />
          ) : geoError && demoError ? (
            <ErrorSection />
          ) : !geo?.regions?.length && !demographics?.geoPoints?.length ? (
            <EmptySection text=t("advancedAnalyticsTab:ingenGeografiskDataEnnaa") />
          ) : (
            <div className="flex flex-col lg:flex-row gap-4">
              <NorwayGeoMap points={demographics?.geoPoints || []} />
              <div className="flex-1">
                {geo?.regions?.length > 0 ? (
                  <>
                    <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Topp byer</p>
                    <MiniTable
                      headers={["By", t("advancedAnalyticsTab:besoekende"), "Sesjoner"]}
                      rows={geo.regions.slice(0, 8).map((r: any) => [
                        r.city, fmt(r.visitors), fmt(r.sessions)
                      ])}
                    />
                    {geo.ordersByCity?.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-stone-200">
                        <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Ordre per by</p>
                        <MiniTable
                          headers={["By", "Ordre", "Omsetning"]}
                          rows={geo.ordersByCity.slice(0, 5).map((o: any) => [
                            o.city, o.orders, formatKr(o.revenue)
                          ])}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <EmptySection text=t("advancedAnalyticsTab:ingenGeografiskDataEnnaa") />
                )}
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Enheter og plattformer" subtitle="Mobil, nettbrett og desktop" icon={Monitor} tooltip=t("advancedAnalyticsTab:fordelingAvBesoekendePaaEnhetstyper")>
          {demoLoading ? (
            <div className="h-48 bg-stone-50 animate-pulse" />
          ) : demoError ? (
            <ErrorSection />
          ) : (
            <div className="space-y-5">
              <div>
                <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-3">Enhetstype</p>
                <DonutChart data={demographics?.devices || []} centerLabel="Enheter" />
              </div>
              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-stone-200">
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Operativsystem</p>
                  {(demographics?.os || []).map((o: any, i: number) => (
                    <div key={i} className="flex items-center justify-between text-xs py-1">
                      <div className="flex items-center gap-1.5">
                        <div className="w-2 h-2" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                        <span className="text-stone-700">{o.name}</span>
                      </div>
                      <span className="tabular-nums text-stone-500">{o.value}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">Nettleser</p>
                  {(demographics?.browsers || []).map((b: any, i: number) => (
                    <div key={i} className="flex items-center justify-between text-xs py-1">
                      <div className="flex items-center gap-1.5">
                        <div className="w-2 h-2" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                        <span className="text-stone-700">{b.name}</span>
                      </div>
                      <span className="tabular-nums text-stone-500">{b.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Aktivitet per time" subtitle={t("advancedAnalyticsTab:naarErBesoekendeMestAktive")} icon={Activity} tooltip=t("advancedAnalyticsTab:viserSidevisningerFordeltPaaKlokkeslett")>
          {demoLoading ? (
            <div className="h-48 bg-stone-50 animate-pulse" />
          ) : demoError ? (
            <ErrorSection />
          ) : demographics?.hourlyActivity?.length > 0 ? (
            <div style={{ height: 200 }}>
              <ResponsiveContainer>
                <AreaChart data={demographics.hourlyActivity}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                  <XAxis dataKey="hour" tick={{ fontSize: 10, fill: "#78716c" }} tickFormatter={(h: number) => `${h}:00`} />
                  <YAxis tick={{ fontSize: 10, fill: "#78716c" }} />
                  <RTooltip content={<CustomTooltip />} labelFormatter={(h: number) => `Kl. ${h}:00`} />
                  <Area type="monotone" dataKey="views" name="Visninger" fill="#D4AF37" fillOpacity={0.2} stroke="#D4AF37" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenAktivitetsdataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title="Kohorte-analyse" subtitle="Sesjoner per uke og kilde" icon={BarChart3} tooltip=t("advancedAnalyticsTab:gruppererBesoekendeEtterUkeOg")>
          {cohortsLoading ? (
            <div className="h-48 bg-stone-50 animate-pulse" />
          ) : cohortsError ? (
            <ErrorSection />
          ) : cohorts?.cohorts?.length > 0 ? (
            <div className="space-y-4">
              {cohortChartData.length > 0 && (
                <div style={{ height: 200 }}>
                  <ResponsiveContainer>
                    <BarChart data={cohortChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis dataKey="week" tick={{ fontSize: 10, fill: "#78716c" }} />
                      <YAxis tick={{ fontSize: 10, fill: "#78716c" }} />
                      <RTooltip content={<CustomTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      {(cohortSources as string[]).map((s: string, i: number) => (
                        <Bar key={s} dataKey={s} name={s} stackId="a" fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <MiniTable
                headers={["Uke", "Kilde", "Sesjoner", t("advancedAnalyticsTab:besoekende"), "Ordre", "Konv.rate"]}
                rows={cohorts.cohorts.slice(0, 12).map((c: any) => [
                  c.week, c.source, fmt(c.sessions), fmt(c.visitors), c.orders, `${c.conversionRate}%`
                ])}
              />
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenKohortedataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title="Multi-touch attribusjon" subtitle={t("advancedAnalyticsTab:foersteOgSisteBeroeringspunkt")} icon={GitBranch} tooltip=t("advancedAnalyticsTab:sammenlignerFoersteOgSisteTrafikkilde")>
          {attrLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse" />
          ) : attrError ? (
            <ErrorSection />
          ) : attribution ? (
            <div className="space-y-4">
              {attribution.firstTouch?.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">{t("advancedAnalyticsTab:foersteBeroering")}</p>
                  <div style={{ height: 120 }}>
                    <ResponsiveContainer>
                      <BarChart data={attribution.firstTouch} layout="vertical">
                        <XAxis type="number" tick={{ fontSize: 10, fill: "#78716c" }} />
                        <YAxis type="category" dataKey="source" width={60} tick={{ fontSize: 10, fill: "#78716c" }} />
                        <RTooltip content={<CustomTooltip />} />
                        <Bar dataKey="orders" name="Ordre" fill="#D4AF37" radius={[0, 2, 2, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
              {attribution.lastTouch?.length > 0 && (
                <div className="pt-3 border-t border-stone-200">
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">{t("advancedAnalyticsTab:sisteBeroering")}</p>
                  <MiniTable
                    headers={["Kilde", "Ordre", "Omsetning"]}
                    rows={attribution.lastTouch.map((l: any) => [
                      l.source, l.orders, formatKr(l.revenue)
                    ])}
                  />
                </div>
              )}
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenAttribusjonsdataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title={t("advancedAnalyticsTab:tidTilKjoep")} subtitle={t("advancedAnalyticsTab:tidFraFoersteBesoekTil")} icon={Clock} tooltip=t("advancedAnalyticsTab:hvorLangTidDetTar")>
          {attrLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse" />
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
            <EmptySection text=t("advancedAnalyticsTab:ingenKonverteringstiddataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title="Returrate per kanal" subtitle={t("advancedAnalyticsTab:besoekendeSomKommerTilbake")} icon={Repeat} tooltip=t("advancedAnalyticsTab:andelBesoekendeFraHverKilde")>
          {attrLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse" />
          ) : attrError ? (
            <ErrorSection />
          ) : attribution?.returnRate?.length > 0 ? (
            <div className="space-y-3">
              {attribution.returnRate.map((r: any, i: number) => (
                <div key={i} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-700 font-medium">{r.source}</span>
                    <span className="tabular-nums text-stone-500">{r.returnRate}% ({r.returningVisitors}/{r.totalVisitors})</span>
                  </div>
                  <div className="w-full bg-stone-100 h-2">
                    <div className="h-2 bg-[#D4AF37] transition-all" style={{ width: `${Math.min(r.returnRate, 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenReturratedataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title="Atferdsanalyse" subtitle={t("advancedAnalyticsTab:tidPaaSideOgCta")} icon={TrendingUp} tooltip=t("advancedAnalyticsTab:analyseAvBrukeratferdTidPaa")>
          {behaviorLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse" />
          ) : behaviorError ? (
            <ErrorSection />
          ) : behavior ? (
            <div className="space-y-4">
              {behavior.timeOnPage?.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">{t("advancedAnalyticsTab:tidPaaSideKjoepereVs")}</p>
                  <div style={{ height: 180 }}>
                    <ResponsiveContainer>
                      <BarChart data={behavior.timeOnPage.slice(0, 6).map((t: any) => ({
                        page: t.page.length > 20 ? t.page.slice(0, 20) + "…" : t.page,
                        {t("advancedAnalyticsTab:kjoepereMathRoundTConverteravg")}
                        Andre: Math.round(t.nonConverterAvg / 1000),
                      }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis dataKey="page" tick={{ fontSize: 9, fill: "#78716c" }} angle={-20} textAnchor="end" height={50} />
                        <YAxis tick={{ fontSize: 10, fill: "#78716c" }} />
                        <RTooltip content={<CustomTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey=t("advancedAnalyticsTab:kjoepere") fill="#D4AF37" radius={[2, 2, 0, 0]} />
                        <Bar dataKey="Andre" fill="#d6d3d1" radius={[2, 2, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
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
            <EmptySection text=t("advancedAnalyticsTab:ingenAtferdsdataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title={t("advancedAnalyticsTab:retensjonOgGjenkjoep")} subtitle={t("advancedAnalyticsTab:kundelojalitetOgGjenkjoepsmoenstre")} icon={Users} tooltip=t("advancedAnalyticsTab:gjenkjoepsrateSnittDagerMellomOrdrer")>
          {retentionLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse" />
          ) : retentionError ? (
            <ErrorSection />
          ) : retention ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: t("advancedAnalyticsTab:kunderTotalt"), value: fmt(retention.summary?.totalCustomers || 0) },
                  { label: t("advancedAnalyticsTab:gjenkjoep"), value: `${retention.summary?.repeatRate || 0}%` },
                  { label: "Snitt ordre/kunde", value: retention.summary?.avgOrdersPerCustomer || 0 },
                  { label: "Dager mellom", value: retention.summary?.avgDaysBetweenOrders || "–" },
                ].map((kpi, i) => (
                  <div key={i} className="bg-stone-50 border border-stone-200 p-3 text-center">
                    <p className="text-[10px] text-stone-500 uppercase tracking-wider">{kpi.label}</p>
                    <p className="text-lg font-bold text-stone-900 tabular-nums mt-1">{kpi.value}</p>
                  </div>
                ))}
              </div>

              {retention.monthlyRetention?.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">{t("advancedAnalyticsTab:maanedligRetensjon")}</p>
                  <div style={{ height: 160 }}>
                    <ResponsiveContainer>
                      <BarChart data={retention.monthlyRetention}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#78716c" }} />
                        <YAxis tick={{ fontSize: 10, fill: "#78716c" }} />
                        <RTooltip content={<CustomTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="newCustomers" name="Nye" fill="#D4AF37" radius={[2, 2, 0, 0]} />
                        <Bar dataKey="returningCustomers" name="Returnerende" fill="#78716c" radius={[2, 2, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {retention.topCustomers?.length > 0 && (
                <div className="pt-3 border-t border-stone-200">
                  <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">{t("advancedAnalyticsTab:toppKunder")}</p>
                  <MiniTable
                    headers={["Telefon", "Ordre", "Omsetning", "Dager mellom"]}
                    rows={retention.topCustomers.map((c: any) => [
                      c.phone, c.orders, formatKr(c.revenue), c.avgDaysBetween ?? "–"
                    ])}
                  />
                </div>
              )}
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenRetensjonsdataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title={t("advancedAnalyticsTab:sesongmoenstre")} subtitle={t("advancedAnalyticsTab:naarKundeneHandlerDagTime")} icon={CalendarDays} tooltip=t("advancedAnalyticsTab:heatmapOverOrdreFordeltPaa") className="xl:col-span-2">
          {retentionLoading ? (
            <div className="h-48 bg-stone-50 animate-pulse" />
          ) : retentionError ? (
            <ErrorSection />
          ) : retention?.seasonal?.length > 0 ? (
            <div>
              <div className="overflow-x-auto">
                <div className="min-w-[600px]">
                  <div className="grid gap-0.5" style={{ gridTemplateColumns: "44px repeat(24, 1fr)" }}>
                    <div />
                    {Array.from({ length: 24 }, (_, h) => (
                      <div key={h} className="text-[9px] text-stone-400 text-center tabular-nums">{h}</div>
                    ))}
                    {dayNames.map((d, dayIdx) => {
                      const dayData = retention.seasonal.filter((s: any) => s.dayOfWeek === dayIdx);
                      const maxOrders = Math.max(...retention.seasonal.map((s: any) => s.orders), 1);
                      return (
                        <React.Fragment key={dayIdx}>
                          <div className="text-[10px] text-stone-500 font-medium flex items-center">{d}</div>
                          {Array.from({ length: 24 }, (_, h) => {
                            const cell = dayData.find((s: any) => s.hour === h);
                            const orders = cell?.orders || 0;
                            const intensity = orders / maxOrders;
                            return (
                              <div
                                key={`${dayIdx}-${h}`}
                                className="aspect-square min-h-[16px] relative group"
                                style={{
                                  backgroundColor: orders === 0
                                    ? "#f5f5f4"
                                    : intensity > 0.5
                                      ? `rgba(212, 175, 55, ${0.3 + intensity * 0.7})`
                                      : `rgba(168, 162, 158, ${0.15 + intensity * 0.5})`,
                                }}
                              >
                                {orders > 0 && (
                                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-stone-900/80 text-white text-[8px] font-bold z-10 transition-opacity">
                                    {orders}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-center gap-2 mt-3">
                <span className="text-[9px] text-stone-400">{t("advancedAnalyticsTab:faerre")}</span>
                {[0.1, 0.25, 0.5, 0.75, 1].map((i) => (
                  <div key={i} className="w-3 h-3" style={{ backgroundColor: i > 0.5 ? `rgba(212, 175, 55, ${0.3 + i * 0.7})` : `rgba(168, 162, 158, ${0.15 + i * 0.5})` }} />
                ))}
                <span className="text-[9px] text-stone-400">Flere</span>
              </div>
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenSesongdataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title="RFM-segmentering" subtitle={t("advancedAnalyticsTab:kundesegmenterBasertPaaRfmAnalyse")} icon={Brain} tooltip=t("advancedAnalyticsTab:recencyFrequencyMonetarySegmentererKunde")>
          {intelLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse" />
          ) : intelError ? (
            <ErrorSection />
          ) : intelligence?.rfmSegments?.length > 0 ? (
            <div className="space-y-4">
              <DonutChart
                data={intelligence.rfmSegments.map((s: any) => ({ name: s.segment, value: s.customers }))}
                centerLabel="RFM"
              />
              <div className="space-y-2 pt-3 border-t border-stone-200">
                {intelligence.rfmSegments.map((seg: any, i: number) => {
                  const colors: Record<string, string> = {
                    Champions: "bg-[#D4AF37]/10 text-stone-900 border-[#D4AF37]/30",
                    Lojale: "bg-stone-100 text-stone-800 border-stone-300",
                    Nye: "bg-stone-50 text-stone-700 border-stone-200",
                    "I fare": "bg-stone-200/50 text-stone-700 border-stone-300",
                    Tapte: "bg-stone-300/30 text-stone-500 border-stone-300",
                  };
                  return (
                    <div key={i} className={`flex items-center justify-between p-3 border ${colors[seg.segment] || "bg-stone-100 text-stone-700 border-stone-200"}`}>
                      <div>
                        <span className="font-semibold text-sm">{seg.segment}</span>
                        <span className="text-[11px] ml-2 opacity-70">{seg.customers} kunder</span>
                      </div>
                      <div className="text-right text-[11px]">
                        <span className="font-medium">Snitt: {formatKr(seg.avgRevenue)}</span>
                        <span className="ml-3 opacity-70">{seg.avgOrders} ordre</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptySection text=t("advancedAnalyticsTab:ingenRfmDataEnnaa") />
          )}
        </SectionCard>

        <SectionCard title="Lookalike-profiler" subtitle={t("advancedAnalyticsTab:fellesnevnereBlantKjoepere")} icon={Users} tooltip=t("advancedAnalyticsTab:identifisererFellestrekkBlantKjoepereFor")>
          {intelLoading ? (
            <div className="h-32 bg-stone-50 animate-pulse" />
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
            <EmptySection text=t("advancedAnalyticsTab:ingenLookalikeDataEnnaa") />
          )}
        </SectionCard>
      </div>
    </div>
  );
}
