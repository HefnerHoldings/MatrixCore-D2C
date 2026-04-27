import { useCallback, useState } from "react";
import { ACCENTS, AiInsightRow, Bars, Card, KpiCard, NavSection, NerveShell, StatusPill } from "./_shell";
import { WebhookSkaperModalOverlay } from "./WebhookSkaperModal";
import { WebhookDetaljDrawerOverlay, WebhookRecord } from "./WebhookDetaljDrawer";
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
      { id: "webhooks", label: "Webhooks", icon: <span>◇</span>, badge: 12, active: true },
      { id: "api", label: "API-nøkler", icon: <span>◈</span> },
    ],
  },
];

type EventChip = { label: string };
type Hook = {
  navn: string;
  url: string;
  events: EventChip[];
  leveringer24: string;
  suksess: string;
  latens: string;
  sist: string;
  status: "ok" | "warn" | "crit";
};

const webhooks: Hook[] = [
  { navn: "Shopify → orders.created",         url: "https://api.royal-tan.no/hooks/shopify/orders",       events: [{ label: "orders.created" }, { label: "orders.updated" }], leveringer24: "412", suksess: "99,8 %", latens: "84 ms",   sist: "for 12 sek", status: "ok"   },
  { navn: "Shopify → fulfillments",           url: "https://api.royal-tan.no/hooks/shopify/fulfill",      events: [{ label: "fulfillment.created" }, { label: "tracking.updated" }], leveringer24: "184", suksess: "100 %", latens: "92 ms", sist: "for 38 sek", status: "ok"   },
  { navn: "Klaviyo → email.opened",           url: "https://api.royal-tan.no/hooks/klaviyo/opened",       events: [{ label: "email.opened" }, { label: "email.clicked" }], leveringer24: "248", suksess: "92,4 %", latens: "168 ms", sist: "for 1 min",  status: "warn" },
  { navn: "Klaviyo → profile.updated",        url: "https://api.royal-tan.no/hooks/klaviyo/profiles",     events: [{ label: "profile.updated" }, { label: "profile.created" }], leveringer24: "92",  suksess: "78,2 %", latens: "284 ms", sist: "for 2 min",  status: "crit" },
  { navn: "Meta → leads",                      url: "https://api.royal-tan.no/hooks/meta/leads",          events: [{ label: "lead.created" }],                       leveringer24: "48",  suksess: "100 %",  latens: "118 ms", sist: "for 4 min",  status: "ok"   },
  { navn: "Klarna → payment.captured",        url: "https://api.royal-tan.no/hooks/klarna/payments",      events: [{ label: "payment.captured" }, { label: "payment.failed" }], leveringer24: "184", suksess: "99,2 %", latens: "62 ms",  sist: "for 14 sek", status: "ok"   },
  { navn: "Resend → email.delivered",         url: "https://api.royal-tan.no/hooks/resend/delivery",      events: [{ label: "email.delivered" }, { label: "email.bounced" }], leveringer24: "62",  suksess: "100 %",  latens: "48 ms",  sist: "for 22 sek", status: "ok"   },
  { navn: "Twilio → sms.delivered",           url: "https://api.royal-tan.no/hooks/twilio/sms",           events: [{ label: "sms.delivered" }],                      leveringer24: "18",  suksess: "94,4 %", latens: "112 ms", sist: "for 18 min", status: "warn" },
];

type Levering = {
  tid: string;
  hook: string;
  type: string;
  status: "ok" | "warn" | "crit";
  latens: string;
  preview: string;
};

const leveringer: Levering[] = [
  { tid: "for 4 sek",  hook: "Shopify → orders.created",   type: "orders.created",     status: "ok",   latens: "84 ms",    preview: "{ \"id\": 4892, \"total\": 1240, \"customer\": \"Anna B.\" }" },
  { tid: "for 12 sek", hook: "Klarna → payment.captured",  type: "payment.captured",   status: "ok",   latens: "62 ms",    preview: "{ \"order_id\": \"#4892\", \"amount\": 1240 }" },
  { tid: "for 38 sek", hook: "Shopify → fulfillments",     type: "fulfillment.created",status: "ok",   latens: "92 ms",    preview: "{ \"order\": \"#4891\", \"tracking\": \"PB1248NO\" }" },
  { tid: "for 1 min",  hook: "Klaviyo → email.opened",     type: "email.opened",       status: "warn", latens: "284 ms",   preview: "{ \"profile\": \"marius@olsen.no\", \"campaign\": \"Sommer\" }" },
  { tid: "for 2 min",  hook: "Klaviyo → profile.updated",  type: "profile.updated",    status: "crit", latens: "5 200 ms", preview: "{ \"error\": \"signature mismatch\", \"retry\": 2 }" },
  { tid: "for 3 min",  hook: "Meta → leads",                type: "lead.created",       status: "ok",   latens: "118 ms",   preview: "{ \"form\": \"Bronze Glow\", \"email\": \"henrik@vatn.no\" }" },
  { tid: "for 4 min",  hook: "Resend → email.delivered",   type: "email.delivered",    status: "ok",   latens: "48 ms",    preview: "{ \"to\": \"solveig@eide.no\", \"template\": \"velkomst\" }" },
  { tid: "for 6 min",  hook: "Klaviyo → profile.updated",  type: "profile.updated",    status: "crit", latens: "5 100 ms", preview: "{ \"error\": \"signature mismatch\", \"retry\": 1 }" },
];

