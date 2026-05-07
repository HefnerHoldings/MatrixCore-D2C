import { useMemo } from "react";
import { HubTabs, ORG_HUB_TABS } from "./HubTabs";
import { NerveShell, AiInsightRow, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { useAdminSites, type AdminSiteRow, formatDateNb } from "@/hooks/useAdminApi";
import { ErrorBanner, LoadingPanel, AdminEmptyState, describeError } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "Domener & lokaler";

const statusTone = (active: boolean | null): "ok" | "neutral" => (active ? "ok" : "neutral");
const statusLabel = (active: boolean | null): string => (active ? "Aktiv" : "Inaktiv");

const hostFromUrl = (url: string | null | undefined): string | null => {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export default function DomenerLokaler() {
  const { t } = useTranslation();
  const sites = useAdminSites();

  const rows: AdminSiteRow[] = sites.data ?? [];
  const aktive = useMemo(() => rows.filter((r) => r.isActive).length, [rows]);
  const medDomene = useMemo(() => rows.filter((r) => !!r.baseUrl).length, [rows]);
  const medType = useMemo(() => rows.filter((r) => !!r.siteType).length, [rows]);

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (rows.length > 0 && aktive === 0) {
    aiInsights.push({
      tone: "advarsel",
      label: "INGEN AKTIVE",
      text: "Ingen sider er aktive",
      sub: "Aktiver minst én side for å håndtere ekstern trafikk.",
    });
  }
  if (rows.length > 0 && medDomene < rows.length) {
    aiInsights.push({
      tone: "mulighet",
      label: "MANGLER URL",
      text: `${rows.length - medDomene} side(r) mangler base-URL`,
      sub: "Sett base-URL for å aktivere oppslag mot ekstern trafikk.",
    });
  }
  if (rows.length > 0 && medType < rows.length) {
    aiInsights.push({
      tone: "mulighet",
      label: "SIDE-TYPE",
      text: `${rows.length - medType} side(r) mangler side-type`,
      sub: "Velg side-type (nettbutikk, landingsside, blogg) for bedre rapportering.",
    });
  }

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Domener & lokaler"]}
      pageTitle="Domener & lokaler"
      pageSubtitle={"Sider, base-URLer og typer på tvers av markeder"}
      nav={matrixcoreNav("dom-lok")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-dns">⊕ Importer DNS-sone</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-add-domain">+ Legg til side</button>
        </>
      }
    >
      <HubTabs activeId="dom-lok" tabs={ORG_HUB_TABS} />
      {sites.error && (
        <ErrorBanner
          title="Kunne ikke hente sider"
          detail={describeError(sites.error)}
          onRetry={() => sites.refetch()}
        />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900">Domener & lokaler</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {sites.isLoading
            ? "Laster sider …"
            : t("domenerLokaler:rowslengthSiderAktiveAktiveMeddomene", { rowslength: rows.length, aktive: aktive, medDomene: medDomene, medType: medType })}
        </div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {tabs.map((t) => {
            const active = t === activeTab;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      {sites.isLoading && <LoadingPanel label={"Laster sider …"} />}

      {!sites.isLoading && rows.length === 0 && !sites.error && (
        <AdminEmptyState testIdPrefix="state-empty-sites" />
      )}

      {rows.length > 0 && (
        <div className="grid grid-cols-4 gap-4">
          {rows.slice(0, 4).map((s) => (
            <div key={s.id} className="bg-white rounded-lg border border-slate-200 p-4" data-testid={`card-site-${s.id}`}>
              <div className="flex items-start justify-between mb-3">
                <div
                  className="w-8 h-8 rounded-md text-white grid place-items-center text-[11px] font-semibold tracking-wider"
                  style={{ backgroundColor: s.themeColor ?? "#0891b2" }}
                >
                  {(s.displayName ?? s.name).slice(0, 2).toUpperCase()}
                </div>
                <StatusPill tone={statusTone(s.isActive)}>{statusLabel(s.isActive)}</StatusPill>
              </div>
              <div className="text-sm font-semibold text-slate-900">{s.displayName ?? s.name}</div>
              <div className="text-[12px] text-slate-700 font-mono mt-1 truncate">{hostFromUrl(s.baseUrl) ?? "— ingen URL —"}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{s.name}</div>
              <div className="text-[11px] text-slate-500">{s.siteType ?? "ingen type"}</div>
              <div className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-100">
                Opprettet {formatDateNb(s.createdAt)}
              </div>
            </div>
          ))}
        </div>
      )}

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      {rows.length > 0 && (
        <div className="grid grid-cols-12 gap-4">
          <Card title="Sider" subtitle={`${rows.length} registrerte sider`} className="col-span-12">
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Side</th>
                  <th className="text-left">Navn</th>
                  <th className="text-left">Type</th>
                  <th className="text-left">Base-URL</th>
                  <th className="text-left">Status</th>
                  <th className="text-left">Opprettet</th>
                  <th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} className="border-b border-slate-50 last:border-0" data-testid={`row-site-${s.id}`}>
                    <td className="py-2.5 text-slate-800 font-medium">{s.displayName ?? s.name}</td>
                    <td className="font-mono text-[12px] text-slate-700">{s.name}</td>
                    <td className="text-[12px] text-slate-700">{s.siteType ?? <span className="text-slate-400">—</span>}</td>
                    <td className="font-mono text-[12px] text-slate-800 truncate max-w-[260px]">{s.baseUrl || <span className="text-slate-400">—</span>}</td>
                    <td><StatusPill tone={statusTone(s.isActive)}>{statusLabel(s.isActive)}</StatusPill></td>
                    <td className="text-[11px] text-slate-500 font-mono">{formatDateNb(s.createdAt)}</td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-site-config-${s.id}`}>{"Innstillinger →"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </NerveShell>
  );
}
