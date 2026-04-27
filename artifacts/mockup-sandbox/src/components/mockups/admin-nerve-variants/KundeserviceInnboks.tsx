import { useCallback } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { SakDetaljDrawerOverlay, SakRecord } from "./SakDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";

const accent = ACCENTS.blue;

const nav = nettbutikkNav("innboks");

type Channel = "Chat" | "E-post" | "Instagram" | "Facebook" | "Telefon";
type Priority = "Høy" | "Middels" | "Lav";

const channelIcon: Record<Channel, string> = {
  "Chat":      "◐",
  "E-post":    "✉",
  "Instagram": "◉",
  "Facebook":  "◈",
  "Telefon":   "◔",
};

const channelFilters: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",       count: 18, active: true },
  { label: "Chat",       count: 6 },
  { label: "E-post",     count: 7 },
  { label: "Instagram",  count: 3 },
  { label: "Facebook",   count: 1 },
  { label: "Telefon",    count: 1 },
];

const prioFilters: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",    count: 18, active: true },
  { label: "Høy",     count: 4 },
  { label: "Middels", count: 9 },
  { label: "Lav",     count: 5 },
];

const statusFilters: { label: string; active?: boolean }[] = [
  { label: "Åpne", active: true },
  { label: "Venter på kunde" },
  { label: "Eskalert" },
  { label: "Løst" },
];

const tildelt: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",            count: 18, active: true },
  { label: "Anna B.",         count: 6 },
  { label: "Marius O.",       count: 4 },
  { label: "Solveig E.",      count: 5 },
  { label: "Ikke tildelt",    count: 3 },
];

type SakRow = {
  id: string;
  navn: string;
  initialer: string;
  kanal: Channel;
  preview: string;
  tag: string;
  ventet: string;
  prioritet: Priority;
  tildelt: string;
  selected?: boolean;
};

const saker: SakRow[] = [
  { id: "S-9821", navn: "Ingrid Halvorsen", initialer: "IH", kanal: "Chat",      preview: "Hei, har bestilt Self-Tan Mousse Light men har ikke fått sporings-link…", tag: "Frakt",       ventet: "4 t 12 m", prioritet: "Høy",     tildelt: "AB", selected: true },
  { id: "S-9820", navn: "Marius Olsen",     initialer: "MO", kanal: "E-post",    preview: "Lurer på om Bronze Glow Drops kan brukes med solkrem oppå…",                tag: "Produkt",      ventet: "4 t 38 m", prioritet: "Høy",     tildelt: "MO" },
  { id: "S-9819", navn: "Anna Bergersen",   initialer: "AB", kanal: "Instagram", preview: "Vil bytte fargen i ordre #4892 — er det mulig før den sendes?",            tag: "Ordre",        ventet: "5 t 02 m", prioritet: "Høy",     tildelt: "SE" },
  { id: "S-9818", navn: "Solveig Eide",     initialer: "SE", kanal: "Chat",      preview: "Refusjon kom ikke på Vipps — sjekkebok viser ingenting…",                  tag: "Refusjon",     ventet: "2 t 18 m", prioritet: "Høy",     tildelt: "AB" },
  { id: "S-9817", navn: "Henrik Vatn",      initialer: "HV", kanal: "E-post",    preview: "Kan jeg stoppe abonnementet mitt før neste leveranse?",                    tag: "Abonnement",   ventet: "1 t 44 m", prioritet: "Middels", tildelt: "MO" },
  { id: "S-9816", navn: "Lars Pedersen",    initialer: "LP", kanal: "Facebook",  preview: "Ordre #4889 mangler en flaske Express Bronze Tan — hva gjør jeg?",         tag: "Ordre",        ventet: "58 m",     prioritet: "Middels", tildelt: "SE" },
  { id: "S-9815", navn: "Kari Nordmann",    initialer: "KN", kanal: "Chat",      preview: "Hvor lang holdbarhet har Self-Tan Mousse Light når den er åpnet?",         tag: "Produkt",      ventet: "32 m",     prioritet: "Lav",     tildelt: "AB" },
  { id: "S-9814", navn: "Marte Lie",        initialer: "ML", kanal: "Telefon",   preview: "Spør om gavekortet mitt fortsatt er gyldig — RT-4821-9938",                tag: "Gavekort",     ventet: "12 m",     prioritet: "Lav",     tildelt: "—" },
];