const feilPerHook = [8, 4, 2, 1, 1];
const feilLabels  = ["Klaviyo profil", "Klaviyo opened", "Twilio SMS", "Shopify ordre", "Meta leads"];

export function WebhooksPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const [showSkaper, setShowSkaper] = useState(false);
  const buildHook = (idx: number): WebhookRecord => {
    const h = webhooks[idx];
    return {
      id: String(idx),
      navn: h.navn,
      url: h.url,
      events: h.events.map((e) => e.label),
      leveringer24: h.leveringer24,
      suksess: h.suksess,
      latens: h.latens,
      sist: h.sist,
      status: h.status,
    };
  };
  const resolveHook = useCallback((id: string): WebhookRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= webhooks.length) return null;
    return buildHook(idx);
  }, []);
  const [valgtHook, setValgtHook] = useOverlayParam<WebhookRecord>("webhook", resolveHook);
  return (
    <>
      {embedded && (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">Webhooks</div>
            <div className="text-sm text-slate-500 mt-0.5">12 aktive endepunkter · 1 248 leveringer siste døgn · 8 feilede krever oppfølging.</div>
          </div>
          <div className="flex items-center gap-2">
            <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-test-webhook">◎ Test webhook</button>
            <button onClick={() => setShowSkaper(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-webhook">+ Ny webhook</button>
          </div>
        </div>
      )}
      {!embedded && (
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Webhooks</div>
          <div className="text-sm text-slate-500 mt-0.5">12 aktive endepunkter · 1 248 leveringer siste døgn · 8 feilede krever oppfølging.</div>
        </div>
      )}
      <WebhooksPanelBody webhooks={webhooks} buildHook={buildHook} setValgtHook={setValgtHook} />
      {showSkaper && <WebhookSkaperModalOverlay onClose={() => setShowSkaper(false)} />}
      {valgtHook && <WebhookDetaljDrawerOverlay record={valgtHook} onClose={() => setValgtHook(null)} />}
    </>
  );
}

function WebhooksPanelBody({ webhooks, buildHook, setValgtHook }: {
  webhooks: Hook[];
  buildHook: (idx: number) => WebhookRecord;
  setValgtHook: (rec: WebhookRecord, id: string) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE WEBHOOKS"   value="12"     sub="3 plattformer"           delta="+2 denne uka"     deltaTone="up"   icon="⊕" />
        <KpiCard accent={accent} label="LEVERINGER 24T"    value="1 248"  sub="snitt 1 084 / døgn"      delta="+15% vs i går"    deltaTone="up"   icon="≡" />
        <KpiCard accent={accent} label="FEILEDE"           value="8"      sub="0,64% av total"          delta="+3 vs i går"      deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="GJ.SNITT-LATENS"   value="84 ms"  sub="måltall 250 ms"          delta="−12 ms denne uka" deltaTone="up"   icon="↻" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "ADVARSEL · KLAVIYO", text: "profile.updated har 8 feilede leveringer siste 24 t — backoff aktivt", sub: "Endepunkt-signatur feiler. Sjekk at API-nøkkelen ikke er rotert hos Klaviyo uten oppdatering her." },
          { tone: "mulighet", label: "OPTIMALISERING",      text: "Shopify orders.created leverer på 84 ms — godt under måltallet på 250 ms", sub: "Ingen tiltak nødvendig. Vurder å bruke samme rate-limit-konfigurasjon for fulfillment-endepunktet." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
      <Card
        title="Webhooks"
        subtitle="Alle aktive endepunkter — sortert etter leveranse-volum"
        className="col-span-12"
        action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-export-webhooks">↧ EKSPORTER LISTE</button>}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Navn</th>
                <th className="text-left py-2 font-medium">Endepunkt</th>
                <th className="text-left py-2 font-medium">Hendelser</th>
                <th className="text-right py-2 font-medium">Leveringer 24t</th>
                <th className="text-right py-2 font-medium">Suksessrate</th>
                <th className="text-right py-2 font-medium">Gj.snitt-latens</th>
                <th className="text-left pl-4 py-2 font-medium">Sist levert</th>
                <th className="text-left py-2 font-medium">Status</th>
                <th className="text-right py-2 font-medium">Handling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {webhooks.map((h, i) => (
                <tr
                  key={h.navn}
                  className="cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtHook(buildHook(i), String(i))}
                  data-testid={`row-webhook-${i}`}
                >
                  <td className="py-2.5 font-medium text-slate-800">{h.navn}</td>
                  <td className="py-2.5 font-mono text-[11px] text-slate-500 max-w-[220px] truncate">{h.url}</td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {h.events.map((ev) => (
                        <span key={ev.label} className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${accent.soft} ${accent.text}`} data-testid={`chip-event-${i}-${ev.label}`}>{ev.label}</span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 text-right tabular-nums font-semibold text-slate-800">{h.leveringer24}</td>
                  <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-600">{h.suksess}</td>
                  <td className="py-2.5 text-right font-mono text-[12px] text-slate-600 tabular-nums">{h.latens}</td>
                  <td className="pl-4 py-2.5 text-[11px] text-slate-500 font-mono whitespace-nowrap">{h.sist}</td>
                  <td className="py-2.5">
                    <StatusPill tone={h.status}>
                      {h.status === "ok" ? "● live" : h.status === "warn" ? "▲ tregt" : "! feilet"}
                    </StatusPill>
                  </td>
                  <td className="py-2.5 text-right">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-view-log-${i}`}>Vis logg →</button>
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
          title="Siste leveringer"
          subtitle="8 nyeste · sanntid"
          action={
            <span className={`text-[11px] ${accent.text} font-mono tracking-wider flex items-center gap-1.5`}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: accent.hex, boxShadow: `0 0 6px ${accent.hex}` }} />
              STREAMER
            </span>
          }
        >
          <ul className="divide-y divide-slate-100">
            {leveringer.map((l, i) => (
              <li key={i} className="py-2.5 grid grid-cols-12 gap-3 items-center" data-testid={`row-delivery-${i}`}>
                <div className="col-span-2 text-[11px] font-mono text-slate-500 tabular-nums">{l.tid}</div>
                <div className="col-span-4 min-w-0">
                  <div className="text-[12px] font-medium text-slate-800 truncate">{l.hook}</div>
                  <div className="text-[10px] font-mono text-slate-500 truncate">{l.type}</div>
                </div>
                <div className="col-span-2">
                  <StatusPill tone={l.status}>
                    {l.status === "ok" ? "● levert" : l.status === "warn" ? "▲ tregt" : "! feilet"}
                  </StatusPill>
                </div>
                <div className={`col-span-1 text-right font-mono text-[11px] tabular-nums ${l.status === "crit" ? "text-rose-600 font-semibold" : "text-slate-600"}`}>{l.latens}</div>
                <div className="col-span-3 text-right">
                  <button className={`text-[10px] ${accent.text} font-mono tracking-wider hover:underline`} data-testid={`btn-view-payload-${i}`}>Vis nyttelast →</button>
                  <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5" title={l.preview}>{l.preview}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card
          className="col-span-5"
          title="Feilede leveringer per webhook"
          subtitle="Siste 24 timer · 16 totalt"
        >
          <Bars data={feilPerHook} color={accent.hex} labels={feilLabels} height={160} highlight={0} />
          <ul className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100 space-y-1.5">
            {feilPerHook.map((v, i) => (
              <li key={feilLabels[i]} className="flex items-center justify-between" data-testid={`row-fail-${i}`}>
                <span className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full" style={{ background: i === 0 ? "#F59E0B" : accent.hex }} />
                  {feilLabels[i]}
                </span>
                <span className="tabular-nums font-semibold text-slate-700">{v}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

export default function Webhooks() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Webhooks"]}
      pageTitle="Webhooks"
      pageSubtitle="Sanntids-hendelser fra koblede plattformer — leveringer, latens og feil"
      nav={nav}
      accent={accent}
    >
      <WebhooksPanel />
    </NerveShell>
  );
}
