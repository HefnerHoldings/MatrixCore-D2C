import { useCallback } from "react";
import { ACCENTS, AiInsightRow, Card, KpiCard, LineChart, NavSection, NerveShell, StatusPill } from "./_shell";
import { ApiNokkelDetaljDrawerOverlay, ApiNokkelRecord } from "./ApiNokkelDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.emerald;

const nav: NavSection[] = [
  {
    label: "OVERSIKT",
    items: [
      { id: "hub", label: "Koblinger-hub", icon: <span>⌂</span>, dot: true },
      { id: "logg", label: "Sync-logg", icon: <span>≡</span>, badge: 1248 },
    ],
  },
  {
    label: "KILDER",
    items: [
      { id: "kilder", label: "Alle kilder", icon: <span>⊕</span>, badge: 8 },
      { id: "webhooks", label: "Webhooks", icon: <span>◇</span>, badge: 12 },
      { id: "api", label: "API-nøkler", icon: <span>◈</span>, active: true },
    ],
  },
];

type Owner = { name: string; initials: string; color: string };

type Key = {
  navn: string;
  masked: string;
  scopes: string[];
  sist: string;
  kall7: string;
  owner: Owner;
  opprettet: string;
  alder: string;
  status: "ok" | "warn" | "crit";
};

const keys: Key[] = [
  { navn: "OpenAI prod",            masked: "sk-proj-•••• •••• 4f8c", scopes: ["chat", "embeddings"],         sist: "for 12 sek",  kall7: "8 240",  owner: { name: "Silje L.",  initials: "SL", color: "#0891B2" }, opprettet: "12. mar 2025",  alder: "62 dg",  status: "ok"   },
  { navn: "Anthropic prod",         masked: "sk-ant-•••• •••• 9a21",  scopes: ["messages", "long-context"],   sist: "for 38 sek",  kall7: "1 850",  owner: { name: "Marius O.", initials: "MO", color: "#7C3AED" }, opprettet: "04. apr 2025",  alder: "39 dg",  status: "ok"   },
  { navn: "Resend transactional",   masked: "re_•••• •••• 7c2d",      scopes: ["emails.send", "domains"],     sist: "for 1 min",   kall7: "612",    owner: { name: "Henrik V.", initials: "HV", color: "#059669" }, opprettet: "18. jan 2025",  alder: "118 dg", status: "warn" },
  { navn: "Twilio SMS",             masked: "AC•••• •••• b41e",       scopes: ["messages.send", "verify"],    sist: "for 4 min",   kall7: "184",    owner: { name: "Henrik V.", initials: "HV", color: "#059669" }, opprettet: "22. feb 2025",  alder: "84 dg",  status: "ok"   },
  { navn: "Stripe live",            masked: "sk_live_•••• •••• 22ef", scopes: ["charges", "customers", "refunds"], sist: "for 7 min", kall7: "342",  owner: { name: "Silje L.",  initials: "SL", color: "#0891B2" }, opprettet: "08. nov 2024",  alder: "186 dg", status: "warn" },
  { navn: "Shopify admin",          masked: "shpat_•••• •••• 8fa1",   scopes: ["read_products", "write_orders", "read_inventory"], sist: "for 14 sek", kall7: "12 480", owner: { name: "Silje L.", initials: "SL", color: "#0891B2" }, opprettet: "12. mar 2025", alder: "62 dg", status: "ok"   },
  { navn: "Meta system-user",       masked: "EAAB•••• •••• 19c7",     scopes: ["ads_management", "leads_retrieval"], sist: "for 32 sek", kall7: "1 240",  owner: { name: "Solveig E.", initials: "SE", color: "#F59E0B" }, opprettet: "10. feb 2025",  alder: "94 dg",  status: "ok"   },
  { navn: "Klaviyo private",        masked: "pk_•••• •••• 5d2b",      scopes: ["profiles:read", "events:write"], sist: "for 2 min",  kall7: "812",    owner: { name: "Anna B.",   initials: "AB", color: "#DB2777" }, opprettet: "28. okt 2024",  alder: "192 dg", status: "warn" },
];