const tagChip: Record<string, string> = {
  "Frakt":      "bg-amber-50 text-amber-700",
  "Produkt":    "bg-blue-50 text-blue-700",
  "Ordre":      "bg-cyan-50 text-cyan-700",
  "Refusjon":   "bg-rose-50 text-rose-700",
  "Abonnement": "bg-violet-50 text-violet-700",
  "Gavekort":   "bg-emerald-50 text-emerald-700",
};

const prioTone: Record<Priority, "crit" | "warn" | "info" | "neutral"> = {
  "Høy":     "crit",
  "Middels": "warn",
  "Lav":     "info",
};

const trad = [
  { sender: "Ingrid Halvorsen", side: "kunde",  tid: "i dag 09:14", tekst: "Hei! Jeg bestilte Self-Tan Mousse Light fredag og fikk bekreftelse, men det har gått 4 dager og jeg har ikke mottatt noe sporings-link. Ordre-nummer #4890." },
  { sender: "Anna Bergersen",   side: "agent",  tid: "i dag 09:18", tekst: "Hei Ingrid! Beklager forsinkelsen. Jeg ser at pakken skulle vært overlevert PostNord lørdag — det ser ut til at det har vært et avvik. Jeg sjekker med lager nå." },
  { sender: "Ingrid Halvorsen", side: "kunde",  tid: "i dag 13:02", tekst: "Tusen takk! Sa til mannen min at jeg skulle bruke den i helgen så håper det ordner seg." },
];

const team = [
  { navn: "Anna Bergersen",   apne: 6, lost: 24, snitt: "5 min",  csat: 5, ai: "78%" },
  { navn: "Marius Olsen",     apne: 4, lost: 18, snitt: "8 min",  csat: 5, ai: "71%" },
  { navn: "Solveig Eide",     apne: 5, lost: 16, snitt: "9 min",  csat: 4, ai: "62%" },
  { navn: "Henrik Vatn",      apne: 2, lost: 12, snitt: "11 min", csat: 4, ai: "58%" },
  { navn: "Ingrid Halvorsen", apne: 1, lost: 9,  snitt: "14 min", csat: 4, ai: "44%" },
  { navn: "Lars Pedersen",    apne: 0, lost: 8,  snitt: "12 min", csat: 5, ai: "67%" },
];

function Stars({ n }: { n: number }) {
  return (
    <span className="tracking-tight" aria-label={`${n} av 5 stjerner`}>
      {[1,2,3,4,5].map((i) => (
        <span key={i} className={i <= n ? "text-amber-500" : "text-slate-300"}>★</span>
      ))}
    </span>
  );
}

