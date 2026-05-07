import { useEscClose } from "./_shell";
import { useOrgSettings, useSegmentPreview } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="h-32 bg-white rounded border border-slate-200" />
          <div className="h-48 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

const produkter = [
  { navn: "Self-Tan Mousse Light", sub: "200 ml — Light shade", pris: "kr 349", grad: "from-amber-200 to-orange-400" },
  { navn: "Bronze Glow Drops",     sub: "30 ml — Custom mix",   pris: "kr 349", grad: "from-yellow-200 to-amber-500" },
];

export type EpostForhaandsvisningModalProps = {
  onClose: () => void;
  segmentId?: string | null;
};

function formatNumber(n: number): string {
  return n.toLocaleString("nb-NO");
}

export function EpostForhaandsvisningModalOverlay({ onClose, segmentId }: EpostForhaandsvisningModalProps) {
  useEscClose(onClose);
  const { data: org } = useOrgSettings();
  const { data: segmentPreview } = useSegmentPreview(segmentId ?? null);

  const companyName = org?.companyName?.trim() || "Din butikk";
  const senderDomain = (org?.contactEmail?.split("@")[1] || "din-butikk.no").trim();
  const senderEmail = `hei@${senderDomain}`;
  const senderSignerEmail = org?.contactEmail?.trim() || senderEmail;
  const orgAddress = org?.contactAddress?.trim() || "";
  const orgZip = org?.contactZipCode?.trim() || "";
  const orgCity = org?.contactCity?.trim() || "";
  const adressLinje = [orgAddress, [orgZip, orgCity].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const orgNumber = org?.orgNumber?.trim() || "—";

  const sample = segmentPreview?.sampleRecipient;
  const sampleFirst = sample?.firstName?.trim() || "";
  const sampleEmail = sample?.email?.trim() || "";
  const segmentNavn = segmentPreview?.segmentName || "valgt segment";
  const totalt = segmentPreview?.totalMatched ?? null;
  const tellerLabel = totalt !== null ? `${formatNumber(totalt)} mottakere` : "Mottakere ikke beregnet";

  const greeting = sampleFirst ? `Hei ${sampleFirst},` : "Hei,";
  const hilsen = "Med vennlig hilsen,";
  const senderNavn = `Daglig leder, ${companyName}`;
  const testEpost = sampleEmail || senderEmail;

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-epost-forhandsvisning">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-epost-forhandsvisning" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl border border-slate-200 pointer-events-auto" data-testid="modal-epost-forhandsvisning">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">{t("epostForhaandsvisningModal:forhaandsvisningVelkomstmailFlowSteg2")}</div>
              <div className="text-[12px] text-slate-500 mt-0.5" data-testid="text-segment-info">
                {companyName} — <span data-testid="text-mottaker-antall">{tellerLabel}</span> matcher segmentet «{segmentNavn}»
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex border border-slate-200 rounded-md overflow-hidden">
                <button className="text-[12px] px-3 py-1.5 bg-slate-900 text-white font-semibold" data-testid="btn-device-desktop">◧ Desktop</button>
                <button className="text-[12px] px-3 py-1.5 text-slate-600 hover:bg-slate-50" data-testid="btn-device-mobil">◐ Mobil</button>
              </div>
              <span className="text-[12px] text-slate-500 tabular-nums" data-testid="text-zoom">100 %</span>
              <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
            </div>
          </div>

          <div className="px-6 py-5 bg-slate-100">
            <div className="rounded-lg bg-white border border-slate-200 shadow-sm overflow-hidden max-w-2xl mx-auto" data-testid="card-epost">
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60 text-[12px] space-y-1">
                <div className="flex gap-2">
                  <span className="text-slate-500 w-16">Emne:</span>
                  <span className="font-semibold text-slate-900" data-testid="text-emne">
                    Velkommen til {companyName}{sampleFirst ? `, ${sampleFirst}` : ""} ★
                  </span>
                </div>
                <div className="flex gap-2"><span className="text-slate-500 w-16">Fra:</span><span className="text-slate-700" data-testid="text-fra-epost">{companyName} &lt;{senderEmail}&gt;</span></div>
                <div className="flex gap-2"><span className="text-slate-500 w-16">Til:</span><span className="text-slate-700" data-testid="text-til-epost">{sampleEmail || "(velg segment for ekte mottaker)"}</span></div>
              </div>

              <div className="bg-zinc-900 px-6 py-5 text-center">
                <div className="text-[10px] tracking-[0.3em] text-amber-300 font-semibold">{companyName.toUpperCase()}</div>
                <div className="text-[18px] font-serif text-white mt-1 italic">Den naturlige bronsen, hjemme.</div>
                <div className="mx-auto mt-2 h-px w-12 bg-amber-400" />
              </div>

              <div className="px-6 py-6">
                <div className="text-[15px] font-semibold text-slate-900" data-testid="text-greeting">{greeting}</div>
                <p className="text-[13px] text-slate-700 leading-relaxed mt-3">
                  {t("epostForhaandsvisningModal:tusenTakkForAtDu")}
                  {t("epostForhaandsvisningModal:jevnVarmBronseUtenSol")}
                </p>
                <p className="text-[13px] text-slate-700 leading-relaxed mt-3">
                  {t("epostForhaandsvisningModal:somVelkomstFaarDu")} <span className="font-semibold text-slate-900">15 % {t("epostForhaandsvisningModal:rabatt")}</span> {t("epostForhaandsvisningModal:paaDin")}
                  {t("epostForhaandsvisningModal:foersteFlaske")} <span className="font-mono bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded">VELKOMMEN15</span> {t("epostForhaandsvisningModal:iKassen")}
                </p>

                <div className="grid grid-cols-2 gap-3 mt-5">
                  {produkter.map((p, i) => (
                    <div key={i} className="rounded-md border border-slate-200 overflow-hidden" data-testid={`card-produkt-${i}`}>
                      <div className={`aspect-[4/3] bg-gradient-to-br ${p.grad}`} />
                      <div className="p-3">
                        <div className="text-[13px] font-semibold text-slate-900">{p.navn}</div>
                        <div className="text-[11px] text-slate-500">{p.sub}</div>
                        <div className="text-[13px] font-semibold text-slate-900 mt-1.5 tabular-nums">{p.pris}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-6 text-center">
                  <button className="inline-block bg-zinc-900 text-amber-100 text-[13px] font-semibold tracking-wide px-6 py-2.5 rounded" data-testid="btn-cta-bestill">
                    {t("epostForhaandsvisningModal:bestillFoersteFlaske")}
                  </button>
                </div>

                <div className="text-[11px] text-slate-500 mt-6" data-testid="text-signatur">
                  {hilsen}<br />
                  {senderNavn}
                </div>
              </div>

              <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/60 text-[10px] text-slate-500 leading-relaxed text-center">
                <div data-testid="text-org-footer">{companyName}{adressLinje ? ` — ${adressLinje}` : ""} — org.nr {orgNumber}</div>
                <div className="mt-1.5">
                  {t("epostForhaandsvisningModal:duFaarDenneEposten")} <a className="underline" data-testid="link-avmelding">{t("epostForhaandsvisningModal:meldAv")}</a>.
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <label className="text-[12px] text-slate-600 whitespace-nowrap">Send test til:</label>
              <input
                type="text"
                defaultValue={senderSignerEmail || testEpost}
                className="flex-1 text-sm border border-slate-200 rounded-md px-3 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-400"
                data-testid="input-test-mottaker"
              />
            </div>
            <div className="flex gap-2">
              <button className="text-sm border border-slate-200 bg-white rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-send-test">Send test ✉</button>
              <button onClick={onClose} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lukk-footer">Lukk</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function EpostForhaandsvisningModal() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <EpostForhaandsvisningModalOverlay onClose={() => {}} />
    </div>
  );
}
