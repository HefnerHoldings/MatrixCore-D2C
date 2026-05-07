import { useEscClose } from "./_shell";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-56 bg-slate-200 rounded" />
          <div className="h-32 bg-white rounded border border-slate-200" />
          <div className="h-48 bg-white rounded border border-slate-200" />
        </div>
      </div>
    </div>
  );
}

const hendelser = [
  { id: "order.created",       valgt: true,  sub: "Ny ordre lagt inn"           },
  { id: "order.refunded",      valgt: true,  sub: "Refusjon godkjent"           },
  { id: "customer.created",    valgt: false, sub: "Ny kunde registrert"         },
  { id: "customer.updated",    valgt: false, sub: "Kunde-data endret"           },
  { id: "product.stock_low",   valgt: false, sub: "Lagerbeholdning under terskel" },
];

const retryAlternativer = [
  t("webhookSkaperModal:3ForsoekEksponentieltAnbefalt"),
  t("webhookSkaperModal:5ForsoekEksponentielt"),
  t("webhookSkaperModal:10ForsoekLineaert"),
  "Ingen retry",
];

export function WebhookSkaperModalOverlay({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-webhook-skaper">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-webhook-skaper" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-2xl border border-slate-200 pointer-events-auto" data-testid="modal-webhook-skaper">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">Ny webhook</div>
              <div className="text-[12px] text-slate-500 mt-0.5">Send hendelser fra Royal Tan til en ekstern tjeneste</div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-modal">Lukk</button>
          </div>

          <div className="px-6 py-5 space-y-4">
            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1.5">Navn</label>
              <input
                type="text"
                defaultValue="Ordre-CRM-bro"
                className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                data-testid="input-navn"
              />
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1.5">Endpoint-URL</label>
              <input
                type="text"
                defaultValue="https://crm.eksempel.no/webhook"
                className="w-full text-sm font-mono border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                data-testid="input-url"
              />
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1.5">Hendelser</label>
              <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                {hendelser.map((h) => (
                  <label key={h.id} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 cursor-pointer" data-testid={`checkbox-hendelse-${h.id}`}>
                    <input type="checkbox" defaultChecked={h.valgt} className="w-4 h-4 rounded border-slate-300" />
                    <div className="flex-1">
                      <div className="text-sm font-mono text-slate-800">{h.id}</div>
                      <div className="text-[11px] text-slate-500">{h.sub}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1.5">HMAC-secret</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  defaultValue="whsec_8f3a92c1d4b6e0f72a4b9e1c8d3f5a92"
                  className="flex-1 text-sm font-mono border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  data-testid="input-hmac"
                />
                <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-generer-hmac">Generer ↻</button>
              </div>
            </div>

            <div>
              <label className="text-[11px] tracking-wider text-slate-500 uppercase block mb-1.5">Retry-policy</label>
              <select className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400" data-testid="select-retry">
                {retryAlternativer.map((r) => <option key={r}>{r}</option>)}
              </select>
            </div>

            <div className="flex items-center justify-between p-3 rounded-md border border-slate-200 bg-slate-50/60">
              <button className="text-sm border border-slate-200 bg-white rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-test-sending">Test sending →</button>
              <div className="flex items-center gap-2 text-[12px]" data-testid="status-test">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="text-slate-700">Sist test: 200 OK — 142 ms — 14:28</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60 rounded-b-lg">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-avbryt">{t("webhookSkaperModal:avbryt")}<//button>
            <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-lagre-webhook">{t("webhookSkaperModal:lagreWebhook")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WebhookSkaperModal() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <WebhookSkaperModalOverlay onClose={() => {}} />
    </div>
  );
}
