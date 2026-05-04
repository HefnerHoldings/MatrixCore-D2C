import { useMemo, useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, markedNav } from "./_shell";

const accent = ACCENTS.pink;

type FrontKey = "alle" | "vita-pura" | "royal-tan" | "nordic-glow";
type WindowKey = "4uker" | "8uker" | "12uker" | "26uker";

type WeekRow = {
  uke: string;
  iso: string;
  invitasjoner: number;
  paaminnelser: number;
  svarFor: number;     // svar mottatt før påminnelse ble sendt
  svarEtter: number;   // svar mottatt etter påminnelse
  front: FrontKey;
};

const ALLE_UKER: WeekRow[] = [
  { uke: "U18 · 27. apr", iso: "2026-W18", invitasjoner: 312, paaminnelser: 184, svarFor: 41, svarEtter: 38, front: "vita-pura" },
  { uke: "U17 · 20. apr", iso: "2026-W17", invitasjoner: 298, paaminnelser: 176, svarFor: 38, svarEtter: 41, front: "vita-pura" },
  { uke: "U16 · 13. apr", iso: "2026-W16", invitasjoner: 304, paaminnelser: 188, svarFor: 36, svarEtter: 44, front: "vita-pura" },
  { uke: "U15 · 6. apr",  iso: "2026-W15", invitasjoner: 286, paaminnelser: 174, svarFor: 34, svarEtter: 39, front: "vita-pura" },
  { uke: "U14 · 30. mar", iso: "2026-W14", invitasjoner: 274, paaminnelser: 168, svarFor: 31, svarEtter: 36, front: "vita-pura" },
  { uke: "U13 · 23. mar", iso: "2026-W13", invitasjoner: 268, paaminnelser: 162, svarFor: 29, svarEtter: 31, front: "vita-pura" },
  { uke: "U12 · 16. mar", iso: "2026-W12", invitasjoner: 252, paaminnelser: 158, svarFor: 28, svarEtter: 27, front: "vita-pura" },
  { uke: "U11 · 9. mar",  iso: "2026-W11", invitasjoner: 248, paaminnelser: 0,   svarFor: 27, svarEtter: 0,  front: "vita-pura" },
  { uke: "U10 · 2. mar",  iso: "2026-W10", invitasjoner: 236, paaminnelser: 0,   svarFor: 24, svarEtter: 0,  front: "vita-pura" },
  { uke: "U09 · 23. feb", iso: "2026-W09", invitasjoner: 224, paaminnelser: 0,   svarFor: 22, svarEtter: 0,  front: "vita-pura" },
  // Andre fronter (mindre volum, kun for filter-demo)
  { uke: "U18 · 27. apr", iso: "2026-W18", invitasjoner: 142, paaminnelser: 84,  svarFor: 18, svarEtter: 17, front: "royal-tan" },
  { uke: "U17 · 20. apr", iso: "2026-W17", invitasjoner: 138, paaminnelser: 78,  svarFor: 16, svarEtter: 19, front: "royal-tan" },
  { uke: "U18 · 27. apr", iso: "2026-W18", invitasjoner: 96,  paaminnelser: 56,  svarFor: 11, svarEtter: 13, front: "nordic-glow" },
  { uke: "U17 · 20. apr", iso: "2026-W17", invitasjoner: 92,  paaminnelser: 54,  svarFor: 10, svarEtter: 12, front: "nordic-glow" },
];

const FRONT_LABELS: Record<FrontKey, string> = {
  "alle": "Alle fronter",
  "vita-pura": "Vita Pura",
  "royal-tan": "Royal Tan",
  "nordic-glow": "Nordic Glow",
};

const WINDOW_LABELS: Record<WindowKey, string> = {
  "4uker": "4 siste uker",
  "8uker": "8 siste uker",
  "12uker": "12 siste uker",
  "26uker": "26 siste uker",
};

const WINDOW_WEEKS: Record<WindowKey, number> = {
  "4uker": 4, "8uker": 8, "12uker": 12, "26uker": 26,
};

function pct(n: number, d: number): string {
  if (d === 0) return "—";
  return `${((n / d) * 100).toFixed(1).replace(".", ",")}%`;
}

