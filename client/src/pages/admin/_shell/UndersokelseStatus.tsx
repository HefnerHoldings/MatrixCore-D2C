// Task #852 — Admin-side: status og resultat for tilfredshets-
// undersøkelser (Vita Pura). Viser per-uke invitasjoner sendt,
// påminnelser sendt, svar (antall + andel av invitasjoner) og
// fordeling før/etter påminnelse. Filtre: front og dato-vindu (uker).

import { useEffect, useMemo, useState } from "react";
import { NerveShell, Card, ACCENTS, Bars, markedNav } from "./_shell";
import { HubTabs, UNDERSOKELSER_HUB_TABS } from "./HubTabs";
import { Button } from "@/components/ui/button";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

interface WeekRow {
  weekStart: string;
  isoWeek: string;
  invitations: number;
  reminders: number;
  responses: number;
  responsesBeforeReminder: number;
  responsesAfterReminder: number;
  responseRate: number;
  reminderRate: number;
}

interface Totals {
  invitations: number;
  reminders: number;
  responses: number;
  responsesBeforeReminder: number;
  responsesAfterReminder: number;
  responseRate: number;
  reminderRate: number;
}

interface SatisfactionStats {
  slug: string;
  frontId: string | null;
  windowWeeks: number;
  weeks: WeekRow[];
  totals: Totals;
}

interface FrontRow {
  id: string;
  name?: string | null;
  slug?: string | null;
}