const callsPerHour: number[] = [
  640, 580, 520, 480, 460, 520, 720, 1180, 1480, 1640, 1820, 2040,
  2180, 2240, 2120, 2080, 2160, 2240, 2120, 1880, 1640, 1420, 1180, 940,
];
const callLabels = ["00", "02", "04", "06", "08", "10", "12", "14", "16", "18", "20", "22"];

type SecEvent = {
  tid: string;
  type: string;
  desc: string;
  navn: string;
  tone: "ok" | "warn" | "crit";
};

const secEvents: SecEvent[] = [
  { tid: "for 18 min",  type: "Innlogging fra ny IP",       desc: "OpenAI prod brukt fra 84.215.x.x — Oslo", navn: "OpenAI prod",      tone: "warn" },
  { tid: "for 2 t",     type: "Mistenkelig volum",          desc: "Klaviyo private — 4 800 kall på 8 min",   navn: "Klaviyo private",  tone: "crit" },
  { tid: "for 4 t",     type: "Scope-eskalering forsøk",   desc: "Stripe live — write_charges avvist",      navn: "Stripe live",      tone: "warn" },
  { tid: "i går 22:14", type: "Ny nøkkel opprettet",        desc: "Meta system-user — opprettet av Solveig E.", navn: "Meta system-user", tone: "ok"   },
  { tid: "for 2 dg",    type: "Innlogging fra ny IP",       desc: "Shopify admin brukt fra 195.74.x.x — Trondheim", navn: "Shopify admin", tone: "warn" },
  { tid: "for 5 dg",    type: "Rotasjon utført",            desc: "Resend transactional — rotert av Henrik V.", navn: "Resend transactional", tone: "ok"   },
];

const seTone = (tone: SecEvent["tone"]) => (tone === "crit" ? "text-rose-600" : tone === "warn" ? "text-amber-600" : "text-emerald-600");

