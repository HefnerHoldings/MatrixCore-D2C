import { useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, ACCENTS, useNerveNavSelect } from "./_shell";
import { RabattSkaperOverlay } from "./RabattSkaper";
import { useOrderStats } from "../../../hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("rabatt");

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

export default function Rabatter() {
  const [visSkaper, setVisSkaper] = useState(false);
  const statsQ = useOrderStats(30);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  const stats = statsQ.data;

  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Rabatter & koder"]}
      pageTitle="Rabatter & koder"
      pageSubtitle="Administrer rabatt-koder, mål konverterings-løft og overvåk misbruk"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-codes">↥ Importer fra fil</button>
          <button onClick={() => setVisSkaper(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-code">+ Ny kode</button>
        </>
      }
    >
      <StateNote tone="warn" testId="state-disclaimer-rabatt">
        Backend har ingen rabatt-/coupon-tabell ennå — siden viser ordre-omfang som referanse for fremtidig rabatt-impact-måling. Reelle rabatt-koder må implementeres som egen modul.
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Rabatt-koder (planlagt)</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `Plattform har ${stats.totalOrders} ordre siste 30d som basis for fremtidig kampanje-måling.` : "Henter ordre-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KODER"          value="—"     sub="modul ikke aktiv" delta="bygg modul"   deltaTone="neutral" icon="%" />
        <KpiCard accent={accent} label="ORDRE 30d"             value={stats ? String(stats.totalOrders) : "—"} sub="basis for måling" delta={stats ? `${stats.completedOrders} fullført` : "henter…"} deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="OMSETNING 30d"         value={stats ? `${Math.round(stats.totalRevenue / 1000)}k` : "—"} sub="NOK · alle ordre" delta="ref-tall"     deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="KONVERTERINGS-LØFT"    value="—"     sub="ikke målt"        delta="krev modul"   deltaTone="neutral" icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "MODUL · MANGLER",
            text: "Rabatt-/kupong-modul må implementeres i backend før reell drift",
            sub: "Forslag: discount_codes-tabell + applied_discounts-relasjon på orders.",
            onClick: goto("rapport"), testId: "ai-rabatt-0" },
          { tone: "mulighet", label: "POTENSIAL",
            text: stats ? `${stats.totalOrders} ordre / 30d kan måles for kampanje-effekt` : "Henter…",
            sub: "Når modulen er på plass kan vi fordele AOV-løft per kode.",
            onClick: goto("rapport"), testId: "ai-rabatt-1" },
        ]}
      />

      <Card title="Rabatt-koder" subtitle="Tabellen krever backend-implementering" className="col-span-12">
        <StateNote testId="state-rabatt-empty">
          Ingen rabatt-koder kan vises før discount_codes-tabellen er bygget. Bruk «+ Ny kode» for å åpne skisse-skjema (lagrer ikke).
        </StateNote>
      </Card>

      <Card title="Backend-status" subtitle="Modul-tilgjengelighet" className="col-span-12">
        <ul className="grid grid-cols-3 gap-4 text-[12px] text-slate-600">
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>discount_codes-tabell</span><span className="text-rose-600 font-semibold">Mangler</span></li>
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>applied_discounts-relasjon</span><span className="text-rose-600 font-semibold">Mangler</span></li>
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>Misbruks-overvåking</span><span className="text-rose-600 font-semibold">Mangler</span></li>
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>orders-tabell</span><span className="text-emerald-600 font-semibold">OK</span></li>
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>order-stats endpoint</span><span className="text-emerald-600 font-semibold">OK</span></li>
          <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>Vipps/Klarna-integrasjon</span><span className="text-emerald-600 font-semibold">OK</span></li>
        </ul>
      </Card>
    </NerveShell>
    {visSkaper && <RabattSkaperOverlay onClose={() => setVisSkaper(false)} />}
    </>
  );
}
