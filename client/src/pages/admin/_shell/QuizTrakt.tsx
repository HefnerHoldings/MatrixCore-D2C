// Admin-rapport for Quiz-konverterings-trakten. Viser hele trakten
// (startere → fullføringer → utstedt → sendt → påminnet → innløst →
// omsetning), per-quiz drilldown, topp-konverterende svar-kombinasjoner
// og CSV-eksport. Henter fra GET /api/admin/quiz-funnel.

import { useEffect, useState } from "react";
import { Card, ACCENTS } from "./_shell";
import { Button } from "@/components/ui/button";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;

interface FunnelTotals {
  starters: number;
  completions: number;
  issued: number;
  sent: number;
  reminded: number;
  redeemed: number;
  revenueOre: number;
  revenueKr: number;
  conversionRateFromIssued: number;
  conversionRateFromCompletion: number;
}
interface PerQuiz extends FunnelTotals {
  quizSlug: string;
}
interface VariantRow {
  quizSlug: string;
  variantKey: string;
  offers: number;
  redeemed: number;
  conversionRate: number;
  revenueOre: number;
  isBaseline: boolean;
  zScore: number | null;
  pValue: number | null;
  significant: boolean;
}
interface RecentOffer {
  id: string;
  quizSlug: string;
  productSlug: string;
  discountCode: string;
  discountKind: string;
  discountValue: number;
  variantKey: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  marketingConsent: boolean;
  emailStatus: string;
  emailError: string | null;
  smsStatus: string | null;
  smsError: string | null;
  reminderEmailStatus: string | null;
  reminderSmsStatus: string | null;
  redeemedOrderId: string | null;
  redeemedAt: string | null;
  expiresAt: string;
  createdAt: string;
  revenueOre: number;
}
interface ComboRow {
  quizSlug: string;
  combo: string;
  offers: number;
  redeemed: number;
  conversionRate: number;
}
interface FunnelReport {
  frontId: string | null;
  scope: "all" | "front";
  days: number;
  totals: FunnelTotals;
  perQuiz: PerQuiz[];
  topAnswerCombos: ComboRow[];
  perVariant: VariantRow[];
  recent: RecentOffer[];
}

function formatDiscount(kind: string, value: number): string {
  if (kind === "percent") return `${value} %`;
  if (kind === "free_shipping") return "Gratis frakt";
  return `kr ${(value / 100).toFixed(0)}`;
}

function formatPercent(v: number): string {
  return `${(v * 100).toFixed(1)} %`;
}

