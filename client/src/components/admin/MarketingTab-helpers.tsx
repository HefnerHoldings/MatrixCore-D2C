import { motion, AnimatePresence } from "framer-motion";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  CheckCircle,
  Clock,
  ExternalLink,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatKrCompact } from "@/lib/admin-utils";
import {
  SyncLogEntry,
  PlatformConnection,
  DailySpend,
  platformLabel,
  platformColor,
} from "./MarketingTab-types";

import { useTranslation } from "react-i18next";
export function PlatformStatusSection({ connections }: { connections: PlatformConnection[] }) {
  const platforms = ["meta", "google", "tiktok", "snapchat"];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {platforms.map(p => {
        const conn = connections.find(c => c.platform === p);
        const isConnected = conn?.status === "connected";
        const lastSync = conn?.lastSyncAt;

        return (
          <div
            key={p}
            className={`p-4 border ${isConnected ? "border-stone-200 bg-stone-50/50" : "border-stone-200 bg-stone-50"}`}
            data-testid={`card-platform-${p}`}
          >
            <div className="flex items-center gap-2 mb-2">
              <span className={`w-2.5 h-2.5 rounded-full ${isConnected ? "bg-[#D4AF37]" : "bg-stone-300"}`} />
              <span className="text-xs font-medium text-stone-700">{platformLabel(p)}</span>
            </div>
            <div className="text-[10px] text-stone-500">
              {isConnected ? (
                <>
                  <div className="flex items-center gap-1 text-stone-700">
                    <CheckCircle className="w-3 h-3" />
                    <span>Tilkoblet</span>
                  </div>
                  {lastSync && (
                    <p className="mt-1">Sist synkronisert: {format(new Date(lastSync), "d. MMM HH:mm", { locale: nb })}</p>
                  )}
                  {conn?.syncError && (
                    <p className="mt-1 text-stone-500 truncate" title={conn.syncError}>Advarsel: {conn.syncError}</p>
                  )}
                </>
              ) : (
                <div className="flex items-center gap-1 text-stone-500">
                  <Clock className="w-3 h-3" />
                  <span>Ikke tilkoblet</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SetupGuideSection({
  webhookUrl,
  expandedGuide,
  setExpandedGuide,
  copyToClipboard,
  copied,
}: {
  webhookUrl: string;
  expandedGuide: string | null;
  setExpandedGuide: (g: string | null) => void;
  copyToClipboard: (text: string, label: string) => void;
  copied: string | null;
}) {
  const guides: { platform: string; steps: string[]; payload: object }[] = [
    {
      platform: "meta",
      steps: [
        "Opprett en gratis konto på make.com",
        "Opprett et nytt scenario og legg til modulen \"Facebook Ads Campaign Management\"",
        "Velg handlingen \"Get Campaign Insights\"",
        "Logg inn med din Facebook-konto når Make ber om det (Make håndterer OAuth-tilgang automatisk)",
        "Velg din annonsekonto og sett perioden til \"yesterday\"",
        "Legg til en ny modul: \"HTTP\" → \"Make a request\"",
        "Sett metode til POST og lim inn webhook-URL-en din",
        "Under Headers, legg til: Authorization: Bearer <din-api-nøkkel>",
        "Under Body, velg JSON og map feltene fra Facebook-modulen (se eksempel-payload)",
        "Sett tidsplan til daglig, f.eks. kl. 02:00",
        "Aktiver scenarioet og kjør en test",
      ],
      payload: {
        platform: "meta",
        campaignId: "{{campaignId}}",
        campaignName: "{{campaignName}}",
        date: "{{dateStart}}",
        spend: "{{spend}}",
        impressions: "{{impressions}}",
        clicks: "{{clicks}}",
        conversions: "{{actions.offsite_conversion}}",
        reach: "{{reach}}",
      },
    },
    {
      platform: "google",
      steps: [
        "Opprett en gratis konto på make.com",
        "Opprett et nytt scenario og legg til modulen \"Google Ads\"",
        "Velg handlingen \"Search\" eller \"Get Campaign Performance\"",
        "Logg inn med din Google-konto (Make håndterer OAuth-tilgang)",
        "Velg din Google Ads-konto og ønsket datoperiode",
        "Legg til en ny modul: \"HTTP\" → \"Make a request\"",
        "Sett metode til POST og lim inn webhook-URL-en din",
        "Under Headers, legg til: Authorization: Bearer <din-api-nøkkel>",
        "Under Body, velg JSON og map feltene (se eksempel-payload)",
        "Sett tidsplan til daglig og aktiver",
      ],
      payload: {
        platform: "google",
        campaignId: "{{campaign.id}}",
        campaignName: "{{campaign.name}}",
        date: "{{segments.date}}",
        spend: "{{metrics.cost_micros / 1000000}}",
        impressions: "{{metrics.impressions}}",
        clicks: "{{metrics.clicks}}",
        conversions: "{{metrics.conversions}}",
      },
    },
    {
      platform: "tiktok",
      steps: [
        "Opprett en gratis konto på make.com",
        "Legg til modulen \"TikTok Ads\" i et nytt scenario",
        "Velg \"Get Campaign Report\" handlingen",
        "Logg inn med din TikTok-annonseringskonto",
        "Konfigurer datoperiode og metriker du ønsker",
        "Legg til HTTP-modul som sender data til webhook-URL-en",
        "Map feltene fra TikTok-modulen til vårt format",
        "Sett tidsplan og aktiver",
      ],
      payload: {
        platform: "tiktok",
        campaignId: "{{campaign_id}}",
        campaignName: "{{campaign_name}}",
        date: "{{stat_datetime}}",
        spend: "{{spend}}",
        impressions: "{{impressions}}",
        clicks: "{{clicks}}",
        conversions: "{{conversions}}",
      },
    },
    {
      platform: "snapchat",
      steps: [
        "Opprett en gratis konto på make.com",
        "Legg til modulen \"Snapchat Ads\" i et nytt scenario",
        "Velg rapporthandling og logg inn med din Snapchat-konto",
        "Konfigurer periode og velg ønskede metriker",
        "Legg til HTTP-modul med webhook-URL og API-nøkkel",
        "Map feltene til vårt format og sett daglig tidsplan",
      ],
      payload: {
        platform: "snapchat",
        campaignId: "{{campaign_id}}",
        campaignName: "{{campaign_name}}",
        date: "{{start_time}}",
        spend: "{{spend}}",
        impressions: "{{impressions}}",
        clicks: "{{swipes}}",
      },
    },
  ];

  return (
    <div className="space-y-3">
      <div className="p-3 bg-stone-50 border border-stone-200 flex items-start gap-2">
        <Info className="w-4 h-4 text-stone-600 mt-0.5 flex-shrink-0" />
        <div>
          <p className="text-xs font-medium text-stone-800">Slik fungerer automatisk import</p>
          <p className="text-[11px] text-stone-700 mt-0.5">
            {"Bruk Make.com (gratis, 1000 operasjoner/mnd) til å koble annonseplattformer."}
            {"Make.com håndterer innlogging og henter data automatisk — du trenger ingen utviklerkonto."}
            Data sendes til din webhook-URL og vises her i dashboardet.
          </p>
        </div>
      </div>

      {guides.map(guide => {
        const isExpanded = expandedGuide === guide.platform;
        return (
          <div key={guide.platform} className="border border-stone-200">
            <button
              onClick={() => setExpandedGuide(isExpanded ? null : guide.platform)}
              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-stone-50 transition-colors"
              data-testid={`guide-toggle-${guide.platform}`}
            >
              <span className={`w-2.5 h-2.5 ${platformColor(guide.platform)}`} />
              <span className="text-xs font-medium text-stone-700 flex-1 text-left">
                {platformLabel(guide.platform)} — Oppsettguide for Make.com
              </span>
              {isExpanded ? <ChevronDown className="w-4 h-4 text-stone-500" /> : <ChevronRight className="w-4 h-4 text-stone-500" />}
            </button>

            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 space-y-3 border-t border-stone-100">
                    <ol className="space-y-2 mt-3">
                      {guide.steps.map((step, i) => (
                        <li key={i} className="flex gap-2 text-[11px] text-stone-600">
                          <span className="w-5 h-5 flex items-center justify-center bg-stone-100 text-stone-500 font-medium flex-shrink-0 text-[10px]">
                            {i + 1}
                          </span>
                          <span className="pt-0.5">{step}</span>
                        </li>
                      ))}
                    </ol>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] font-medium text-stone-500">Eksempel-payload (JSON)</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copyToClipboard(JSON.stringify(guide.payload, null, 2), `payload-${guide.platform}`)}
                          className="h-6 text-[10px]"
                          data-testid={`button-copy-payload-${guide.platform}`}
                        >
                          {copied === `payload-${guide.platform}` ? (
                            <><Check className="w-3 h-3 text-[#D4AF37] mr-1" /> Kopiert</>
                          ) : (
                            <><Copy className="w-3 h-3 mr-1" /> Kopier</>
                          )}
                        </Button>
                      </div>
                      <pre className="bg-stone-900 text-stone-100 p-3 text-[10px] font-mono overflow-x-auto">
                        {JSON.stringify(guide.payload, null, 2)}
                      </pre>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <a
                        href="https://www.make.com/en/register"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#D4AF37] hover:text-[#C4A030] flex items-center gap-1"
                      >
                        Opprett Make.com-konto <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}

      <div className="p-3 bg-stone-50 border border-stone-200">
        <p className="text-[11px] text-stone-500">
          <strong>{"Batch-import"}:</strong> {"Du kan sende flere kampanjer samtidig ved å wrappe dem i et entries-array"}
        </p>
        <pre className="bg-stone-900 text-stone-100 p-2 mt-2 text-[10px] font-mono overflow-x-auto">
{`{
  "entries": [
    { "platform": "meta", "campaignId": "123", ... },
    { "platform": "meta", "campaignId": "456", ... }
  ]
}`}
        </pre>
      </div>
    </div>
  );
}

export function SyncLogSection({ logs }: { logs: SyncLogEntry[] }) {
  if (logs.length === 0) {
    return (
      <div className="text-center py-8">
        <Clock className="w-8 h-8 text-stone-500 mx-auto mb-2" />
        <p className="text-xs text-stone-500">{"Ingen sync-hendelser ennå"}</p>
        <p className="text-[10px] text-stone-500 mt-1">{"Data vises her når du begynner å importere fra Make.com"}</p>
      </div>
    );
  }

  return (
    <div className="space-y-0">
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-stone-500 border-b border-stone-100">
              <th className="text-left py-2 font-medium">Tidspunkt</th>
              <th className="text-left py-2 font-medium">Plattform</th>
              <th className="text-right py-2 font-medium">Importert</th>
              <th className="text-right py-2 font-medium">Oppdatert</th>
              <th className="text-right py-2 font-medium">Feil</th>
              <th className="text-left py-2 font-medium pl-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {logs.slice(0, 20).map(log => {
              const hasErrors = log.entriesErrored > 0;
              const total = log.entriesImported + log.entriesUpdated;
              return (
                <tr key={log.id} className="border-b border-stone-50 hover:bg-stone-50" data-testid={`row-sync-${log.id}`}>
                  <td className="py-2 text-stone-600 tabular-nums">
                    {format(new Date(log.createdAt), "d. MMM HH:mm:ss", { locale: nb })}
                  </td>
                  <td className="py-2">
                    <span className="flex items-center gap-1.5">
                      {log.platform.split(",").map(p => (
                        <span key={p} className="flex items-center gap-1">
                          <span className={`w-1.5 h-1.5 ${platformColor(p.trim())}`} />
                          <span className="text-stone-500">{platformLabel(p.trim())}</span>
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="py-2 text-right text-stone-700 tabular-nums">{log.entriesImported}</td>
                  <td className="py-2 text-right text-stone-700 tabular-nums">{log.entriesUpdated}</td>
                  <td className="py-2 text-right tabular-nums">
                    <span className={hasErrors ? "text-stone-500 font-medium" : "text-stone-500"}>
                      {log.entriesErrored}
                    </span>
                  </td>
                  <td className="py-2 pl-3">
                    {hasErrors ? (
                      <span className="inline-flex items-center gap-1 text-stone-500">
                        <AlertCircle className="w-3 h-3" />
                        Delvis
                      </span>
                    ) : total > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[#D4AF37]">
                        <CheckCircle className="w-3 h-3" />
                        OK
                      </span>
                    ) : (
                      <span className="text-stone-500">Tom</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DailySpendChart({ data }: { data: DailySpend[] }) {
  const dates = Array.from(new Set(data.map(d => d.date))).sort();
  const maxSpend = Math.max(...dates.map(date => {
    return data.filter(d => d.date === date).reduce((s, d) => s + d.spend, 0);
  }), 1);

  return (
    <div className="flex items-end gap-0.5 h-32" data-testid="chart-daily-spend">
      {dates.map((date) => {
        const dayData = data.filter(d => d.date === date);
        const totalDay = dayData.reduce((s, d) => s + d.spend, 0);
        const pct = (totalDay / maxSpend) * 100;
        return (
          <div key={date} className="flex-1 flex flex-col items-stretch justify-end group relative" title={`${format(new Date(date), "d. MMM", { locale: nb })}: ${formatKrCompact(totalDay)}`}>
            <div className="flex flex-col" style={{ height: `${Math.max(pct, 2)}%` }}>
              {dayData.map((d) => {
                const segPct = totalDay > 0 ? (d.spend / totalDay) * 100 : 0;
                return (
                  <div key={d.platform} className={`${platformColor(d.platform)} opacity-60 group-hover:opacity-80 transition-opacity`} style={{ height: `${segPct}%`, minHeight: segPct > 0 ? 1 : 0 }} />
                );
              })}
            </div>
            <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[8px] text-stone-500 hidden group-hover:block whitespace-nowrap">
              {format(new Date(date), "d/M")}
            </div>
          </div>
        );
      })}
    </div>
  );
}
