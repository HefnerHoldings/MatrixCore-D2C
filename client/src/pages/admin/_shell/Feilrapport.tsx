import { useMemo, useState } from "react";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill } from "./_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import {
  formatRelative,
  useIntegrationsStats,
  useMarketingConnections,
  useMarketingWebhookLog,
  useWooSyncLog,
} from "@/hooks/useAdminApi";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

type ErrorSeverity = "kritisk" | "varsel" | "info";
type ErrorKategori = "webhook" | "sync" | "auth" | "ratelimit" | "schema" | "timeout" | "kobling" | "ukjent";

type ErrorRow = {
  id: string;
  tid: string;
  tidIso: string;
  kilde: string;
  kildeMark: string;
  kildeColor: string;
  kategori: ErrorKategori;
  melding: string;
  detalj: string;
  severity: ErrorSeverity;
};

const severityPill: Record<ErrorSeverity, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  kritisk: "crit",
  varsel: "warn",
  info: "info",
};

const severityLabel: Record<ErrorSeverity, string> = {
  kritisk: "Kritisk",
  varsel: "Varsel",
  info: "Info",
};

const kategoriLabel: Record<ErrorKategori, string> = {
  webhook: "Webhook",
  sync: "Sync",
  auth: "Autentisering",
  ratelimit: "Rate-limit",
  schema: "Schema",
  timeout: "Timeout",
  kobling: "Kobling",
  ukjent: "Ukjent",
};

const platformColor: Record<string, { mark: string; color: string }> = {
  WooCommerce: { mark: "W", color: "#7B57AB" },
  meta: { mark: "M", color: "#0668E1" },
  facebook: { mark: "M", color: "#0668E1" },
  google: { mark: "G", color: "#4285F4" },
  google_ads: { mark: "G", color: "#4285F4" },
  tiktok: { mark: "T", color: "#000000" },
  klaviyo: { mark: "K", color: "#FF6900" },
  shopify: { mark: "S", color: "#95BF47" },
  resend: { mark: "R", color: "#000000" },
  twilio: { mark: "T", color: "#F22F46" },
};

function classify(message: string): { severity: ErrorSeverity; kategori: ErrorKategori } {
  const m = message.toLowerCase();
  if (m.includes("401") || m.includes("unauthorized") || m.includes("auth")) {
    return { severity: "kritisk", kategori: "auth" };
  }
  if (m.includes("rate") || m.includes("429") || m.includes("limit")) {
    return { severity: "varsel", kategori: "ratelimit" };
  }
  if (m.includes("timeout") || m.includes("timed out")) {
    return { severity: "varsel", kategori: "timeout" };
  }
  if (m.includes("schema") || m.includes("missing field") || m.includes("invalid")) {
    return { severity: "varsel", kategori: "schema" };
  }
  if (m.includes("webhook") || m.includes("signature")) {
    return { severity: "kritisk", kategori: "webhook" };
  }
  return { severity: "varsel", kategori: "sync" };
}

type SeverityFilter = "alle" | ErrorSeverity;

function KildeMark({ row }: { row: ErrorRow }) {
  const lightOnDark = row.kildeColor === "#FFFC00" ? "text-slate-900" : "text-white";
  return (
    <span
      className={`w-6 h-6 rounded grid place-items-center text-[11px] font-bold shrink-0 ${lightOnDark}`}
      style={{ background: row.kildeColor }}
    >
      {row.kildeMark}
    </span>
  );
}

