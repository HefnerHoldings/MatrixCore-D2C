// Task #2302 — POS-kiosk: full-skjerm self-service-modus. Bruker samme
// underliggende kasse-API som PosKasse, men uten admin-shell-chrome.
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface ShiftRow {
  id: string; terminalId: string; terminalName: string; closedAt: string | null;
}
interface CartLine { sku: string; name: string; priceOre: number; qty: number; }

export default function PosKiosk() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const shiftsQ = useQuery<{ shifts: ShiftRow[] }>({ queryKey: ["/api/admin/pos/shifts"] });
  const openShifts = (shiftsQ.data?.shifts ?? []).filter((s) => !s.closedAt);
  const [shiftId, setShiftId] = useState<string>("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const totalOre = cart.reduce((s, l) => s + l.priceOre * l.qty, 0);

  useEffect(() => { if (!shiftId && openShifts[0]) setShiftId(openShifts[0].id); }, [openShifts, shiftId]);

  // Skjul cursor og scrollbar i kiosk-modus.
  useEffect(() => {
    const orig = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = orig; };
  }, []);

  const chargeM = useMutation({
    mutationFn: async (paymentMethod: string) => {
      if (!shiftId) throw new Error("Ingen åpent skift");
      if (cart.length === 0) throw new Error("Tom kurv");
      const r = await apiRequest("POST", "/api/admin/pos/transactions", {
        shiftId, paymentMethod, amountOre: totalOre, currency: "NOK", lines: cart,
      });
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Takk for kjøpet" });
      setCart([]);
      qc.invalidateQueries({ queryKey: ["/api/admin/pos/shifts"] });
    },
    onError: (e: Error) => toast({ title: "Feil", description: e.message, variant: "destructive" }),
  });

  const QUICK_ITEMS = [
    { sku: "QUICK-1", name: "Espresso", priceOre: 3500 },
    { sku: "QUICK-2", name: "Cappuccino", priceOre: 4500 },
    { sku: "QUICK-3", name: "Bolle", priceOre: 3900 },
    { sku: "QUICK-4", name: "Croissant", priceOre: 4900 },
    { sku: "QUICK-5", name: "Sandwich", priceOre: 8900 },
    { sku: "QUICK-6", name: "Smoothie", priceOre: 7900 },
  ];

  function addQuick(it: { sku: string; name: string; priceOre: number }) {
    const existing = cart.findIndex((c) => c.sku === it.sku);
    if (existing >= 0) {
      const next = [...cart]; next[existing] = { ...next[existing], qty: next[existing].qty + 1 };
      setCart(next);
    } else setCart([...cart, { ...it, qty: 1 }]);
  }

  return (
    <div className="fixed inset-0 bg-stone-950 text-stone-100 flex flex-col" data-testid="container-pos-kiosk">
      <header className="px-6 py-4 border-b border-stone-800 flex items-center justify-between">
        <div className="text-lg font-light tracking-wider">SELVBETJENING</div>
        <select
          value={shiftId}
          onChange={(e) => setShiftId(e.target.value)}
          className="bg-stone-900 border border-stone-700 rounded px-2 py-1 text-xs"
          data-testid="select-kiosk-shift"
        >
          <option value="">— Velg skift —</option>
          {openShifts.map((s) => <option key={s.id} value={s.id}>{s.terminalName}</option>)}
        </select>
      </header>

      <main className="flex-1 grid grid-cols-12 gap-4 p-6 overflow-hidden">
        <section className="col-span-8 grid grid-cols-3 gap-3 overflow-auto">
          {QUICK_ITEMS.map((it) => (
            <button
              key={it.sku}
              onClick={() => addQuick(it)}
              className="h-32 rounded-lg bg-stone-800 hover:bg-stone-700 flex flex-col items-center justify-center text-center px-3"
              data-testid={`button-kiosk-item-${it.sku}`}
            >
              <div className="text-base font-medium">{it.name}</div>
              <div className="text-sm text-amber-400 mt-1 tabular-nums">{(it.priceOre / 100).toFixed(2)} kr</div>
            </button>
          ))}
        </section>

        <aside className="col-span-4 bg-stone-900 rounded-lg p-4 flex flex-col">
          <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Kurv</div>
          <ul className="flex-1 overflow-auto divide-y divide-stone-800">
            {cart.map((l, idx) => (
              <li key={idx} className="py-2 flex items-center justify-between text-sm" data-testid={`row-kiosk-line-${idx}`}>
                <div>
                  <div>{l.name}</div>
                  <div className="text-xs text-stone-500">× {l.qty}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums">{((l.priceOre * l.qty) / 100).toFixed(2)} kr</span>
                  <button
                    onClick={() => setCart(cart.filter((_, i) => i !== idx))}
                    className="px-2 py-0.5 text-xs rounded bg-rose-900 hover:bg-rose-800"
                    data-testid={`button-kiosk-remove-${idx}`}
                  >×</button>
                </div>
              </li>
            ))}
            {cart.length === 0 && <li className="py-2 text-xs text-stone-500">Trykk på en vare for å begynne.</li>}
          </ul>
          <div className="mt-3 pt-3 border-t border-stone-800">
            <div className="text-xs text-stone-500">Totalt</div>
            <div className="text-3xl font-light tabular-nums" data-testid="text-kiosk-total">{(totalOre / 100).toFixed(2)} kr</div>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <button
                onClick={() => chargeM.mutate("card_terminal")}
                disabled={chargeM.isPending || !shiftId || cart.length === 0}
                className="px-3 py-3 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-sm font-medium"
                data-testid="button-kiosk-pay-card"
              >Kort</button>
              <button
                onClick={() => chargeM.mutate("vipps_qr")}
                disabled={chargeM.isPending || !shiftId || cart.length === 0}
                className="px-3 py-3 rounded bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-sm font-medium"
                data-testid="button-kiosk-pay-vipps"
              >Vipps</button>
            </div>
            <button
              onClick={() => setCart([])}
              className="mt-2 w-full px-3 py-2 text-xs rounded bg-stone-800 hover:bg-stone-700"
              data-testid="button-kiosk-clear"
            >Tøm kurv</button>
          </div>
        </aside>
      </main>
    </div>
  );
}