function formatPercent(v: number): string {
  if (!Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(1)} %`;
}

export default function UndersokelseStatus() {
  const [data, setData] = useState<SatisfactionStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [windowWeeks, setWindowWeeks] = useState(8);
  const [frontId, setFrontId] = useState<string>(""); // "" = bruk session/global
  const [fronts, setFronts] = useState<FrontRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Hent fronter for filter (best-effort — feiler stille hvis bruker
  // ikke har tilgang).
  useEffect(() => {
    fetch("/api/admin/fronts", { credentials: "include" })
      .then(async (res) => (res.ok ? ((await res.json()) as FrontRow[]) : []))
      .then((rows) => setFronts(Array.isArray(rows) ? rows : []))
      .catch(() => setFronts([]));
  }, []);

  function load(weeks: number, fId: string) {
    setLoading(true);
    setError(null);
    const qs = new URLSearchParams({ windowWeeks: String(weeks) });
    if (fId) qs.set("frontId", fId);
    fetch(`/api/admin/surveys/satisfaction-stats?${qs.toString()}`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
        return res.json() as Promise<SatisfactionStats>;
      })
      .then((r) => setData(r))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load(windowWeeks, frontId);
  }, [windowWeeks, frontId]);

  const weeksAsc = useMemo(
    () => (data ? [...data.weeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart)) : []),
    [data],
  );
  const trendInvites = weeksAsc.map((w) => w.invitations);
  const trendResponses = weeksAsc.map((w) => w.responses);
  const trendLabels = weeksAsc.map((w) => w.isoWeek);

  return (
    <NerveShell
      activeHub="marked"
      brand="Vita Pura"
      productName="MATRIX"
      pageCrumbs={[t("undersokelseStatus:markedsfoering"), "Innsikt", t("undersokelseStatus:undersoekelser"), "Status"]}
      pageTitle={t("undersokelseStatus:undersoekelserStatus")}
      pageSubtitle={t("undersokelseStatus:statusOgResultatForVita")}
      nav={markedNav("und-status")}
      accent={accent}
    >
      <HubTabs activeId="und-status" tabs={UNDERSOKELSER_HUB_TABS} />
      <div className="space-y-4 p-4" data-testid="page-undersokelse-status">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[12px] text-stone-500">
            {t("undersokelseStatus:perUkeInvitasjonerPaaminnelserOg")}
            {t("undersokelseStatus:filtrRPaaFrontOg")}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-[12px] text-stone-600 flex items-center gap-1">
              Front
              <select
                data-testid="select-und-status-front"
                className="h-9 border rounded px-2 text-[12px]"
                value={frontId}
                onChange={(e) => setFrontId(e.target.value)}
              >
                <option value="">Aktiv front (sesjon)</option>
                {fronts.map((f) => (
                  <option key={f.id} value={f.id} data-testid={`option-front-${f.id}`}>
                    {f.name ?? f.slug ?? f.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-stone-600 flex items-center gap-1">
              Vindu
              <select
                data-testid="select-und-status-weeks"
                className="h-9 border rounded px-2 text-[12px]"
                value={windowWeeks}
                onChange={(e) => setWindowWeeks(Number(e.target.value))}
              >
                <option value={4}>Siste 4 uker</option>
                <option value={8}>Siste 8 uker</option>
                <option value={12}>Siste 12 uker</option>
                <option value={26}>Siste 26 uker</option>
                <option value={52}>Siste 52 uker</option>
              </select>
            </label>
            <Button
              type="button"
              data-testid="button-und-status-refresh"
              size="sm"
              variant="outline"
              onClick={() => load(windowWeeks, frontId)}
            >
              Oppdater
            </Button>
          </div>
        </div>

        {error && (
          <Card title="Feil" subtitle="Kunne ikke laste statusen" accent={ACCENTS.amber}>
            <p data-testid="text-und-status-error" className="text-[12px] text-rose-600">{error}</p>
          </Card>
        )}

        <Card title="Totaler" subtitle="Summert over valgt vindu og front" accent={accent}>
          {loading ? (
            <p className="text-[12px] text-stone-500" data-testid="text-und-status-loading">Laster …</p>
          ) : data ? (
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3" data-testid="block-und-status-totals">
              <Stat label="Invitasjoner" value={String(data.totals.invitations)} testId="stat-invitations" />
              <Stat label={t("undersokelseStatus:paaminnelser")} value={String(data.totals.reminders)} testId="stat-reminders" />
              <Stat label="Svar" value={String(data.totals.responses)} testId="stat-responses" />
              <Stat label={t("undersokelseStatus:svarFoerPaaminn")} value={String(data.totals.responsesBeforeReminder)} testId="stat-before" />
              <Stat label={t("undersokelseStatus:svarEtterPaaminn")} value={String(data.totals.responsesAfterReminder)} testId="stat-after" />
              <Stat label="Svarprosent" value={formatPercent(data.totals.responseRate)} testId="stat-response-rate" />
              <Stat label={t("undersokelseStatus:paaminnelsesRate")} value={formatPercent(data.totals.reminderRate)} testId="stat-reminder-rate" />
            </div>
          ) : null}
        </Card>

        {data && weeksAsc.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Card title="Invitasjoner per uke" subtitle="Trend over valgt vindu" accent={accent}>
              <div data-testid="chart-und-status-invitations">
                <Bars data={trendInvites} labels={trendLabels} color={accent.hex} height={120} />
              </div>
            </Card>
            <Card title="Svar per uke" subtitle="Trend over valgt vindu" accent={accent}>
              <div data-testid="chart-und-status-responses">
                <Bars data={trendResponses} labels={trendLabels} color="#059669" height={120} />
              </div>
            </Card>
          </div>
        )}

        <Card title="Per uke" subtitle={t("undersokelseStatus:nyesteFoerst")} accent={accent}>
          {data && data.weeks.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]" data-testid="table-und-status-per-uke">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-1">Uke</th>
                    <th className="py-1">Start</th>
                    <th className="py-1">Invitasjoner</th>
                    <th className="py-1">{t("undersokelseStatus:paaminnelser")}</th>
                    <th className="py-1">Svar</th>
                    <th className="py-1">{t("undersokelseStatus:foerPaaminn")}</th>
                    <th className="py-1">{t("undersokelseStatus:etterPaaminn")}</th>
                    <th className="py-1">Svarprosent</th>
                  </tr>
                </thead>
                <tbody>
                  {data.weeks.map((w) => (
                    <tr key={w.weekStart} className="border-b" data-testid={`row-und-week-${w.weekStart}`}>
                      <td className="py-1 font-medium">{w.isoWeek}</td>
                      <td className="py-1">{w.weekStart}</td>
                      <td className="py-1" data-testid={`cell-invitations-${w.weekStart}`}>{w.invitations}</td>
                      <td className="py-1" data-testid={`cell-reminders-${w.weekStart}`}>{w.reminders}</td>
                      <td className="py-1" data-testid={`cell-responses-${w.weekStart}`}>{w.responses}</td>
                      <td className="py-1" data-testid={`cell-before-${w.weekStart}`}>{w.responsesBeforeReminder}</td>
                      <td className="py-1" data-testid={`cell-after-${w.weekStart}`}>{w.responsesAfterReminder}</td>
                      <td className="py-1" data-testid={`cell-rate-${w.weekStart}`}>{formatPercent(w.responseRate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : !loading ? (
            <p className="text-[12px] text-stone-500" data-testid="text-und-status-empty">
              {t("undersokelseStatus:ingenInvitasjonerSendtIValgt")}
            </p>
          ) : null}
        </Card>
      </div>
    </NerveShell>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="border rounded p-3 bg-stone-50" data-testid={testId}>
      <div className="text-[10px] uppercase tracking-wide text-stone-500">{label}</div>
      <div className="text-lg font-semibold mt-1">{value}</div>
    </div>
  );
}