export default function KundeserviceInnboks() {
  const resolveSak = useCallback((id: string): SakRecord | null => {
    const s = saker.find((x) => x.id === id);
    if (!s) return null;
    return { id: s.id, navn: s.navn, initialer: s.initialer, kanal: s.kanal, preview: s.preview, tag: s.tag, ventet: s.ventet, prioritet: s.prioritet, tildelt: s.tildelt };
  }, []);
  const [valgtSak, setValgtSak] = useOverlayParam<SakRecord>("sak", resolveSak);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");
  return (
    <>
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Kundeservice-innboks"]}
      pageTitle="Kundeservice-innboks"
      pageSubtitle="Henvendelser fra alle kanaler — chat, e-post, sosiale, telefon"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter">↗ Eksporter</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-sak">+ Ny manuell sak</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Innboks-oversikt</div>
        <div className="text-sm text-slate-500 mt-0.5">18 åpne saker · 12 nye i dag · snitt-responstid 8 minutter.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="ÅPNE SAKER"       value="18"    sub="6 over 4 t"          delta="+2 vs i går"      deltaTone="down" icon="✉" />
        <KpiCard accent={accent} label="NYE I DAG"        value="12"    sub="7 fra chat"          delta="+3 vs snitt"      deltaTone="up"   icon="◐" />
        <KpiCard accent={accent} label="SNITT-RESPONSTID" value="8 min" sub="mål: under 10 min"   delta="-2 min denne uka" deltaTone="up"   icon="◔" />
        <KpiCard accent={accent} label="LØST 7d"          value="87"    sub="snitt 12,4 / dag"    delta="+9 vs forrige uke" deltaTone="up"   icon="✓" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "KRITISK · SLA",   text: "3 saker har ventet over 4 timer — alle har Høy prioritet", sub: "Eskaler til Anna B. eller Solveig E. — begge har ledig kapasitet de neste 2 t.", onClick: goto("rapport"), testId: "ai-innboks-0" },
          { tone: "mulighet", label: "MULIGHET · AI",   text: "AI-svar-utkast brukt i 67% av saker — øk til 80% for å spare 4 t/uke", sub: "Aktiver auto-utkast for kanaler Chat og E-post for å nå målet.", onClick: goto("rapport"), testId: "ai-innboks-1" },
          { tone: "advarsel", label: "INFO · TEAM",     text: "Anna Bergersen er topp-presterende denne uken med 24 løste saker", sub: "Snitt-CSAT 4,9 av 5 — kandidat til lead-rolle for ny KS-pilot.", onClick: goto("kunder"), testId: "ai-innboks-2" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Innboks-filtre" subtitle="Begrens listen" className="col-span-3">
          <div className="space-y-5 text-sm">
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Søk</div>
              <input
                type="text"
                placeholder="Navn, ordre, e-post…"
                className="w-full text-[12px] bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:bg-white"
                data-testid="input-sok"
              />
            </div>
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Kanal</div>
              <ul className="space-y-1">
                {channelFilters.map((c, i) => (
                  <li key={i}>
                    <button
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] ${c.active ? `${accent.soft} ${accent.text}` : "text-slate-600 hover:bg-slate-50"}`}
                      data-testid={`filter-kanal-${c.label.toLowerCase()}`}
                    >
                      <span>{c.label}</span>
                      <span className="tabular-nums text-slate-400">{c.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Prioritet</div>
              <ul className="space-y-1">
                {prioFilters.map((p, i) => (
                  <li key={i}>
                    <button
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] ${p.active ? `${accent.soft} ${accent.text}` : "text-slate-600 hover:bg-slate-50"}`}
                      data-testid={`filter-prio-${p.label.toLowerCase()}`}
                    >
                      <span>{p.label}</span>
                      <span className="tabular-nums text-slate-400">{p.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Status</div>
              <div className="flex flex-wrap gap-1.5">
                {statusFilters.map((s, i) => (
                  <button
                    key={i}
                    className={`text-[11px] px-2 py-1 rounded-full border ${s.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                    data-testid={`filter-status-${i}`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase mb-2">Tildelt</div>
              <ul className="space-y-1">
                {tildelt.map((t, i) => (
                  <li key={i}>
                    <button
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12px] ${t.active ? `${accent.soft} ${accent.text}` : "text-slate-600 hover:bg-slate-50"}`}
                      data-testid={`filter-tildelt-${i}`}
                    >
                      <span>{t.label}</span>
                      <span className="tabular-nums text-slate-400">{t.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        <Card title="Sak-liste" subtitle="8 av 18 saker — sortert på ventet-tid" className="col-span-5">
          <ul className="divide-y divide-slate-100 -mx-1">
            {saker.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setValgtSak({ id: s.id, navn: s.navn, initialer: s.initialer, kanal: s.kanal, preview: s.preview, tag: s.tag, ventet: s.ventet, prioritet: s.prioritet, tildelt: s.tildelt }, s.id)}
                  className={`w-full text-left px-3 py-3 rounded-md flex items-start gap-3 ${s.selected ? `${accent.soft}` : "hover:bg-slate-50"}`}
                  data-testid={`sak-${s.id}`}
                >
                  <div className={`w-8 h-8 rounded-full ${accent.bg} text-white text-[11px] grid place-items-center font-semibold shrink-0`}>{s.initialer}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-800 text-[13px] truncate">{s.navn}</span>
                      <span className={`w-4 h-4 grid place-items-center rounded text-[10px] ${accent.soft} ${accent.text}`} aria-label={s.kanal}>{channelIcon[s.kanal]}</span>
                      <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${tagChip[s.tag]}`}>{s.tag}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">{s.preview}</div>
                    <div className="flex items-center gap-2 mt-1.5">
                      <StatusPill tone={prioTone[s.prioritet]}>{s.prioritet}</StatusPill>
                      <span className="text-[10px] text-slate-400">Ventet {s.ventet}</span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <span className="text-[9px] font-semibold tracking-wider text-slate-500 bg-slate-100 rounded-full px-2 py-0.5">{s.tildelt}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Sak-detalj" subtitle="S-9821 · Ingrid Halvorsen" className="col-span-4"
          action={<StatusPill tone="crit">Høy</StatusPill>}
        >
          <div className="space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className={`w-10 h-10 rounded-full ${accent.bg} text-white text-sm grid place-items-center font-semibold`}>IH</div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-slate-800 text-sm">Ingrid Halvorsen</div>
                <div className="text-[11px] text-slate-500">VIP · Royal Tan Club Gull · 38 ordre · ingrid.h@example.no</div>
              </div>
              <button className="text-[11px] border border-slate-200 rounded-md px-2 py-1 text-slate-600 hover:bg-slate-50" data-testid="btn-vis-kunde">Kunde →</button>
            </div>

            <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
              {trad.map((m, i) => (
                <div key={i} className={m.side === "agent" ? "flex justify-end" : "flex"}>
                  <div className={`max-w-[88%] rounded-lg px-3 py-2 text-[12px] leading-snug ${m.side === "agent" ? `${accent.bg} text-white` : "bg-slate-50 text-slate-700 border border-slate-100"}`}>
                    <div className={`text-[10px] mb-1 ${m.side === "agent" ? "text-white/70" : "text-slate-400"}`}>{m.sender} · {m.tid}</div>
                    <div>{m.tekst}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="border border-slate-200 rounded-md p-3 bg-blue-50/40">
              <div className="flex items-center gap-2 mb-2">
                <span className={`w-5 h-5 rounded ${accent.bg} text-white grid place-items-center text-[11px]`}>◇</span>
                <span className="text-[11px] font-semibold text-slate-700 tracking-wider uppercase">AI-foreslått svar</span>
                <span className="text-[10px] text-slate-400 ml-auto">Sonnet · 0,8s</span>
              </div>
              <p className="text-[12px] text-slate-700 leading-snug">
                Hei Ingrid! Jeg har nå sjekket med PostNord og pakken er på vei — den ble sortert sent fredag og er ute for levering i morgen mellom 09:00 og 14:00. Du finner sporings-link her: postnord.no/T-19847. Beklager ulempen — som unnskyldning legger jeg ved en kupong på 100kr til neste kjøp. Mvh Anna, Royal Tan
              </p>
              <div className="flex gap-2 mt-3">
                <button className={`flex-1 text-[12px] ${accent.bg} text-white rounded-md py-1.5 font-medium`} data-testid="btn-send-som-er">Send som er</button>
                <button className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 text-slate-700 hover:bg-white" data-testid="btn-rediger">Rediger</button>
                <button className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 text-slate-500 hover:bg-white" data-testid="btn-avvis">Avvis</button>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Team-ytelse" subtitle="Siste 7 dager — alle agenter" className="col-span-12">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Agent</th>
                <th className="text-right">Åpne saker</th>
                <th className="text-right">Løst i dag</th>
                <th className="text-right">Snitt-responstid</th>
                <th className="text-left pl-4">Kunde-tilfredshet</th>
                <th className="text-right">AI-bruk-rate</th>
              </tr>
            </thead>
            <tbody>
              {team.map((a) => (
                <tr key={a.navn} className="border-b border-slate-50 last:border-0" data-testid={`row-team-${a.navn.replace(/\s+/g, "-").toLowerCase()}`}>
                  <td className="py-2.5">
                    <div className="flex items-center gap-2">
                      <div className={`w-7 h-7 rounded-full ${accent.bg} text-white text-[10px] grid place-items-center font-semibold`}>{a.navn.split(" ").map(s => s[0]).join("")}</div>
                      <span className="font-medium text-slate-800">{a.navn}</span>
                    </div>
                  </td>
                  <td className="text-right tabular-nums">{a.apne}</td>
                  <td className="text-right font-semibold tabular-nums">{a.lost}</td>
                  <td className="text-right text-slate-500">{a.snitt}</td>
                  <td className="pl-4"><Stars n={a.csat} /></td>
                  <td className="text-right tabular-nums text-slate-600">{a.ai}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </NerveShell>
    {valgtSak && <SakDetaljDrawerOverlay record={valgtSak} onClose={() => setValgtSak(null)} />}
    </>
  );
}