export default function Feilrapport() {
  const wooQ = useWooSyncLog({ limit: 100 });
  const wbQ = useMarketingWebhookLog();
  const connQ = useMarketingConnections();
  const statsQ = useIntegrationsStats();

  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("alle");
  const [openId, setOpenId] = useState<string | null>(null);

  const errors = useMemo<ErrorRow[]>(() => {
    const out: ErrorRow[] = [];
    for (const r of wooQ.data ?? []) {
      if (r.status.toLowerCase() !== "failed" && !r.errors) continue;
      const cls = classify(r.errors ?? r.status);
      const platform = platformColor.WooCommerce;
      out.push({
        id: `woo-${r.id}`,
        tid: formatRelative(r.startedAt),
        tidIso: r.startedAt,
        kilde: "WooCommerce",
        kildeMark: platform.mark,
        kildeColor: platform.color,
        kategori: cls.kategori,
        melding: t("feilrapport:rsyncTypeFeilet", { rsyncType: r.syncType }),
        detalj: r.errors ?? t("feilrapport:syncMedStatusRstatusIngen", { rstatus: r.status }),
        severity: cls.severity,
      });
    }
    for (const r of wbQ.data ?? []) {
      if (r.status.toLowerCase() !== "failed" && !r.errorMessage) continue;
      const cls = classify(r.errorMessage ?? r.status);
      const key = (r.platform ?? "").toLowerCase();
      const platform = platformColor[key] ?? { mark: (r.platform ?? "?")[0]?.toUpperCase() ?? "?", color: "#64748B" };
      out.push({
        id: `wb-${r.id}`,
        tid: formatRelative(r.createdAt),
        tidIso: r.createdAt,
        kilde: r.platform ?? "Webhook",
        kildeMark: platform.mark,
        kildeColor: platform.color,
        kategori: cls.kategori,
        melding: r.errorMessage ? r.errorMessage.slice(0, 80) : t("feilrapport:webhookFraRplatformUkjentFeilet", { rplatform__ukjent: r.platform ?? "ukjent" }),
        detalj: r.errorMessage ?? `Status: ${r.status}`,
        severity: cls.severity,
      });
    }
    for (const c of connQ.data ?? []) {
      const errs = c.consecutiveErrors ?? 0;
      if (errs <= 0 && !c.errorMessage) continue;
      const platform = platformColor[c.platform.toLowerCase()] ?? { mark: c.platform[0].toUpperCase(), color: "#64748B" };
      const sev: ErrorSeverity = errs >= 3 ? "kritisk" : "varsel";
      out.push({
        id: `conn-${c.id}`,
        tid: formatRelative(c.updatedAt),
        tidIso: c.updatedAt,
        kilde: c.platform,
        kildeMark: platform.mark,
        kildeColor: platform.color,
        kategori: "kobling",
        melding: c.errorMessage ? c.errorMessage.slice(0, 80) : t("feilrapport:errsFeiledeForsoekPaaRad", { errs: errs }),
        detalj: c.errorMessage ?? t("feilrapport:statusCstatusUkjentErrsFeilede", { cstatus__ukjent: c.status ?? "ukjent", errs: errs }),
        severity: sev,
      });
    }
    return out.sort((a, b) => new Date(b.tidIso).getTime() - new Date(a.tidIso).getTime());
  }, [wooQ.data, wbQ.data, connQ.data]);

  const filtered = useMemo(() => {
    if (severityFilter === "alle") return errors;
    return errors.filter((e) => e.severity === severityFilter);
  }, [errors, severityFilter]);

  const counts = useMemo(
    () => ({
      total: errors.length,
      kritisk: errors.filter((e) => e.severity === "kritisk").length,
      varsel: errors.filter((e) => e.severity === "varsel").length,
      info: errors.filter((e) => e.severity === "info").length,
    }),
    [errors],
  );

  const isLoading = wooQ.isLoading || wbQ.isLoading || connQ.isLoading;
  const error = wooQ.error || wbQ.error || connQ.error;

  const sevFilters: { id: SeverityFilter; label: string }[] = [
    { id: "alle", label: t("feilrapport:alleCountstotal", { countstotal: counts.total })},
    { id: "kritisk", label: `Kritiske (${counts.kritisk})` },
    { id: "varsel", label: `Varsler (${counts.varsel})` },
    { id: "info", label: "Info" },
  ];

  const aiItems: Parameters<typeof AiInsightRow>[0]["items"] = [];
  if (error) {
    aiItems.push({
      tone: "kritisk",
      label: "DATAFEIL",
      text: t("feilrapport:klarteIkkeAaHenteFeil"),
      sub: String((error as Error).message ?? error),
    });
  } else if (!isLoading && errors.length === 0) {
    aiItems.push({
      tone: "mulighet",
      label: t("feilrapport:iNGENFeil"),
      text: t("feilrapport:ingenAktiveFeilRegistrertI"),
      sub: "Dette inkluderer Woo-sync, webhook-leveringer og marketing-koblinger.",
    });
  } else {
    if (counts.kritisk > 0) {
      aiItems.push({
        tone: "kritisk",
        label: "KRITISK",
        text: t("feilrapport:countskritiskKritiskeFeilKreverOppmerksomhet", { countskritisk: counts.kritisk }),
        sub: t("feilrapport:authWebhookOgKoblingsFeil"),
      });
    }
    if (statsQ.data?.syncErrors24h && statsQ.data.syncErrors24h > 0) {
      aiItems.push({
        tone: "advarsel",
        label: "INTEGRASJONS-STATS",
        text: t("feilrapport:statsQdatasyncErrorsSyncFeilSiste24", { statsQdatasyncErrors: statsQ.data.syncErrors24h }),
        sub: "Tallet kan inkludere mer enn det som vises i tabellen under.",
      });
    }
    if (aiItems.length === 0 && counts.total > 0) {
      aiItems.push({
        tone: "advarsel",
        label: "OPPSUMMERING",
        text: t("feilrapport:countstotalFeilTotaltIngenKritiske", { countstotal: counts.total }),
        sub: t("feilrapport:behandleVarslerIPrioritertRekkefoelge"),
      });
    }
  }

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Synk & feil", "Feilrapport"]}
      pageTitle="Feilrapport"
      pageSubtitle="Feil og varsler fra alle koblinger og webhooks"
      nav={useKoblingerNav("feil")}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard accent={accent} label={t("feilrapport:fEILTotalt")} value={isLoading ? "…" : String(counts.total)} sub={t("feilrapport:alleAlvorlighetsgrader")} icon="!" />
        <KpiCard accent={accent} label="KRITISKE" value={isLoading ? "…" : String(counts.kritisk)} sub="krever umiddelbar handling" deltaTone={counts.kritisk > 0 ? "down" : "up"} icon="!" />
        <KpiCard accent={accent} label="VARSLER" value={isLoading ? "…" : String(counts.varsel)} sub={t("feilrapport:boerSjekkes")} icon="◔" />
        <KpiCard accent={accent} label="INFO" value={isLoading ? "…" : String(counts.info)} sub="til orientering" icon="⊕" />
      </div>

      {aiItems.length > 0 && <AiInsightRow items={aiItems} />}

      <Card title="Filtre">
        <div className="flex flex-wrap gap-2" data-testid="filter-severity-row">
          {sevFilters.map((f) => (
            <button
              key={f.id}
              onClick={() => setSeverityFilter(f.id)}
              data-testid={`filter-severity-${f.id}`}
              className={`text-[12px] px-3 py-1.5 rounded-md border transition-colors ${
                severityFilter === f.id
                  ? `${accent.bg} text-white border-transparent`
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Card>

      <Card
        title={t("feilrapport:feilFilteredlength", { filteredlength: filtered.length })}
        action={
          <div className="flex gap-2 items-center">
            <button
              className={`text-[11px] ${accent.text} font-mono tracking-wider`}
              data-testid="btn-eksporter-csv"
              disabled={errors.length === 0}
            >
              → EKSPORTER CSV
            </button>
            <button
              className="text-[11px] text-white rounded px-2.5 py-1 font-mono tracking-wider"
              style={{ background: accent.hex }}
              data-testid="btn-marker-lost"
              disabled={errors.length === 0}
            >
              {t("feilrapport:mARKERValgteSomLoest")}
            </button>
          </div>
        }
      >
        {isLoading && (
          <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-loading">
            {t("feilrapport:lasterFeilRapport")}
          </div>
        )}
        {!isLoading && error && (
          <div className="py-6 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="text-error">
            <div className="font-semibold">{t("feilrapport:klarteIkkeHenteFeilRapport")}</div>
            <div className="font-mono text-[11px] mt-1">{String((error as Error).message ?? error)}</div>
          </div>
        )}
        {!isLoading && !error && errors.length === 0 && (
          <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-feilrapport">
            <div className="text-[13px] font-semibold text-slate-700">Ingen feil registrert</div>
            <div className="text-[12px] text-slate-500 mt-1">{t("feilrapport:naarEnSyncWebhookEller")}</div>
            <div className="text-[10px] font-mono tracking-wider text-slate-400 mt-2">IKKE AKTIVERT</div>
          </div>
        )}
        {!isLoading && !error && errors.length > 0 && (
          <div className="divide-y divide-slate-100" data-testid="list-errors">
            {filtered.map((e) => {
              const isOpen = openId === e.id;
              return (
                <div key={e.id} data-testid={`row-error-${e.id}`}>
                  <button
                    className="w-full flex items-start gap-3 py-3 text-left hover:bg-slate-50/40 transition-colors"
                    onClick={() => setOpenId(isOpen ? null : e.id)}
                    data-testid={`btn-toggle-${e.id}`}
                  >
                    <KildeMark row={e} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-medium text-slate-900" data-testid={`text-melding-${e.id}`}>
                          {e.melding}
                        </span>
                        <StatusPill tone={severityPill[e.severity]}>{severityLabel[e.severity]}</StatusPill>
                        <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded" data-testid={`badge-kategori-${e.id}`}>
                          {kategoriLabel[e.kategori]}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                        <span data-testid={`text-kilde-${e.id}`}>{e.kilde}</span>
                        <span>·</span>
                        <span data-testid={`text-sist-${e.id}`}>{e.tid}</span>
                      </div>
                    </div>
                    <span className="text-slate-400 text-[14px] shrink-0 pt-0.5">{isOpen ? "−" : "+"}</span>
                  </button>
                  {isOpen && (
                    <div className="pb-4 pl-9 pr-3" data-testid={`detail-${e.id}`}>
                      <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                        <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Detaljer</div>
                        <div className="text-[12px] text-slate-700 leading-relaxed whitespace-pre-wrap">{e.detalj}</div>
                        <div className="flex gap-2 mt-3">
                          <button
                            className={`text-[11px] ${accent.bg} text-white rounded px-2.5 py-1`}
                            data-testid={`btn-fix-${e.id}`}
                          >
                            {t("feilrapport:forsoekPaaNytt")}
                          </button>
                          <button
                            className="text-[11px] border border-slate-200 text-slate-700 rounded px-2.5 py-1 hover:bg-white"
                            data-testid={`btn-marker-lost-${e.id}`}
                          >
                            {t("feilrapport:markerSomLoest")}
                          </button>
                          <button
                            className="text-[11px] border border-slate-200 text-slate-700 rounded px-2.5 py-1 hover:bg-white"
                            data-testid={ t("feilrapport:btnVisLoggEid", { eid: e.id })}
                          >
                            ▤ Vis full logg
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {filtered.length === 0 && (
              <AdminEmptyState />
            )}
          </div>
        )}
      </Card>
    </NerveShell>
  );
}
