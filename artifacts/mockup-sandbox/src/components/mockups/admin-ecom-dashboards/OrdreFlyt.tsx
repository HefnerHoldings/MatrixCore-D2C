import {
  Package, Truck, CheckCircle2, AlertTriangle, Clock, Search, Bell,
  ChevronDown, MoreHorizontal, Filter, MapPin, Phone, Mail, Printer,
  X, ArrowRight, RefreshCw,
} from "lucide-react";

const GOLD = "#D4AF37";

const STAGES = [
  { id: "new",      label: "Nye",        count: 12, color: "bg-stone-700",   icon: Package,       desc: "Venter behandling" },
  { id: "process",  label: "Behandles",  count: 8,  color: "bg-violet-600",  icon: RefreshCw,     desc: "Plukkes / pakkes" },
  { id: "shipped",  label: "Sendt",      count: 23, color: "bg-amber-600",   icon: Truck,         desc: "Hos Bring/PostNord" },
  { id: "delivered",label: "Levert",     count: 41, color: "bg-green-600",   icon: CheckCircle2,  desc: "Bekreftet mottatt" },
  { id: "issue",    label: "Avvik",      count: 3,  color: "bg-red-600",     icon: AlertTriangle, desc: "Krever inngripen" },
];

type Order = {
  id: string;
  customer: string;
  email: string;
  product: string;
  qty: number;
  amount: string;
  city: string;
  carrier: "Bring" | "PostNord" | "Avhentes";
  date: string;
  stage: typeof STAGES[number]["id"];
  selected?: boolean;
  flag?: "delayed" | "highvalue" | "first";
};

const ORDERS: Order[] = [
  { id: "#10247", customer: "Anne Berg",      email: "anne@klinikkpro.no",     product: "Adriana 32 Premium",   qty: 1, amount: "84 900 kr",  city: "Oslo",        carrier: "Bring",    date: "I dag · 13:42",    stage: "process",  selected: true, flag: "highvalue" },
  { id: "#10246", customer: "Ola Nordmann",   email: "ola@nordmann.no",        product: "Sahara Pro 48",        qty: 1, amount: "112 400 kr", city: "Bergen",      carrier: "PostNord", date: "I dag · 11:20",    stage: "delivered" },
  { id: "#10245", customer: "Kari Hansen",    email: "kari@solstudio.no",      product: "Cleopatra Vertical",   qty: 1, amount: "67 500 kr",  city: "Trondheim",   carrier: "Bring",    date: "I dag · 09:15",    stage: "shipped" },
  { id: "#10244", customer: "Bjørn Lien",     email: "bjorn.lien@gmail.com",   product: "Riviera Standard",     qty: 2, amount: "96 400 kr",  city: "Stavanger",   carrier: "Bring",    date: "I går · 16:48",    stage: "new" },
  { id: "#10243", customer: "Maria Andersen", email: "maria@beautysolar.no",   product: "Adriana 32 Premium",   qty: 1, amount: "84 900 kr",  city: "Tromsø",      carrier: "PostNord", date: "I går · 14:22",    stage: "shipped",  flag: "delayed" },
  { id: "#10242", customer: "Erik Solberg",   email: "erik.solberg@me.com",    product: "Solarium Studio Pack", qty: 1, amount: "215 000 kr", city: "Kristiansand",carrier: "Avhentes", date: "I går · 11:05",    stage: "process",  flag: "highvalue" },
  { id: "#10241", customer: "Ingrid Eide",    email: "ingrid@solspa.no",       product: "Sahara Pro 48",        qty: 1, amount: "112 400 kr", city: "Bodø",        carrier: "Bring",    date: "I går · 09:38",    stage: "delivered" },
  { id: "#10240", customer: "Lars Olsen",     email: "lars@solweb.no",         product: "Adriana 32 Premium",   qty: 3, amount: "254 700 kr", city: "Oslo",        carrier: "Bring",    date: "21.04 · 17:22",    stage: "process",  flag: "highvalue" },
  { id: "#10239", customer: "Camilla Berg",   email: "c.berg@hotmail.com",     product: "Riviera Standard",     qty: 1, amount: "48 200 kr",  city: "Drammen",     carrier: "Bring",    date: "21.04 · 14:18",    stage: "delivered" },
  { id: "#10238", customer: "Tor Husby",      email: "tor.husby@gmail.com",    product: "Cleopatra Vertical",   qty: 1, amount: "67 500 kr",  city: "Fredrikstad", carrier: "PostNord", date: "21.04 · 10:42",    stage: "issue",    flag: "delayed" },
];

