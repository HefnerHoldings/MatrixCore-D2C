import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "../shared/_shell";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="grid grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-32 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Kort = { id: string; ikon: string; tittel: string; sub: string };
const kort: Kort[] = [
  { id: "konv",   ikon: "◈", tittel: "Konvertering",       sub: "Direkte salg — ROAS-mål — Vipps-checkout" },
  { id: "native", ikon: "◇", tittel: "Native Advertorial", sub: "Sponset historie i nettavis-stil" },
  { id: "edit",   ikon: "▤", tittel: "Editorial Review",   sub: "Anmeldelse fra anerkjent journalist" },
  { id: "brand",  ikon: "★", tittel: "Brand Awareness",    sub: "Synlighet — rekkevidde — merkevare-løft" },
];

const info = [
  { ikon: "◉", tittel: "Tydelig konverterings-mål",   tekst: "ROAS-mål 3.5x — CPA-tak kr 480 — spores via Vipps + GA4." },
  { ikon: "⚙", tittel: "Auto-optimalisering",         tekst: "Algoritmen flytter budsjett mellom annonser hver 4 t." },
  { ikon: "◐", tittel: "Målgruppe-pakke følger",      tekst: "VIP-kunder + Lookalike 1 % blir foreslått i steg 3." },
];

type Forslag = {
  id: string;
  segmentKey: string;
  rolle: "inkluder" | "ekskluder";
  navn: string;
  storrelse: string;
  beskrivelse: string;
  synk: string;
};

const malgruppeForslag: Forslag[] = [
  {
    id: "engasjerte-produktlesere",
    segmentKey: "scroll_engaged_product_readers_50",
    rolle: "inkluder",
    navn: "Engasjerte produktlesere",
    storrelse: "≈ 4 820 brukere",
    beskrivelse: "Har scrollet ≥ 50 % på en produktside siste 30 dager — varmt retargeting-publikum.",
    synk: "Synkes til Meta Custom Audience + Google Customer Match",
  },
  {
    id: "dyptlesende-interesserte",
    segmentKey: "scroll_deep_readers_90",
    rolle: "inkluder",
    navn: "Dyptlesende interesserte",
    storrelse: "≈ 1 240 brukere",
    beskrivelse: "Har scrollet ≥ 90 % — leste hele produktsiden uten å konvertere.",
    synk: "Synkes til Meta Custom Audience + Google Customer Match",
  },
  {
    id: "glansere",
    segmentKey: "scroll_skimmers_under_25",
    rolle: "ekskluder",
    navn: "Glansere",
    storrelse: "≈ 12 600 brukere",
    beskrivelse: "Forlot produktsiden før scroll-dybde 25 % — lav intensjon, ekskluderes for å spare budsjett.",
    synk: "Sendes som ekskluderingsliste til Meta + Google",
  },
];

const SCROLL_DOC_PATH = "/docs/architecture/scroll-engagement-signal.md";

const PLATTFORM_VALG = [
  { value: "meta",     label: "Meta (Facebook/Instagram)" },
  { value: "google",   label: "Google Ads" },
  { value: "tiktok",   label: "TikTok" },
  { value: "custom",   label: "Annet / egen kanal" },
] as const;

const OBJEKTIV_VALG = [
  { value: "conversions", label: "Konvertering" },
  { value: "traffic",     label: "Trafikk" },
  { value: "awareness",   label: "Bevisstgjøring" },
] as const;

