// Task #2302 — POS-kasse (PWA-modus). Enkel kasse-grensesnitt for å
// registrere salg på en åpen skift. Kjører innenfor admin-shellen, men
// er designet for å brukes på tablet i fysisk butikk.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, nettbutikkNav, Card, StatusPill } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;
const nav = nettbutikkNav("pos-kasse");

interface ShiftRow {
  id: string; terminalId: string; terminalName: string;
  openedAt: string; closedAt: string | null;
  totalSalesOre: number; transactionCount: number;
}
interface CartLine { sku: string; name: string; priceOre: number; qty: number; }
interface TxRow {
  id: string; paymentMethod: string; amountOre: number; currency: string; createdAt: string;
}

const PAYMENT_METHODS = [
  { value: "cash", label: "Kontant" },
  { value: "card_terminal", label: "Kortterminal" },
  { value: "vipps_qr", label: "Vipps QR" },
  { value: "stripe_terminal", label: "Stripe Terminal" },
  { value: "gift_card", label: "Gavekort" },
];

export default function PosKasse() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const shiftsQ = useQuery<{ shifts: ShiftRow[] }>({ queryKey: ["/api/admin/pos/shifts"] });
  const openShifts = (shiftsQ.data?.shifts ?? []).filter((s) => !s.closedAt);
  const [activeShiftId, setActiveShiftId] = useState<string>("");

  const txQ = useQuery<{ transactions: TxRow[] }>({
    queryKey: [`/api/admin/pos/shifts/${activeShiftId}/transactions`],
    enabled: !!activeShiftId,
  });

  const [cart, setCart] = useState<CartLine[]>([]);
  const [newLine, setNewLine] = useState({ sku: "", name: "", priceKr: "", qty: "1" });
  const [method, setMethod] = useState("cash");

  const totalOre = cart.reduce((s, l) => s + l.priceOre * l.qty, 0);

  function addLine() {
    const price = Number(newLine.priceKr);
    const qty = Number(newLine.qty);
    if (!newLine.name || !Number.isFinite(price) || !Number.isFinite(qty) || qty <= 0) {
      toast({ title: "Ugyldig vare", description: "Navn, pris og antall må være satt.", variant: "destructive" });
      return;
    }
    setCart([...cart, { sku: newLine.sku || newLine.name, name: newLine.name, priceOre: Math.round(price * 100), qty }]);
    setNewLine({ sku: "", name: "", priceKr: "", qty: "1" });
  }

  const chargeM = useMutation({
    mutationFn: async () => {
      if (!activeShiftId) throw new Error("Velg åpent skift");
      if (cart.length === 0) throw new Error("Handlekurven er tom");
      const r = await apiRequest("POST", "/api/admin/pos/transactions", {
        shiftId: activeShiftId,
        paymentMethod: method,
        amountOre: totalOre,
        currency: "NOK",
        lines: cart,
      });
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Salg registrert", description: `${(totalOre / 100).toFixed(2)} kr` });
      setCart([]);
      qc.invalidateQueries({ queryKey: [`/api/admin/pos/shifts/${activeShiftId}/transactions`] });
      qc.invalidateQueries({ queryKey: ["/api/admin/pos/shifts"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["Nettbutikk", "POS-kasse"]}
      pageTitle="POS-kasse"
      pageSubtitle="Registrer salg på åpent skift. Bruk kiosk-modus for full-skjerm."
      nav={nav}
      accent={accent}
    >
      <div className="col-span-12 grid grid-cols-12 gap-4" data-testid="container-pos-kasse">
        <Card className="col-span-12">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-stone-500">Åpent skift:</span>
            <select
              value={activeShiftId}
              onChange={(e) => setActiveShiftId(e.target.value)}
              className="px-2 py-1 border border-stone-300 rounded text-sm"
              data-testid="select-active-shift"
            >
              <option value="">— Velg skift —</option>
              {openShifts.map((s) => (
                <option key={s.id} value={s.id}>{s.terminalName} (åpnet {new Date(s.openedAt).toLocaleTimeString("nb-NO")})</option>
              ))}
            </select>
            {activeShiftId && <StatusPill tone="ok">Aktiv</StatusPill>}
            {openShifts.length === 0 && (
              <span className="text-xs text-rose-700">Ingen åpne skift. Åpne ett under POS-terminaler.</span>
            )}
          </div>
        </Card>

        <Card className="col-span-12 lg:col-span-7">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Legg til vare</div>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">SKU</span>
              <input value={newLine.sku} onChange={(e) => setNewLine({ ...newLine, sku: e.target.value })}
                className="px-2 py-1 border border-stone-300 rounded text-sm" data-testid="input-line-sku" />
            </label>
            <label className="flex flex-col flex-1 min-w-[180px]">
              <span className="text-xs text-stone-500">Navn</span>
              <input value={newLine.name} onChange={(e) => setNewLine({ ...newLine, name: e.target.value })}
                className="px-2 py-1 border border-stone-300 rounded text-sm" data-testid="input-line-name" />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Pris (kr)</span>
              <input type="number" step="0.01" value={newLine.priceKr}
                onChange={(e) => setNewLine({ ...newLine, priceKr: e.target.value })}
                className="px-2 py-1 border border-stone-300 rounded text-sm w-24" data-testid="input-line-price" />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-stone-500">Antall</span>
              <input type="number" step="1" value={newLine.qty}
                onChange={(e) => setNewLine({ ...newLine, qty: e.target.value })}
                className="px-2 py-1 border border-stone-300 rounded text-sm w-16" data-testid="input-line-qty" />
            </label>
            <button onClick={addLine}
              className="px-3 py-1.5 text-sm rounded bg-stone-100 hover:bg-stone-200"
              data-testid="button-add-line">Legg til</button>
          </div>
          <ul className="mt-4 divide-y divide-stone-200">
            {cart.map((l, idx) => (
              <li key={idx} className="py-2 flex items-center justify-between text-sm" data-testid={`row-cart-line-${idx}`}>
                <div>
                  <div className="font-medium">{l.name} <span className="text-xs text-stone-500">× {l.qty}</span></div>
                  <div className="text-xs text-stone-500">{l.sku}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono">{((l.priceOre * l.qty) / 100).toFixed(2)} kr</span>
                  <button
                    onClick={() => setCart(cart.filter((_, i) => i !== idx))}
                    className="px-1.5 py-0.5 text-xs rounded bg-rose-100 hover:bg-rose-200 text-rose-700"
                    data-testid={`button-remove-line-${idx}`}
                  >×</button>
                </div>
              </li>
            ))}
            {cart.length === 0 && <li className="py-2 text-xs text-stone-500">Ingen varer i kurven.</li>}
          </ul>
        </Card>

        <Card className="col-span-12 lg:col-span-5">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-3">Betal</div>
          <div className="text-3xl font-light tabular-nums" data-testid="text-cart-total">
            {(totalOre / 100).toFixed(2)} kr
          </div>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="w-full mt-3 px-2 py-2 border border-stone-300 rounded text-sm"
            data-testid="select-payment-method"
          >
            {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <button
            onClick={() => chargeM.mutate()}
            disabled={chargeM.isPending || !activeShiftId || cart.length === 0}
            className="mt-3 w-full px-4 py-3 text-sm font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
            data-testid="button-charge"
          >
            Belast {(totalOre / 100).toFixed(2)} kr
          </button>

          <div className="text-xs uppercase tracking-wider text-stone-500 mt-6 mb-2">Siste salg</div>
          <ul className="divide-y divide-stone-200 text-xs">
            {(txQ.data?.transactions ?? []).slice(0, 8).map((t) => (
              <li key={t.id} className="py-1.5 flex justify-between" data-testid={`row-pos-tx-${t.id}`}>
                <span>{new Date(t.createdAt).toLocaleTimeString("nb-NO")} · {t.paymentMethod}</span>
                <span className="font-mono">{(t.amountOre / 100).toFixed(2)} {t.currency}</span>
              </li>
            ))}
            {(txQ.data?.transactions ?? []).length === 0 && (
              <li className="py-1.5 text-stone-500">Ingen salg på dette skiftet enda.</li>
            )}
          </ul>
        </Card>
      </div>
    </NerveShell>
  );
}
