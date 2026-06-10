import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, ACCENTS, useNerveNavSelect } from "./_shell";
import { useOrderStats } from "../../../hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("gavekort");

const valorer = [
  { v: "kr 250",   paa: true },
  { v: "kr 500",   paa: true },
  { v: "kr 1 000", paa: true },
  { v: "kr 2 000", paa: true },
];

const designVarianter = [
  { id: "klassisk",   navn: "Klassisk gull",   bg: "linear-gradient(135deg, #d4af37 0%, #8a6d1f 100%)", aktiv: true  },
  { id: "minimal",    navn: "Minimalistisk",   bg: "linear-gradient(135deg, #1f2937 0%, #0f172a 100%)", aktiv: false },
  { id: "sommer",     navn: "Sommer-edition",  bg: "linear-gradient(135deg, #f59e0b 0%, #ec4899 100%)", aktiv: false },
];

const innstillingToggles = [
  { label: "Send som e-post",       paa: true,  desc: "Mottaker får digitalt gavekort i innboksen umiddelbart." },
  { label: "Skriv ut PDF",          paa: false, desc: "Kjøper får PDF-versjon for utskrift som fysisk gavekort." },
  { label: "Påminnelse før utløp",  paa: true,  desc: "Mottaker får påminnelse 30 dager før gavekortet utløper." },
];

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

export default function Gavekort() {
  const statsQ = useOrderStats(30);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  const stats = statsQ.data;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Gavekort"]}
      pageTitle="Gavekort"
      pageSubtitle="Salg, innløsing og saldo-administrasjon for digitale gavekort"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-gavekort">↗ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-utsted-gavekort">+ Utsted gavekort</button>
        </>
      }
    >
      <StateNote tone="warn" testId="state-disclaimer-gavekort">
        Backend har ingen gavekort-tabell ennå — siden viser planlagt struktur. Reelle utstedelser, saldoer og innløsninger krever egen modul.
      </StateNote>

      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Gavekort-oversikt (planlagt)</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `Plattform har ${stats.totalOrders} ordre siste 30d som basis for fremtidig gavekort-måling.` : "Henter ordre-statistikk…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SOLGT 30d"    value="—"     sub="modul ikke aktiv"   delta="bygg modul"   deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="INNLØST 30d"  value="—"     sub="modul ikke aktiv"   delta="bygg modul"   deltaTone="neutral" icon="✓" />
        <KpiCard accent={accent} label="AKTIVE KORT"  value="—"     sub="modul ikke aktiv"   delta="bygg modul"   deltaTone="neutral" icon="◈" />
        <KpiCard accent={accent} label="ORDRE 30d"    value={stats ? String(stats.totalOrders) : "—"} sub={stats ? `${stats.completedOrders} fullført` : "—"} delta="ref-tall" deltaTone="up" icon="↗" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "MODUL · MANGLER",
            text: "Gift_cards-tabell må implementeres før reell drift",
            sub: "Forslag: gift_cards + gift_card_transactions + delivery-jobs.",
            onClick: goto("rapport"), testId: "ai-gavekort-0" },
          { tone: "mulighet", label: "POTENSIAL",
            text: stats ? `${stats.totalOrders} ordre / 30d gir basis for kampanje` : "Henter…",
            sub: "Julen øker typisk gavekort-salg 4x — planlegg kampanje fra 15. november.",
            onClick: goto("rapport"), testId: "ai-gavekort-1" },
        ]}
      />

      <Card title="Aktive gavekort" subtitle="Tabellen krever backend-implementering" className="col-span-12">
        <StateNote testId="state-gavekort-empty">
          Ingen gavekort kan vises før gift_cards-tabellen er bygget. Skissen til høyre viser planlagt design og innstillinger.
        </StateNote>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Backend-status" subtitle="Modul-tilgjengelighet" className="col-span-7">
          <ul className="space-y-2 text-[12px] text-slate-600">
            <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>gift_cards-tabell</span><span className="text-rose-600 font-semibold">Mangler</span></li>
            <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>gift_card_transactions</span><span className="text-rose-600 font-semibold">Mangler</span></li>
            <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>e-post-levering</span><span className="text-emerald-600 font-semibold">Resend OK</span></li>
            <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>SMS-levering</span><span className="text-emerald-600 font-semibold">Twilio OK</span></li>
            <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>orders-tabell</span><span className="text-emerald-600 font-semibold">OK</span></li>
            <li className="flex items-center justify-between border border-slate-100 rounded p-3"><span>order-stats endpoint</span><span className="text-emerald-600 font-semibold">OK</span></li>
          </ul>
          <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">Backend-modul må bygges før reelle gavekort kan utstedes.</div>
        </Card>

        <Card title="Gavekort-design & innstillinger" subtitle="Visuell — backend mangler" className="col-span-5">
          <div className="space-y-5">
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Design-preview</div>
              <div className="grid grid-cols-3 gap-2">
                {(designVarianter ?? []).map((d) => (
                  <button
                    key={d.id}
                    className={`relative rounded-md p-3 text-white text-[11px] aspect-[7/4] flex flex-col justify-between transition ${d.aktiv ? `ring-2 ${accent.ring}` : "ring-1 ring-slate-200"}`}
                    style={{ background: d.bg }}
                    data-testid={`design-${d.id}`}
                  >
                    <span className="font-semibold tracking-wider text-[10px] uppercase">Ditt Produkt</span>
                    <span className="text-[9px] opacity-80">{d.navn}</span>
                    {d.aktiv && <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-white shadow" />}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Faste valører</div>
              <div className="flex flex-wrap gap-2">
                {(valorer ?? []).map((v, i) => (
                  <button
                    key={i}
                    className={`text-[12px] px-3 py-1.5 rounded-md border ${v.paa ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500"}`}
                    data-testid={`valor-${i}`}
                  >
                    {v.v}
                  </button>
                ))}
                <button className="text-[12px] px-3 py-1.5 rounded-md border border-dashed border-slate-300 text-slate-500 hover:bg-slate-50" data-testid="valor-custom">+ Tillat egen verdi</button>
              </div>
            </div>

            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Gyldighets-periode</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  defaultValue={24}
                  className="w-20 text-[13px] bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:bg-white tabular-nums"
                  data-testid="input-gyldighet"
                />
                <span className="text-[12px] text-slate-600">måneder fra utstedelse</span>
              </div>
            </div>

            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Levering & varsler</div>
              <ul className="divide-y divide-slate-100">
                {(innstillingToggles ?? []).map((t, i) => (
                  <li key={i} className="py-2.5 flex items-start gap-3 first:pt-0 last:pb-0">
                    <button
                      className={`relative w-9 h-5 rounded-full shrink-0 transition ${t.paa ? accent.bg : "bg-slate-200"}`}
                      data-testid={`toggle-innstilling-${i}`}
                      aria-pressed={t.paa}
                    >
                      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${t.paa ? "left-[18px]" : "left-0.5"}`} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] font-medium text-slate-800">{t.label}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{t.desc}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