export function KampanjeWizardOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Task #2112 — Wizard er nå en ekte 4-stegs state-maskin. Siste steg POSTer
  // til /api/admin/ads/campaigns og lukker modalen ved suksess.
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [valgtType, setValgtType] = useState<string>("konv");
  const [navn, setNavn] = useState<string>("Ditt Produkt — ny kampanje");
  const [plattform, setPlattform] = useState<typeof PLATTFORM_VALG[number]["value"]>("meta");
  const [budget, setBudget] = useState<string>("5000");
  const [objektiv, setObjektiv] = useState<typeof OBJEKTIV_VALG[number]["value"]>("conversions");
  const [startDato, setStartDato] = useState<string>("");
  const [sluttDato, setSluttDato] = useState<string>("");
  const [valgteSegmenter, setValgteSegmenter] = useState<Record<string, boolean>>(
    () => Object.fromEntries(malgruppeForslag.map((f) => [f.segmentKey, true])),
  );

  const valgtePayload = useMemo(() => {
    const inkluder: string[] = [];
    const ekskluder: string[] = [];
    for (const f of malgruppeForslag) {
      if (!valgteSegmenter[f.segmentKey]) continue;
      if (f.rolle === "inkluder") inkluder.push(f.segmentKey);
      else ekskluder.push(f.segmentKey);
    }
    return { inkluder, ekskluder };
  }, [valgteSegmenter]);

  const togglerSegment = (segmentKey: string) =>
    setValgteSegmenter((prev) => ({ ...prev, [segmentKey]: !prev[segmentKey] }));

  const opprettMutation = useMutation({
    mutationFn: async () => {
      const budgetNum = Number.parseInt(budget, 10);
      const payload: Record<string, unknown> = {
        name: navn.trim() || "Ny kampanje",
        platform: plattform,
        objective: objektiv,
        status: "draft",
        budget: Number.isFinite(budgetNum) && budgetNum > 0 ? budgetNum : null,
        startDate: startDato ? new Date(startDato).toISOString() : null,
        endDate: sluttDato ? new Date(sluttDato).toISOString() : null,
        targetAudience: {
          type: valgtType,
          inkluder: valgtePayload.inkluder,
          ekskluder: valgtePayload.ekskluder,
        },
        source: "wizard",
      };
      return apiRequest("/api/admin/ads/campaigns", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/marketing/stats"] });
      toast({ title: "Kampanje opprettet", description: `${navn.trim() || "Ny kampanje"} ble lagret som utkast.` });
      onClose();
    },
    onError: (e: Error) =>
      toast({ title: "Kunne ikke opprette kampanje", description: e.message, variant: "destructive" }),
  });

  const erSisteSteg = step === 4;
  const naviger = () => {
    if (erSisteSteg) {
      opprettMutation.mutate();
    } else {
      setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s));
    }
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-kampanje-wizard">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-kampanje-wizard" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-3xl border border-slate-200 pointer-events-auto" data-testid="modal-kampanje-wizard">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-step-title">{`Ny kampanje — Steg ${step} av 4`}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Ditt Produkt — Kanal velges i steg 2</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="px-6 py-5 space-y-5 max-h-[70vh] overflow-y-auto">
            {step === 1 && (
              <>
                <div>
                  <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-3">{"Velg kampanje-type"}</div>
                  <div className="grid grid-cols-2 gap-3">
                    {kort.map((k) => {
                      const erValgt = valgtType === k.id;
                      return (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => setValgtType(k.id)}
                          className={`relative text-left p-4 rounded-lg border transition ${erValgt ? "border-slate-900 bg-slate-50 ring-2 ring-slate-900/5" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"}`}
                          data-testid={`card-type-${k.id}`}
                        >
                          {erValgt && (
                            <span className="absolute top-2 right-2 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5" data-testid="pill-valgt">
                              ✓ Valgt
                            </span>
                          )}
                          <div className="text-2xl text-slate-800">{k.ikon}</div>
                          <div className="text-sm font-semibold text-slate-900 mt-2">{k.tittel}</div>
                          <div className="text-[12px] text-slate-500 mt-1 leading-snug">{k.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {info.map((i, idx) => (
                    <div key={idx} className="rounded-md border border-slate-200 p-3" data-testid={`info-${idx}`}>
                      <div className="text-base text-slate-700">{i.ikon}</div>
                      <div className="text-[12px] font-semibold text-slate-800 mt-1">{i.tittel}</div>
                      <div className="text-[11px] text-slate-500 mt-1 leading-snug">{i.tekst}</div>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white" data-testid="seksjon-malgruppe-forslag">
                  <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-100">
                    <div>
                      <div className="text-[11px] tracking-wider text-slate-500 uppercase">Foreslåtte målgrupper</div>
                      <div className="text-sm font-semibold text-slate-900 mt-0.5">Scroll-engasjement på produktside</div>
                      <div className="text-[12px] text-slate-500 mt-0.5">
                        Forslagene under er forhåndsvalgt og synkes automatisk til Meta &amp; Google når kampanjen publiseres.
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full px-2 py-0.5 whitespace-nowrap" data-testid="badge-nytt-signal">
                      Nytt signal
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {malgruppeForslag.map((f) => {
                      const erInkl = f.rolle === "inkluder";
                      const erValgt = !!valgteSegmenter[f.segmentKey];
                      return (
                        <label
                          key={f.id}
                          className="flex items-start gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer"
                          data-testid={`forslag-${f.id}`}
                          data-segment-key={f.segmentKey}
                          data-rolle={f.rolle}
                          data-valgt={erValgt ? "true" : "false"}
                        >
                          <input
                            type="checkbox"
                            checked={erValgt}
                            onChange={() => togglerSegment(f.segmentKey)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                            data-testid={`checkbox-${f.id}`}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-slate-900">{f.navn}</span>
                              <span
                                className={`text-[10px] font-semibold rounded-full px-2 py-0.5 border ${
                                  erInkl
                                    ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                                    : "text-rose-700 bg-rose-50 border-rose-200"
                                }`}
                                data-testid={`pill-rolle-${f.id}`}
                              >
                                {erInkl ? "Inkluder" : "Ekskluder"}
                              </span>
                              <span className="text-[11px] text-slate-500">{f.storrelse}</span>
                            </div>
                            <div className="text-[12px] text-slate-600 mt-1 leading-snug">{f.beskrivelse}</div>
                            <div className="text-[11px] text-slate-400 mt-1">{f.synk}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 rounded-b-lg" data-testid="hjelpetekst-scroll">
                    <div className="flex items-start gap-2">
                      <span className="text-base text-slate-500 leading-none mt-0.5">ⓘ</span>
                      <div className="text-[12px] text-slate-600 leading-snug">
                        <span className="font-semibold text-slate-800">Hva er scroll-engasjement?</span>{" "}
                        Vi måler hvor langt en bruker scroller på produktsiden. Brukere som leser ≥ 50 % regnes som
                        varme retargeting-kandidater, mens de som forlater før 25 % filtreres ut for å unngå bortkastet
                        annonse-budsjett.{" "}
                        <a
                          href={SCROLL_DOC_PATH}
                          className="text-slate-900 underline underline-offset-2 hover:text-slate-700"
                          data-testid="lenke-scroll-doks"
                        >
                          Les hele dokumentasjonen →
                        </a>
                      </div>
                    </div>
                  </div>

                  <div
                    className="px-4 py-2 border-t border-slate-100 bg-white rounded-b-lg flex items-center justify-between gap-3"
                    data-testid="oppsummering-malgruppe"
                    data-inkluder={valgtePayload.inkluder.join(",")}
                    data-ekskluder={valgtePayload.ekskluder.join(",")}
                  >
                    <div className="text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">{valgtePayload.inkluder.length}</span> inkluder ·{" "}
                      <span className="font-semibold text-slate-700">{valgtePayload.ekskluder.length}</span> ekskluder
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Lagres i kampanjens målgruppe-payload (steg 3) → Meta &amp; Google sync.
                    </div>
                  </div>
                </div>
              </>
            )}

            {step === 2 && (
              <div className="space-y-4" data-testid="seksjon-kanal">
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1">{"Kampanje-navn"}</label>
                  <input
                    type="text"
                    value={navn}
                    onChange={(e) => setNavn(e.target.value)}
                    className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    data-testid="input-navn"
                  />
                </div>
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1">{"Kanal"}</label>
                  <select
                    value={plattform}
                    onChange={(e) => setPlattform(e.target.value as typeof plattform)}
                    className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    data-testid="select-plattform"
                  >
                    {PLATTFORM_VALG.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1">{"Daglig budsjett (kr)"}</label>
                  <input
                    type="number"
                    min={0}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    data-testid="input-budget"
                  />
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4" data-testid="seksjon-perioder">
                <div>
                  <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1">{"Mål"}</label>
                  <select
                    value={objektiv}
                    onChange={(e) => setObjektiv(e.target.value as typeof objektiv)}
                    className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    data-testid="select-objektiv"
                  >
                    {OBJEKTIV_VALG.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1">{"Startdato"}</label>
                    <input
                      type="date"
                      value={startDato}
                      onChange={(e) => setStartDato(e.target.value)}
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                      data-testid="input-startdato"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1">{"Sluttdato (valgfri)"}</label>
                    <input
                      type="date"
                      value={sluttDato}
                      onChange={(e) => setSluttDato(e.target.value)}
                      className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                      data-testid="input-sluttdato"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-3" data-testid="seksjon-oppsummering">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase">{"Oppsummering"}</div>
                <div className="rounded-md border border-slate-200 divide-y divide-slate-100 text-sm">
                  <div className="flex justify-between px-3 py-2"><span className="text-slate-500">Navn</span><span className="text-slate-900 font-medium" data-testid="sum-navn">{navn || "—"}</span></div>
                  <div className="flex justify-between px-3 py-2"><span className="text-slate-500">Type</span><span className="text-slate-900" data-testid="sum-type">{kort.find((k) => k.id === valgtType)?.tittel ?? valgtType}</span></div>
                  <div className="flex justify-between px-3 py-2"><span className="text-slate-500">Kanal</span><span className="text-slate-900" data-testid="sum-plattform">{PLATTFORM_VALG.find((p) => p.value === plattform)?.label ?? plattform}</span></div>
                  <div className="flex justify-between px-3 py-2"><span className="text-slate-500">{"Mål"}</span><span className="text-slate-900" data-testid="sum-objektiv">{OBJEKTIV_VALG.find((o) => o.value === objektiv)?.label ?? objektiv}</span></div>
                  <div className="flex justify-between px-3 py-2"><span className="text-slate-500">{"Daglig budsjett"}</span><span className="text-slate-900 tabular-nums" data-testid="sum-budget">{budget ? `kr ${budget}` : "—"}</span></div>
                  <div className="flex justify-between px-3 py-2"><span className="text-slate-500">{"Periode"}</span><span className="text-slate-900" data-testid="sum-periode">{startDato || "—"}{sluttDato ? ` → ${sluttDato}` : ""}</span></div>
                  <div className="flex justify-between px-3 py-2"><span className="text-slate-500">{"Målgrupper"}</span><span className="text-slate-900 text-xs text-right" data-testid="sum-segmenter">{valgtePayload.inkluder.length} inkluder · {valgtePayload.ekskluder.length} ekskluder</span></div>
                </div>
                <div className="text-[11px] text-slate-500">
                  Kampanjen lagres som <span className="font-semibold text-slate-700">utkast</span> og kan publiseres fra kampanje-listen.
                </div>
                {opprettMutation.isError && (
                  <div className="text-[12px] text-rose-600" data-testid="text-wizard-error">
                    {(opprettMutation.error as Error).message}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="flex items-center gap-2 text-slate-400" data-testid="progress-steps">
              {[1, 2, 3, 4].map((n) => (
                <span key={n} className={`text-sm ${n === step ? "text-slate-900" : ""}`}>{n === step ? "●" : "◯"}</span>
              ))}
              <span className="text-[11px] text-slate-500 ml-2">{`Steg ${step} av 4`}</span>
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">{"Avbryt"}</button>
              {step > 1 && (
                <button
                  onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                  className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
                  data-testid="btn-tilbake"
                >
                  ← Tilbake
                </button>
              )}
              <button
                onClick={naviger}
                disabled={opprettMutation.isPending}
                className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800 disabled:opacity-60"
                data-testid={erSisteSteg ? "btn-fullfor" : "btn-neste"}
              >
                {erSisteSteg ? (opprettMutation.isPending ? "Lagrer …" : "Fullfør") : "Neste →"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function KampanjeWizard() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <KampanjeWizardOverlay onClose={() => {}} />
    </div>
  );
}
