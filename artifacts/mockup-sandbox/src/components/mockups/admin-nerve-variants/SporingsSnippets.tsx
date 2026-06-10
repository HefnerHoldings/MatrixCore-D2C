import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, koblingerNav } from "./_shell";
import { useMarketingConnections } from "../../../hooks/useAdminApi";

const accent = ACCENTS.emerald;

const planlagteSnippets = [
  { id: "meta",      navn: "Meta Pixel",            type: "Annonse-sporing",  formaal: "Konvertering, retargeting" },
  { id: "ga4",       navn: "Google Analytics 4",    type: "Web-analyse",       formaal: "Trafikk, atferd, attribusjon" },
  { id: "gtm",       navn: "Google Tag Manager",    type: "Tag-orkestrering",  formaal: "Sentral tag-administrasjon" },
  { id: "tiktok",    navn: "TikTok Pixel",          type: "Annonse-sporing",   formaal: "Konvertering, retargeting" },
  { id: "klaviyo",   navn: "Klaviyo Onsite",        type: "E-post-sporing",    formaal: "Profil-berikelse, e-post-flows" },
  { id: "pinterest", navn: "Pinterest Tag",         type: "Annonse-sporing",   formaal: "Konvertering" },
  { id: "linkedin",  navn: "LinkedIn Insight Tag",  type: "B2B-sporing",       formaal: "B2B-leads" },
  { id: "snapchat",  navn: "Snap Pixel",            type: "Annonse-sporing",   formaal: "Konvertering" },
];

export default function SporingsSnippets() {
  const connQ = useMarketingConnections();
  const platformsConnected = new Set((connQ.data ?? []).map((c) => (c.platform ?? "").toLowerCase()));

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Infrastruktur", "Sporings-snippets"]}
      pageTitle="Sporings-snippets"
      pageSubtitle="Tredjeparts-piksler og analytiske tagger på nettstedet"
      nav={koblingerNav("tracking")}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard accent={accent} label="SNIPPETS REGISTRERT" value="0" sub="ingen sporings-tabell ennå" icon="≡" />
        <KpiCard accent={accent} label="AKTIVE"              value="—" sub="ikke målt"                  icon="✓" />
        <KpiCard accent={accent} label="HENDELSER 24T"        value="—" sub="ingen telemetri-kilde"      icon="◔" />
        <KpiCard accent={accent} label="MED FEIL"             value="—" sub="ikke målt"                  icon="!" />
      </div>

      <AiInsightRow
        items={[
          {
            tone: "advarsel",
            label: "MODUL IKKE AKTIVERT",
            text: "Sporings-snippets har ingen backend-kilde i nåværende build.",
            sub: "Når en pixel-/tag-tabell legges til vil status, hendelser og feil dukke opp her.",
          },
          {
            tone: "mulighet",
            label: "MARKEDSFØRINGS-KOBLINGER",
            text: connQ.isLoading
              ? "Henter status fra marketing-koblinger …"
              : connQ.error
                ? "Kunne ikke lese marketing-koblinger."
                : `${platformsConnected.size} markedsføringsplattform${platformsConnected.size === 1 ? "" : "er"} er koblet til via API.`,
            sub: "Pixels og tags installeres normalt parallelt med plattform-tilkobling.",
          },
        ]}
      />

      <div className="rounded-md border border-amber-200 bg-amber-50 p-4" data-testid="banner-not-configured">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded grid place-items-center bg-amber-200 text-amber-800 text-sm shrink-0">!</span>
          <div className="flex-1">
            <div className="text-[13px] font-semibold text-amber-900">Ikke konfigurert</div>
            <div className="text-[12px] text-amber-800 mt-1">
              Sporings-snippets vises her når en backend-kilde for pixel-status er på plass. I mellomtiden viser vi planlagt katalog under
              uten falske statistikk.
            </div>
            <div className="text-[10px] font-mono tracking-wider text-amber-700 mt-2">IKKE AKTIVERT</div>
          </div>
        </div>
      </div>

      <Card
        title="Planlagt katalog"
        subtitle="Snippets som typisk skal forvaltes når modulen er aktivert"
        action={
          <span className={`text-[11px] ${accent.text} font-mono tracking-wider`}>
            {planlagteSnippets.length} I PLANEN
          </span>
        }
      >
        <div className="overflow-x-auto" data-testid="table-snippets-planlagt">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-200">
                <th className="py-2 pr-3 font-medium">Snippet</th>
                <th className="py-2 px-3 font-medium">Type</th>
                <th className="py-2 px-3 font-medium">Formål</th>
                <th className="py-2 px-3 font-medium text-right">Plattform-kobling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(planlagteSnippets ?? []).map((s) => {
                const koblet =
                  platformsConnected.has(s.id) ||
                  (s.id === "ga4" && platformsConnected.has("google_ads"));
                return (
                  <tr key={s.id} data-testid={`row-snippet-${s.id}`}>
                    <td className="py-3 pr-3 font-medium text-slate-800">{s.navn}</td>
                    <td className="py-3 px-3 text-slate-600">{s.type}</td>
                    <td className="py-3 px-3 text-slate-500">{s.formaal}</td>
                    <td className="py-3 px-3 text-right">
                      {koblet ? (
                        <span className={`text-[11px] font-mono tracking-wider ${accent.text}`}>● kobling finnes</span>
                      ) : (
                        <span className="text-[11px] font-mono tracking-wider text-slate-400">○ ikke koblet</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </NerveShell>
  );
}