export default function Undersokelser() {
  const [front, setFront] = useState<FrontKey>("vita-pura");
  const [vindu, setVindu] = useState<WindowKey>("8uker");

  const filtered = useMemo(() => {
    const rows = front === "alle" ? ALLE_UKER : ALLE_UKER.filter((r) => r.front === front);
    // Aggreger per uke (iso) når "alle" er valgt
    const byWeek = new Map<string, WeekRow>();
    for (const r of rows) {
      const ex = byWeek.get(r.iso);
      if (!ex) {
        byWeek.set(r.iso, { ...r, front });
      } else {
        ex.invitasjoner += r.invitasjoner;
        ex.paaminnelser += r.paaminnelser;
        ex.svarFor      += r.svarFor;
        ex.svarEtter    += r.svarEtter;
      }
    }
    const sorted = Array.from(byWeek.values()).sort((a, b) => b.iso.localeCompare(a.iso));
    return sorted.slice(0, WINDOW_WEEKS[vindu]);
  }, [front, vindu]);

  const sum = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        invitasjoner: acc.invitasjoner + r.invitasjoner,
        paaminnelser: acc.paaminnelser + r.paaminnelser,
        svarFor:      acc.svarFor      + r.svarFor,
        svarEtter:    acc.svarEtter    + r.svarEtter,
      }),
      { invitasjoner: 0, paaminnelser: 0, svarFor: 0, svarEtter: 0 },
    );
  }, [filtered]);

  const totalSvar = sum.svarFor + sum.svarEtter;
  const svarprosent = sum.invitasjoner > 0 ? (totalSvar / sum.invitasjoner) * 100 : 0;
  const lift = sum.paaminnelser > 0 ? (sum.svarEtter / sum.paaminnelser) * 100 : 0;

  // Bars: svar-% per uke (eldst → nyest for lesbar trend)
  const trendUker = [...filtered].reverse();
  const trendData = trendUker.map((r) => {
    const tot = r.svarFor + r.svarEtter;
    return r.invitasjoner > 0 ? Math.round((tot / r.invitasjoner) * 1000) / 10 : 0;
  });
  const trendLabels = trendUker.map((r) => r.iso.slice(5));

  return (
    <NerveShell
      activeHub="marked"
      brand="Vita Pura"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Undersøkelser"]}
      pageTitle="Tilfredshets-undersøkelser"
      pageSubtitle="Status på utsendte invitasjoner, påminnelser og svarprosent"
      nav={markedNav("und")}
      accent={accent}
      headerActions={
        <>
          <button
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-export-csv"
          >
            ↓ Eksport CSV
          </button>
          <button
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-open-survey-builder"
          >
            ✎ Rediger undersøkelse
          </button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">
          {FRONT_LABELS[front]} · {WINDOW_LABELS[vindu]}
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
          Invitasjon utløses 14 dg etter levert ordre · påminnelse 5 dg etter invitasjon dersom svar mangler.
        </div>
      </div>

      {/* Filtre */}
      <div className="flex flex-wrap items-center gap-3 bg-white border border-slate-200 rounded-md px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Front</span>
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
            {(Object.keys(FRONT_LABELS) as FrontKey[]).map((k) => (
              <button
                key={k}
                onClick={() => setFront(k)}
                data-testid={`btn-filter-front-${k}`}
                className={`text-[12px] px-2.5 py-1 border-r border-slate-200 last:border-r-0 transition ${
                  front === k ? `${accent.bg} text-white` : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                {FRONT_LABELS[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Dato-vindu</span>
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
            {(Object.keys(WINDOW_LABELS) as WindowKey[]).map((k) => (
              <button
                key={k}
                onClick={() => setVindu(k)}
                data-testid={`btn-filter-window-${k}`}
                className={`text-[12px] px-2.5 py-1 border-r border-slate-200 last:border-r-0 transition ${
                  vindu === k ? `${accent.bg} text-white` : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                {WINDOW_LABELS[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="ml-auto text-[11px] text-slate-500" data-testid="text-row-count">
          {filtered.length} uker · {sum.invitasjoner.toLocaleString("no-NO")} invitasjoner
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="INVITASJONER SENDT"
          value={sum.invitasjoner.toLocaleString("no-NO")}
          sub="i valgt periode"
          delta={`${(sum.invitasjoner / Math.max(filtered.length, 1)).toFixed(0)} per uke`}
          deltaTone="neutral"
          icon="✉"
        />
        <KpiCard
          accent={accent}
          label="PÅMINNELSER SENDT"
          value={sum.paaminnelser.toLocaleString("no-NO")}
          sub={`${pct(sum.paaminnelser, sum.invitasjoner)} av invitasjoner`}
          delta="5 dg etter invitasjon"
          deltaTone="neutral"
          icon="↻"
        />
        <KpiCard
          accent={accent}
          label="SVAR TOTALT"
          value={totalSvar.toLocaleString("no-NO")}
          sub={`før: ${sum.svarFor} · etter: ${sum.svarEtter}`}
          delta={`+${sum.svarEtter} fra påminnelse`}
          deltaTone={sum.svarEtter > 0 ? "up" : "neutral"}
          icon="◉"
        />
        <KpiCard
          accent={accent}
          label="SVARPROSENT"
          value={svarprosent.toFixed(1).replace(".", ",") + "%"}
          sub="av invitasjoner"
          delta={sum.paaminnelser > 0 ? `påminnelses-lift: ${lift.toFixed(1).replace(".", ",")}%` : "ingen påminnelser"}
          deltaTone={lift > 15 ? "up" : "neutral"}
          icon="◎"
        />
      </div>

      <AiInsightRow
        items={[
          {
            tone: lift > 15 ? "mulighet" : "advarsel",
            label: "PÅMINNELSE-EFFEKT",
            text:
              sum.paaminnelser > 0
                ? `${sum.svarEtter} av ${sum.paaminnelser} påminnelser ga svar (${lift.toFixed(1).replace(".", ",")}%)`
                : "Ingen påminnelser sendt i valgt periode",
            sub:
              sum.paaminnelser > 0
                ? `Påminnelsen gir ca. ${Math.round((sum.svarEtter / Math.max(totalSvar, 1)) * 100)}% av alle svar — bekrefter hypotesen i Task #850.`
                : "Velg et lengre vindu for å se påminnelses-data.",
            testId: "ai-und-0",
          },
          {
            tone: svarprosent >= 25 ? "mulighet" : "advarsel",
            label: "SVARPROSENT",
            text: `${svarprosent.toFixed(1).replace(".", ",")}% av inviterte svarer`,
            sub:
              svarprosent >= 25
                ? "Over bransje-snitt (20–25%). Hold gjeldende kadens."
                : "Under mål (25%). Vurder tekst-justering eller bedre tidspunkt.",
            testId: "ai-und-1",
          },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Status per uke"
          subtitle={`Invitasjoner, påminnelser og svar (før / etter påminnelse) — ${WINDOW_LABELS[vindu].toLowerCase()}`}
          className="col-span-12"
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Uke</th>
                <th className="text-right">Invitasjoner</th>
                <th className="text-right">Påminnelser</th>
                <th className="text-right">Svar før</th>
                <th className="text-right">Svar etter</th>
                <th className="text-right">Svar totalt</th>
                <th className="text-right">Svar-%</th>
                <th className="text-right pr-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const tot = r.svarFor + r.svarEtter;
                const p = r.invitasjoner > 0 ? (tot / r.invitasjoner) * 100 : 0;
                const tone: "ok" | "warn" | "neutral" =
                  r.paaminnelser === 0 ? "neutral" : p >= 25 ? "ok" : "warn";
                const label =
                  r.paaminnelser === 0 ? "Ingen påminnelse" : p >= 25 ? "På mål" : "Under mål";
                return (
                  <tr
                    key={r.iso}
                    className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60"
                    data-testid={`row-week-${r.iso}`}
                  >
                    <td className="py-2 text-slate-800 font-medium">{r.uke}</td>
                    <td className="text-right tabular-nums text-slate-700" data-testid={`text-invitasjoner-${r.iso}`}>
                      {r.invitasjoner.toLocaleString("no-NO")}
                    </td>
                    <td className="text-right tabular-nums text-slate-700" data-testid={`text-paaminnelser-${r.iso}`}>
                      {r.paaminnelser > 0 ? r.paaminnelser.toLocaleString("no-NO") : "—"}
                    </td>
                    <td className="text-right tabular-nums text-slate-500" data-testid={`text-svar-for-${r.iso}`}>
                      {r.svarFor}
                    </td>
                    <td className={`text-right tabular-nums font-semibold ${r.svarEtter > 0 ? accent.text : "text-slate-400"}`} data-testid={`text-svar-etter-${r.iso}`}>
                      {r.svarEtter > 0 ? `+${r.svarEtter}` : "—"}
                    </td>
                    <td className="text-right tabular-nums font-semibold text-slate-900" data-testid={`text-svar-totalt-${r.iso}`}>
                      {tot}
                    </td>
                    <td className="text-right tabular-nums font-semibold text-slate-900" data-testid={`text-svar-pct-${r.iso}`}>
                      {pct(tot, r.invitasjoner)}
                    </td>
                    <td className="text-right pr-2">
                      <StatusPill tone={tone}>{label}</StatusPill>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200">
                <td className="py-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Sum</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-invitasjoner">{sum.invitasjoner.toLocaleString("no-NO")}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-paaminnelser">{sum.paaminnelser.toLocaleString("no-NO")}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-svar-for">{sum.svarFor}</td>
                <td className={`text-right tabular-nums font-semibold ${accent.text}`} data-testid="text-sum-svar-etter">+{sum.svarEtter}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-svar-totalt">{totalSvar}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900" data-testid="text-sum-svar-pct">{pct(totalSvar, sum.invitasjoner)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </Card>

        <Card
          title="Svarprosent per uke"
          subtitle="Trend (eldst → nyest)"
          className="col-span-7"
        >
          {trendData.length > 0 ? (
            <>
              <Bars data={trendData} color={accent.hex} labels={trendLabels} height={160} highlight={trendData.length - 1} />
              <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
                Snitt for valgt periode: <span className="font-semibold text-slate-800">{svarprosent.toFixed(1).replace(".", ",")}%</span>
                {" · "}Beste uke: <span className="font-semibold text-slate-800">{Math.max(...trendData).toFixed(1).replace(".", ",")}%</span>
              </div>
            </>
          ) : (
            <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded">
              Ingen data i valgt periode.
            </div>
          )}
        </Card>

        <Card
          title="Fordeling før / etter påminnelse"
          subtitle="Hvor svarene faktisk kommer fra"
          className="col-span-5"
        >
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="text-slate-700">Før påminnelse</span>
                <span className="font-semibold text-slate-900 tabular-nums" data-testid="text-share-for">
                  {pct(sum.svarFor, totalSvar)} ({sum.svarFor})
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded overflow-hidden">
                <div
                  className="h-full bg-slate-400"
                  style={{ width: totalSvar > 0 ? `${(sum.svarFor / totalSvar) * 100}%` : "0%" }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="text-slate-700">Etter påminnelse</span>
                <span className={`font-semibold tabular-nums ${accent.text}`} data-testid="text-share-etter">
                  {pct(sum.svarEtter, totalSvar)} ({sum.svarEtter})
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded overflow-hidden">
                <div
                  className={`h-full ${accent.bg}`}
                  style={{ width: totalSvar > 0 ? `${(sum.svarEtter / totalSvar) * 100}%` : "0%" }}
                />
              </div>
            </div>

            <div className="pt-3 mt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-1.5">
              <div className="flex justify-between">
                <span>Konvertering invitasjon → svar</span>
                <span className="font-semibold text-slate-800 tabular-nums">{pct(sum.svarFor + sum.svarEtter, sum.invitasjoner)}</span>
              </div>
              <div className="flex justify-between">
                <span>Konvertering påminnelse → svar</span>
                <span className="font-semibold text-slate-800 tabular-nums">{pct(sum.svarEtter, sum.paaminnelser)}</span>
              </div>
              <div className="flex justify-between">
                <span>Andel ekstra svar fra påminnelse</span>
                <span className={`font-semibold tabular-nums ${accent.text}`}>{pct(sum.svarEtter, totalSvar)}</span>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