function formatKr(ore: number): string {
  return `kr ${(ore / 100).toFixed(0)}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", { timeZone: "Europe/Oslo" });
  } catch {
    return iso;
  }
}

export default function QuizTrakt() {
  const [data, setData] = useState<FunnelReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [featureOff, setFeatureOff] = useState(false);

  function load(d: number) {
    setLoading(true);
    setError(null);
    setFeatureOff(false);
    fetch(`/api/admin/quiz-funnel?days=${d}`, { credentials: "include" })
      .then(async (res) => {
        if (res.status === 403) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          if (body.error === "feature_disabled") {
            setFeatureOff(true);
            return null;
          }
        }
        if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
        return res.json() as Promise<FunnelReport>;
      })
      .then((r) => { if (r) setData(r); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load(days);
  }, [days]);

  return (
    <div className="space-y-4 p-4" data-testid="page-quiz-trakt">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">Quiz-trakt</h1>
          <p className="text-[12px] text-stone-500">
            {t("quizTrakt:konverteringsRapportForAutoUtstedte")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            data-testid="select-quiz-trakt-days"
            className="h-9 border rounded px-2 text-[12px]"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={7}>Siste 7 dager</option>
            <option value={30}>Siste 30 dager</option>
            <option value={90}>Siste 90 dager</option>
          </select>
          <Button
            type="button"
            data-testid="button-quiz-trakt-export"
            size="sm"
            variant="outline"
            onClick={() => { window.location.href = `/api/admin/quiz-funnel/export.csv?days=${days}`; }}
          >
            Eksporter CSV
          </Button>
          <Button
            type="button"
            data-testid="button-quiz-trakt-refresh"
            size="sm"
            variant="outline"
            onClick={() => load(days)}
          >
            Oppdater
          </Button>
        </div>
      </div>

      {featureOff && (
        <Card title="Funnel-feature er av" subtitle={t("quizTrakt:skruPaaQuizKonverteringsTrakt")} accent={ACCENTS.amber}>
          <p data-testid="text-quiz-trakt-feature-off" className="text-[12px] text-stone-600">
            {t("quizTrakt:rapportenErTomFordi")} <code>quiz_conversion_funnel</code>{t("quizTrakt:featurenIkkeErPaa")}
            {t("quizTrakt:aktiverDenUnderInnstillingerFunksjoner")}
          </p>
        </Card>
      )}

      {error && (
        <Card title="Feil" subtitle="Kunne ikke laste rapporten" accent={ACCENTS.amber}>
          <p data-testid="text-quiz-trakt-error" className="text-[12px] text-rose-600">{error}</p>
        </Card>
      )}

      {!featureOff && (
        <Card title="Trakt-totaler" subtitle={t("quizTrakt:helePeriodenAlleQuizerPaa")} accent={accent}>
          {loading ? (
            <p className="text-[12px] text-stone-500" data-testid="text-quiz-trakt-loading">Laster …</p>
          ) : data ? (
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3" data-testid="block-quiz-trakt-totals">
              <Stat label="Startet quiz" value={String(data.totals.starters)} testId="stat-starters" />
              <Stat label={t("quizTrakt:fullfoertMRegel")} value={String(data.totals.completions)} testId="stat-completions" />
              <Stat label="Tilbud utstedt" value={String(data.totals.issued)} testId="stat-issued" />
              <Stat label={t("quizTrakt:ePostSendt")} value={String(data.totals.sent)} testId="stat-sent" />
              <Stat label={t("quizTrakt:paaminnet")} value={String(data.totals.reminded)} testId="stat-reminded" />
              <Stat label={t("quizTrakt:kjoept")} value={String(data.totals.redeemed)} testId="stat-redeemed" />
              <Stat label="Omsetning" value={formatKr(data.totals.revenueOre)} testId="stat-revenue" />
            </div>
          ) : null}
          {data && (
            <div className="mt-3 grid grid-cols-2 gap-3 text-[12px] text-stone-600">
              <div data-testid="stat-conv-from-issued">
                {t("quizTrakt:konverteringFraUtstedtKjoep")}: <strong>{formatPercent(data.totals.conversionRateFromIssued)}</strong>
              </div>
              <div data-testid="stat-conv-from-completion">
                {t("quizTrakt:konverteringFraFullfoertKjoep")}: <strong>{formatPercent(data.totals.conversionRateFromCompletion)}</strong>
              </div>
            </div>
          )}
        </Card>
      )}

      {!featureOff && (
        <Card title="Per quiz" subtitle="Bryter ned trakten per quiz-slug" accent={accent}>
          {data && data.perQuiz.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]" data-testid="table-quiz-trakt-per-quiz">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-1">Quiz</th>
                    <th className="py-1">Startet</th>
                    <th className="py-1">{t("quizTrakt:fullfoert")}</th>
                    <th className="py-1">Utstedt</th>
                    <th className="py-1">Sendt</th>
                    <th className="py-1">{t("quizTrakt:paaminnet")}</th>
                    <th className="py-1">{t("quizTrakt:kjoept")}</th>
                    <th className="py-1">Omsetning</th>
                    <th className="py-1">{t("quizTrakt:rateUtstKjoep")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.perQuiz.map((row) => (
                    <tr key={row.quizSlug} className="border-b" data-testid={`row-quiz-${row.quizSlug}`}>
                      <td className="py-1 font-medium">{row.quizSlug}</td>
                      <td className="py-1">{row.starters}</td>
                      <td className="py-1">{row.completions}</td>
                      <td className="py-1">{row.issued}</td>
                      <td className="py-1">{row.sent}</td>
                      <td className="py-1">{row.reminded}</td>
                      <td className="py-1">{row.redeemed}</td>
                      <td className="py-1">{formatKr(row.revenueOre)}</td>
                      <td className="py-1">{formatPercent(row.conversionRateFromIssued)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[12px] text-stone-500" data-testid="text-quiz-trakt-empty">
              {t("quizTrakt:ingenTilbudUtstedtIPerioden")}
            </p>
          )}
        </Card>
      )}

      {!featureOff && data && data.perVariant.length > 0 && (
        <Card
          title="A/B-test per variant"
          subtitle="Per quiz: konvertering og signifikans (z-test, p<0.05) vs. baseline"
          accent={accent}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="table-quiz-trakt-variants">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-1">Quiz</th>
                  <th className="py-1">Variant</th>
                  <th className="py-1">Tilbud</th>
                  <th className="py-1">{t("quizTrakt:kjoept")}</th>
                  <th className="py-1">Konv.</th>
                  <th className="py-1">Omsetning</th>
                  <th className="py-1">vs. baseline</th>
                </tr>
              </thead>
              <tbody>
                {data.perVariant.map((v, i) => (
                  <tr
                    key={`${v.quizSlug}:${v.variantKey}`}
                    className="border-b"
                    data-testid={`row-variant-${v.quizSlug}-${v.variantKey}`}
                  >
                    <td className="py-1 font-medium">{v.quizSlug}</td>
                    <td className="py-1 font-mono">
                      {v.variantKey}
                      {v.isBaseline && (
                        <span className="ml-1 text-[10px] text-stone-500">(baseline)</span>
                      )}
                    </td>
                    <td className="py-1">{v.offers}</td>
                    <td className="py-1">{v.redeemed}</td>
                    <td className="py-1">{formatPercent(v.conversionRate)}</td>
                    <td className="py-1">{formatKr(v.revenueOre)}</td>
                    <td className="py-1">
                      {v.isBaseline ? (
                        <span className="text-stone-400">—</span>
                      ) : v.pValue !== null ? (
                        <span
                          className={v.significant ? "text-emerald-600 font-semibold" : "text-stone-500"}
                          data-testid={`text-variant-pvalue-${v.quizSlug}-${v.variantKey}-${i}`}
                        >
                          {v.significant ? "★ " : ""}p={v.pValue.toFixed(3)}
                          {v.zScore !== null ? ` (z=${v.zScore.toFixed(2)})` : ""}
                        </span>
                      ) : (
                        <span className="text-stone-400">n/a</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {!featureOff && data && data.topAnswerCombos.length > 0 && (
        <Card title="Topp svar-kombinasjoner" subtitle={t("quizTrakt:hvilkeSvarKonvertererBestTil")} accent={accent}>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="table-quiz-trakt-combos">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-1">Quiz</th>
                  <th className="py-1">Svar-kombinasjon</th>
                  <th className="py-1">Tilbud</th>
                  <th className="py-1">{t("quizTrakt:kjoept")}</th>
                  <th className="py-1">Rate</th>
                </tr>
              </thead>
              <tbody>
                {data.topAnswerCombos.map((c, i) => (
                  <tr key={i} className="border-b" data-testid={`row-combo-${i}`}>
                    <td className="py-1 font-medium">{c.quizSlug}</td>
                    <td className="py-1 text-stone-600">{c.combo}</td>
                    <td className="py-1">{c.offers}</td>
                    <td className="py-1">{c.redeemed}</td>
                    <td className="py-1">{formatPercent(c.conversionRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {!featureOff && (
        <Card title="Siste 50 tilbud" subtitle={t("quizTrakt:nyesteFoerst")} accent={accent}>
          {data && data.recent.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]" data-testid="table-quiz-trakt-recent">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-1">Opprettet</th>
                    <th className="py-1">Quiz</th>
                    <th className="py-1">Produkt</th>
                    <th className="py-1">Kode</th>
                    <th className="py-1">Rabatt</th>
                    <th className="py-1">Variant</th>
                    <th className="py-1">E-post</th>
                    <th className="py-1">Tlf</th>
                    <th className="py-1">Samtykke</th>
                    <th className="py-1">E-post status</th>
                    <th className="py-1">SMS status</th>
                    <th className="py-1">{t("quizTrakt:paaminnetEPost")}</th>
                    <th className="py-1">{t("quizTrakt:paaminnetSms")}</th>
                    <th className="py-1">{t("quizTrakt:kjoept")}</th>
                    <th className="py-1">Omsetning</th>
                    <th className="py-1">{t("quizTrakt:utloeper")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((o) => (
                    <tr key={o.id} className="border-b" data-testid={`row-offer-${o.id}`}>
                      <td className="py-1">{formatDate(o.createdAt)}</td>
                      <td className="py-1">{o.quizSlug}</td>
                      <td className="py-1">{o.productSlug}</td>
                      <td className="py-1 font-mono">{o.discountCode}</td>
                      <td className="py-1">{formatDiscount(o.discountKind, o.discountValue)}</td>
                      <td className="py-1 font-mono text-[10px]">{o.variantKey ?? "—"}</td>
                      <td className="py-1">{o.customerEmail ?? "—"}</td>
                      <td className="py-1" data-testid={`text-phone-${o.id}`}>{o.customerPhone ?? "—"}</td>
                      <td className="py-1">{o.marketingConsent ? "Ja" : "Nei"}</td>
                      <td className="py-1">{o.emailStatus}{o.emailError ? ` (${o.emailError})` : ""}</td>
                      <td className="py-1" data-testid={`text-sms-status-${o.id}`}>
                        {o.smsStatus ? `${o.smsStatus}${o.smsError ? ` (${o.smsError})` : ""}` : "—"}
                      </td>
                      <td className="py-1">{o.reminderEmailStatus ?? "—"}</td>
                      <td className="py-1">{o.reminderSmsStatus ?? "—"}</td>
                      <td className="py-1">{o.redeemedAt ? formatDate(o.redeemedAt) : "—"}</td>
                      <td className="py-1">{o.revenueOre > 0 ? formatKr(o.revenueOre) : "—"}</td>
                      <td className="py-1">{formatDate(o.expiresAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[12px] text-stone-500">{t("quizTrakt:ingenTilbudAaVise")}</p>
          )}
        </Card>
      )}
    </div>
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