export function ApiNoklerPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const buildNokkel = (idx: number): ApiNokkelRecord => {
    const k = keys[idx];
    return {
      id: String(idx),
      navn: k.navn,
      masked: k.masked,
      scopes: k.scopes,
      sist: k.sist,
      kall7: k.kall7,
      ownerName: k.owner.name,
      ownerInitials: k.owner.initials,
      ownerColor: k.owner.color,
      opprettet: k.opprettet,
      alder: k.alder,
      status: k.status,
    };
  };
  const resolveNokkel = useCallback((id: string): ApiNokkelRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= keys.length) return null;
    return buildNokkel(idx);
  }, []);
  const [valgtNokkel, setValgtNokkel] = useOverlayParam<ApiNokkelRecord>("nokkel", resolveNokkel);
  return (
    <>
      {embedded ? (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">API-nøkler</div>
            <div className="text-sm text-slate-500 mt-0.5">14 aktive nøkler · 28,4k kall siste døgn · 2 nøkler over 90 dager gamle.</div>
          </div>
          <div className="flex items-center gap-2">
            <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-rotate-all">↻ Roter alle</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-key">+ Generer ny nøkkel</button>
          </div>
        </div>
      ) : (
        <div>
          <div className="text-[22px] font-semibold text-slate-900">API-nøkler</div>
          <div className="text-sm text-slate-500 mt-0.5">14 aktive nøkler · 28,4k kall siste døgn · 2 nøkler over 90 dager gamle.</div>
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE NØKLER"     value="14"    sub="8 plattformer"           delta="+1 denne uka"   deltaTone="up"   icon="◈" />
        <KpiCard accent={accent} label="KALL 24T"          value="28,4k" sub="snitt 24,2k / døgn"      delta="+18% vs i går"  deltaTone="up"   icon="≡" />
        <KpiCard accent={accent} label="FEILEDE"           value="14"    sub="0,05 % av total"         delta="−6 vs i går"    deltaTone="up"   icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-RESPONS"  value="124 ms" sub="måltall 250 ms"          delta="−18 ms denne uka" deltaTone="up" icon="↻" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "SIKKERHETS-ALARM", text: "OpenAI prod ble brukt fra ny IP (84.215.x.x · Oslo) for 18 min siden", sub: "IP-en er ikke i godkjent-listen. Hvis dette ikke er deg — roter nøkkelen umiddelbart." },
          { tone: "advarsel", label: "ROTASJON",          text: "2 nøkler er over 90 dager gamle: Stripe live (186 dg) og Klaviyo private (192 dg)", sub: "Anbefalt rotasjon hver 90. dag. Bruk «Roter alle» for å starte sekvensiell rotasjon uten nedetid." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card
        title="Nøkler"
        subtitle="8 av 14 vist · alle med aktiv tilgang"
        className="col-span-12"
        action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-show-all-keys">SE ALLE 14 →</button>}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Navn</th>
                <th className="text-left py-2 font-medium">Maskert nøkkel</th>
                <th className="text-left py-2 font-medium">Skopes</th>
                <th className="text-left py-2 font-medium">Sist brukt</th>
                <th className="text-right py-2 font-medium">Kall 7d</th>
                <th className="text-left pl-4 py-2 font-medium">Eier</th>
                <th className="text-left py-2 font-medium">Opprettet</th>
                <th className="text-left py-2 font-medium">Status</th>
                <th className="text-right py-2 font-medium">Handling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {keys.map((k, i) => (
                <tr
                  key={k.navn}
                  className="cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtNokkel(buildNokkel(i), String(i))}
                  data-testid={`row-key-${i}`}
                >
                  <td className="py-2.5 font-medium text-slate-800">{k.navn}</td>
                  <td className="py-2.5 font-mono text-[11px] text-slate-500">{k.masked}</td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {k.scopes.map((s) => (
                        <span key={s} className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${accent.soft} ${accent.text}`} data-testid={`chip-scope-${i}-${s}`}>{s}</span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 text-[11px] text-slate-500 font-mono whitespace-nowrap">{k.sist}</td>
                  <td className="py-2.5 text-right tabular-nums font-semibold text-slate-800">{k.kall7}</td>
                  <td className="pl-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full text-[10px] grid place-items-center font-semibold text-white" style={{ background: k.owner.color }}>{k.owner.initials}</div>
                      <span className="text-[12px] text-slate-700">{k.owner.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                    {k.opprettet}
                    <div className="text-[10px] font-mono text-slate-400">{k.alder}</div>
                  </td>
                  <td className="py-2.5">
                    <StatusPill tone={k.status}>
                      {k.status === "ok" ? "● aktiv" : k.status === "warn" ? "▲ rotér snart" : "! blokkér"}
                    </StatusPill>
                  </td>
                  <td className="py-2.5 text-right">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-rotate-key-${i}`}>Roter →</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          className="col-span-7"
          title="API-kall per time"
          subtitle="Siste 24 timer · alle nøkler samlet"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ background: accent.hex }} />
                Kall / time
              </span>
            </div>
          }
        >
          <LineChart series={callsPerHour} color={accent.hex} labels={callLabels} height={200} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Topp-time: <span className="font-semibold text-slate-800">2 240 kall</span> kl. 14:00</div>
            <div>Total: <span className="font-semibold text-slate-800">28 412 kall</span></div>
          </div>
        </Card>

        <Card
          className="col-span-5"
          title="Sikkerhets-events"
          subtitle="Siste 7 dager · 6 hendelser"
          action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-view-audit">SE FULL AUDIT-LOGG →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {secEvents.map((e, i) => (
              <li key={i} className="py-2.5 flex items-start gap-3" data-testid={`row-secevent-${i}`}>
                <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${e.tone === "crit" ? "bg-rose-500" : e.tone === "warn" ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className={`text-[12px] font-semibold ${seTone(e.tone)}`}>{e.type}</div>
                  <div className="text-[12px] text-slate-700 truncate">{e.desc}</div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">{e.navn}</div>
                </div>
                <div className="text-[10px] font-mono text-slate-400 whitespace-nowrap">{e.tid}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    {valgtNokkel && <ApiNokkelDetaljDrawerOverlay record={valgtNokkel} onClose={() => setValgtNokkel(null)} />}
    </>
  );
}

export default function ApiNokler() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "API-nøkler"]}
      pageTitle="API-nøkler"
      pageSubtitle="Tilkoblinger, skopes, bruksvolum og rotasjon på tvers av plattformer"
      nav={nav}
      accent={accent}
    >
      <ApiNoklerPanel />
    </NerveShell>
  );
}