const stageBadge: Record<string, { bg: string; fg: string }> = {
  new:       { bg: "bg-stone-100",  fg: "text-stone-800" },
  process:   { bg: "bg-violet-100", fg: "text-violet-900" },
  shipped:   { bg: "bg-amber-100",  fg: "text-amber-900" },
  delivered: { bg: "bg-green-100",  fg: "text-green-900" },
  issue:     { bg: "bg-red-100",    fg: "text-red-900" },
};

const stageLabel: Record<string, string> = {
  new: "Ny", process: "Behandles", shipped: "Sendt", delivered: "Levert", issue: "Avvik",
};

export function OrdreFlyt() {
  const selected = ORDERS.find(o => o.selected) || ORDERS[0];
  return (
    <div className="min-h-screen bg-stone-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <header className="bg-white border-b border-stone-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
            <span className="text-stone-900 text-xs font-bold tracking-tight">RT</span>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] font-bold text-stone-500">Variant 3 · Ordre-flyt</div>
            <h1 className="text-base font-semibold text-stone-900">Ordre-operasjoner</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button className="text-[11px] px-2.5 py-1.5 border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 flex items-center gap-1">
            <RefreshCw className="w-3 h-3" /> Oppdater
          </button>
          <button className="text-[11px] px-2.5 py-1.5 border border-stone-200 bg-white text-stone-700 hover:bg-stone-50">Eksport</button>
          <button className="text-[11px] px-3 py-1.5 font-semibold text-stone-900" style={{ backgroundColor: GOLD }}>+ Manuell ordre</button>
        </div>
      </header>

      {/* PIPELINE STAGES */}
      <div className="px-6 py-4 bg-white border-b border-stone-200">
        <div className="grid grid-cols-5 gap-3">
          {STAGES.map((stage, i) => {
            const Icon = stage.icon;
            const isActive = stage.id === "process";
            return (
              <button key={stage.id} className={`relative bg-white border ${isActive ? "border-stone-900 shadow-sm" : "border-stone-200"} hover:border-stone-400 p-3 text-left transition-all group`}>
                <div className="flex items-start justify-between mb-2">
                  <div className={`w-8 h-8 ${stage.color} flex items-center justify-center`}>
                    <Icon className="w-4 h-4 text-white" strokeWidth={1.5} />
                  </div>
                  {stage.id === "issue" && <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium">{stage.label}</div>
                <div className="text-2xl font-semibold text-stone-900 tabular-nums leading-tight">{stage.count}</div>
                <div className="text-[10px] text-stone-500 mt-0.5">{stage.desc}</div>
                {/* progress hint */}
                <div className="mt-2 h-0.5 bg-stone-100">
                  <div className={`h-full ${stage.color}`} style={{ width: `${[18,30,52,80,100][i]}%` }} />
                </div>
                {/* connector arrow */}
                {i < 4 && <ArrowRight className="absolute -right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-stone-300 z-10 bg-stone-50 rounded-full" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* MAIN — Table + Detail */}
      <div className="grid grid-cols-12 gap-px bg-stone-200" style={{ minHeight: "calc(100vh - 200px)" }}>

        {/* TABLE */}
        <div className="col-span-8 bg-white">
          {/* Filter row */}
          <div className="px-5 py-2.5 border-b border-stone-200 flex items-center gap-2 text-[11px]">
            <span className="text-stone-500 font-medium">Visning:</span>
            <button className="px-2 py-0.5 bg-stone-900 text-white">Alle aktive</button>
            <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">Mine</button>
            <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">Klar for plukk</button>
            <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">Forsinket</button>
            <div className="w-px h-4 bg-stone-200 mx-1" />
            <span className="px-2 py-0.5 bg-stone-100 text-stone-700">Carrier: Bring, PostNord <button className="ml-1 text-stone-400 hover:text-stone-700">×</button></span>
            <span className="px-2 py-0.5 bg-stone-100 text-stone-700">Verdi &gt; 50k <button className="ml-1 text-stone-400 hover:text-stone-700">×</button></span>
            <div className="ml-auto flex items-center gap-1.5 bg-stone-100 px-2 py-1 w-52">
              <Search className="w-3 h-3 text-stone-500" />
              <input className="bg-transparent text-[11px] outline-none flex-1" placeholder="Søk ordre, kunde…" />
            </div>
          </div>

          {/* Bulk action bar (shown when selection) */}
          <div className="px-5 py-2 bg-stone-900 text-stone-100 flex items-center gap-2 text-[11px]">
            <span><strong>1 valgt</strong></span>
            <div className="w-px h-4 bg-stone-700 mx-1" />
            <button className="px-2 py-0.5 hover:bg-stone-800 flex items-center gap-1"><Printer className="w-3 h-3" /> Skriv plukkliste</button>
            <button className="px-2 py-0.5 hover:bg-stone-800">Tildel sjåfør</button>
            <button className="px-2 py-0.5 hover:bg-stone-800">Send sporing</button>
            <button className="px-2 py-0.5 hover:bg-stone-800">Endre status</button>
            <button className="ml-auto text-stone-400 hover:text-stone-100"><X className="w-3 h-3" /></button>
          </div>

          <table className="w-full text-[11px] tabular-nums">
            <thead className="bg-stone-50 border-b border-stone-200">
              <tr className="text-[10px] uppercase tracking-wider text-stone-500">
                <th className="text-center w-8 py-2"><input type="checkbox" className="accent-stone-900" /></th>
                <th className="text-left px-2 py-2 font-medium">Ordre</th>
                <th className="text-left px-2 py-2 font-medium">Kunde</th>
                <th className="text-left px-2 py-2 font-medium">Produkt</th>
                <th className="text-center px-2 py-2 font-medium">Antall</th>
                <th className="text-right px-2 py-2 font-medium">Beløp</th>
                <th className="text-left px-2 py-2 font-medium">Til</th>
                <th className="text-left px-2 py-2 font-medium">Frakt</th>
                <th className="text-center px-2 py-2 font-medium">Status</th>
                <th className="text-left px-2 py-2 font-medium">Tid</th>
              </tr>
            </thead>
            <tbody>
              {ORDERS.map(o => {
                const flagBg =
                  o.flag === "delayed"   ? "bg-red-50/50" :
                  o.flag === "highvalue" ? "bg-amber-50/40" : "";
                return (
                  <tr key={o.id} className={`border-b border-stone-100 hover:bg-stone-50 cursor-pointer ${o.selected ? "bg-amber-50 ring-1 ring-inset ring-amber-300" : flagBg}`}>
                    <td className="text-center"><input type="checkbox" defaultChecked={o.selected} className="accent-stone-900" /></td>
                    <td className="px-2 py-2 font-mono text-stone-700 font-medium">{o.id}</td>
                    <td className="px-2 py-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-stone-900 font-medium">{o.customer}</span>
                        {o.flag === "delayed" && <AlertTriangle className="w-3 h-3 text-red-600" />}
                        {o.flag === "highvalue" && <span className="text-[8px] px-1 py-0 bg-amber-200 text-amber-900 font-bold uppercase tracking-wider">VIP</span>}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-stone-700 truncate max-w-[180px]">{o.product}</td>
                    <td className="px-2 py-2 text-center text-stone-700">{o.qty}</td>
                    <td className="px-2 py-2 text-right text-stone-900 font-semibold">{o.amount}</td>
                    <td className="px-2 py-2 text-stone-600">{o.city}</td>
                    <td className="px-2 py-2 text-stone-600">{o.carrier}</td>
                    <td className="px-2 py-2 text-center">
                      <span className={`inline-block text-[9px] px-1.5 py-0.5 ${stageBadge[o.stage].bg} ${stageBadge[o.stage].fg} font-medium uppercase tracking-wider`}>
                        {stageLabel[o.stage]}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-stone-500 text-[10px]">{o.date}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="px-5 py-2 bg-stone-50 border-t border-stone-200 flex items-center justify-between text-[10px] text-stone-500">
            <span>Viser <strong className="text-stone-900">10 av 87</strong> ordrer</span>
            <div className="flex items-center gap-1">
              <button className="px-2 py-0.5 hover:bg-stone-200">←</button>
              <span>Side 1 av 9</span>
              <button className="px-2 py-0.5 hover:bg-stone-200">→</button>
            </div>
          </div>
        </div>

        {/* DETAIL PANEL */}
        <div className="col-span-4 bg-white">
          <div className="px-4 py-3 border-b border-stone-200 flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm font-semibold text-stone-900 font-mono">{selected.id}</span>
                <span className={`text-[10px] px-1.5 py-0.5 ${stageBadge[selected.stage].bg} ${stageBadge[selected.stage].fg} font-medium uppercase tracking-wider`}>
                  {stageLabel[selected.stage]}
                </span>
              </div>
              <p className="text-[11px] text-stone-500">{selected.date}</p>
            </div>
            <button className="text-stone-400 hover:text-stone-900"><X className="w-3.5 h-3.5" /></button>
          </div>

          {/* Customer */}
          <div className="px-4 py-3 border-b border-stone-200">
            <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-2">Kunde</div>
            <div className="flex items-center gap-2 mb-2">
              <div className="w-9 h-9 bg-stone-700 text-white text-[12px] font-bold flex items-center justify-center">
                {selected.customer.split(" ").map(n => n[0]).join("")}
              </div>
              <div className="flex-1">
                <div className="text-[12px] font-semibold text-stone-900">{selected.customer}</div>
                <div className="text-[10px] text-stone-500">{selected.email}</div>
              </div>
            </div>
            <div className="flex gap-1 mt-2">
              <button className="text-[10px] px-2 py-1 border border-stone-200 text-stone-700 hover:bg-stone-50 flex items-center gap-1 flex-1 justify-center"><Mail className="w-3 h-3" /> E-post</button>
              <button className="text-[10px] px-2 py-1 border border-stone-200 text-stone-700 hover:bg-stone-50 flex items-center gap-1 flex-1 justify-center"><Phone className="w-3 h-3" /> Ring</button>
              <button className="text-[10px] px-2 py-1 border border-stone-200 text-stone-700 hover:bg-stone-50 flex items-center gap-1 flex-1 justify-center">Profil →</button>
            </div>
          </div>

          {/* Items */}
          <div className="px-4 py-3 border-b border-stone-200">
            <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-2">Linjer</div>
            <div className="bg-stone-50 border border-stone-200 p-3 mb-2">
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-2">
                  <div className="w-10 h-10 bg-stone-200 flex items-center justify-center"><Package className="w-4 h-4 text-stone-500" strokeWidth={1.5} /></div>
                  <div>
                    <div className="text-[12px] font-semibold text-stone-900">{selected.product}</div>
                    <div className="text-[10px] text-stone-500">SKU: ADR-32-PR · Lager: 4 stk</div>
                    <div className="text-[10px] text-stone-500">Garanti: 5 år</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-stone-500">{selected.qty} × 84 900</div>
                  <div className="text-[12px] font-semibold text-stone-900 tabular-nums">{selected.amount}</div>
                </div>
              </div>
            </div>
            <div className="space-y-0.5 text-[11px] pt-1">
              <div className="flex justify-between text-stone-600"><span>Sub-total</span><span className="tabular-nums">84 900 kr</span></div>
              <div className="flex justify-between text-stone-600"><span>Frakt ({selected.carrier})</span><span className="tabular-nums">1 200 kr</span></div>
              <div className="flex justify-between text-stone-600"><span>MVA (25 %)</span><span className="tabular-nums">21 525 kr</span></div>
              <div className="flex justify-between text-stone-900 font-semibold pt-1 border-t border-stone-200 mt-1"><span>Total</span><span className="tabular-nums">107 625 kr</span></div>
            </div>
          </div>

          {/* Shipping */}
          <div className="px-4 py-3 border-b border-stone-200">
            <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-2">Frakt</div>
            <div className="flex items-start gap-2 text-[11px] text-stone-700">
              <MapPin className="w-3.5 h-3.5 text-stone-400 mt-0.5 flex-shrink-0" />
              <div>
                <div className="font-medium text-stone-900">{selected.customer}</div>
                <div>Frognerveien 21 A</div>
                <div>0263 {selected.city}</div>
                <div className="mt-1 text-stone-500">+47 901 23 456</div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {["Plukk", "Pakk", "Send"].map((s, i) => (
                <div key={s} className={`text-center py-1.5 text-[10px] uppercase tracking-wider font-medium ${i < 2 ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-500"}`}>
                  <div>{s}</div>
                  {i < 2 && <CheckCircle2 className="w-2.5 h-2.5 mx-auto mt-0.5" />}
                </div>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="px-4 py-3 grid grid-cols-2 gap-2">
            <button className="text-[11px] px-2 py-2 bg-stone-900 text-white hover:bg-stone-800 flex items-center justify-center gap-1"><Printer className="w-3 h-3" /> Skriv plukkliste</button>
            <button className="text-[11px] px-2 py-2 font-semibold text-stone-900 flex items-center justify-center gap-1" style={{ backgroundColor: GOLD }}><Truck className="w-3 h-3" /> Marker som sendt</button>
          </div>
        </div>
      </div>
    </div>
  );
}
