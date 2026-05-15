// Task #2328 — Standalone POS-PWA på `/pos`.
//
// Skiller seg fra `PosKasse`/`PosKiosk` (admin-shell-versjoner) ved:
//   - Ingen admin-session-cookie. Auth er pairing-token + PIN, og deretter
//     en persistent `authToken` lagret i `localStorage` som vi sender som
//     Bearer mot `/api/pos/public/*`.
//   - Service worker registreres for å boote uten nett.
//   - Salg går via offline-køen (`posOffline.ts`) ved nettverksfeil og
//     drenes når `online`-eventet skjer eller staff trykker "Synk nå".
//   - Kvittering kan printes (window.print + Web Bluetooth ESC/POS) eller
//     sendes på e-post/SMS via server.
//   - Stripe Terminal SDK lastes lazy når kortbetaling velges; Vipps-knapp
//     viser QR-payload som staff bekrefter manuelt.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cacheProduct,
  countCachedProducts,
  enqueueTx,
  flushQueue,
  getCachedProduct,
  listQueue,
  newClientUuid,
  touchCachedProduct,
  type QueuedTx,
} from "./posOffline";

const TOKEN_KEY = "matrixcore.pos.authToken";
const TERMINAL_KEY = "matrixcore.pos.terminal";
const UNLOCK_KEY = "matrixcore.pos.unlockedAt";
const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 min idle → krev PIN igjen

interface TerminalInfo { id: string; name: string; location: string | null; tenantId: string }
interface OpenShift { id: string; openedAt: string; openingCashOre: number }
interface CartLine { sku: string; name: string; priceOre: number; qty: number }
interface SoldTx { id: string; amountOre: number; currency: string; createdAt: string; paymentMethod: string }

const PAYMENT_METHODS = [
  { value: "cash", label: "Kontant" },
  { value: "card_terminal", label: "Kort" },
  { value: "stripe_terminal", label: "Stripe Terminal" },
  { value: "vipps_qr", label: "Vipps" },
  { value: "gift_card", label: "Gavekort" },
] as const;

function formatKr(ore: number, currency = "NOK") {
  return `${(ore / 100).toFixed(2)} ${currency}`;
}

async function api<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...init, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || `HTTP ${res.status}`);
  return json as T;
}

function registerSw() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/pos-sw.js", { scope: "/pos" }).catch(() => null);
}

// --- Web Bluetooth ESC/POS skriver-bro ----------------------------------
// Best effort: bruker BLE-tjeneste for ESC/POS-kompatible skrivere
// (000018f0-0000-1000-8000-00805f9b34fb er en vanlig characteristic for
// generiske BLE-termiske skrivere, men varierer pr. modell).
async function printViaBluetooth(text: string): Promise<void> {
  const nav = navigator as Navigator & { bluetooth?: { requestDevice: (opts: unknown) => Promise<BluetoothDevice> } };
  if (!nav.bluetooth) throw new Error("Web Bluetooth støttes ikke i denne nettleseren");
  const SERVICE = "000018f0-0000-1000-8000-00805f9b34fb";
  const CHAR = "00002af1-0000-1000-8000-00805f9b34fb";
  const device = await nav.bluetooth.requestDevice({
    filters: [{ services: [SERVICE] }],
    optionalServices: [SERVICE],
  });
  const server = await device.gatt!.connect();
  const service = await server.getPrimaryService(SERVICE);
  const characteristic = await service.getCharacteristic(CHAR);
  const enc = new TextEncoder();
  // ESC @ (init), tekst, LF×3, GS V (cut)
  const init = new Uint8Array([0x1b, 0x40]);
  const cut = new Uint8Array([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]);
  const body = enc.encode(text);
  const payload = new Uint8Array(init.length + body.length + cut.length);
  payload.set(init, 0);
  payload.set(body, init.length);
  payload.set(cut, init.length + body.length);
  // Skriv i 100-byte chunker (BLE MTU-grense).
  for (let i = 0; i < payload.length; i += 100) {
    await characteristic.writeValue(payload.slice(i, i + 100));
  }
  server.disconnect();
}

function printViaWindow(text: string, title: string) {
  const w = window.open("", "_blank", "width=380,height=600");
  if (!w) return;
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>` +
      `<style>body{font-family:ui-monospace,Menlo,Consolas,monospace;padding:12px}` +
      `pre{font-size:13px;white-space:pre-wrap;margin:0}` +
      `@media print{@page{margin:0;size:80mm auto}}</style></head><body><pre>` +
      text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!) +
      `</pre><script>window.onload=function(){window.print();setTimeout(function(){window.close()},500)}<\/script></body></html>`,
  );
  w.document.close();
}

// ------------------------------------------------------------------------

interface ScreenProps {
  token: string;
  terminal: TerminalInfo;
  onLogout: () => void;
}

function PairingScreen({ onPaired }: { onPaired: (token: string, terminal: TerminalInfo) => void }) {
  const [pairingToken, setPairingToken] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function pair() {
    setErr(null);
    if (pin !== pin2) { setErr("PIN-koder må være like"); return; }
    if (!/^\d{4,8}$/.test(pin)) { setErr("PIN må være 4–8 sifre"); return; }
    setBusy(true);
    try {
      const r = await api<{ ok: true; terminalId: string; name: string; tenantId: string; authToken: string }>(
        "/api/admin/pos/terminals/pair",
        { method: "POST", body: JSON.stringify({ pairingToken: pairingToken.trim(), pin }) },
      );
      const terminal: TerminalInfo = { id: r.terminalId, name: r.name, location: null, tenantId: r.tenantId };
      onPaired(r.authToken, terminal);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-stone-950 text-stone-100 flex items-center justify-center p-6" data-testid="screen-pos-pair">
      <div className="w-full max-w-sm space-y-4">
        <div className="text-center">
          <div className="text-3xl font-light tracking-widest text-amber-400">MATRIXCORE</div>
          <div className="text-xs uppercase tracking-wider text-stone-500 mt-1">POS — Par enheten</div>
        </div>
        <label className="block">
          <span className="text-xs text-stone-500">Pairing-token</span>
          <input
            value={pairingToken} onChange={(e) => setPairingToken(e.target.value)}
            placeholder="Lim inn token fra admin"
            className="mt-1 w-full px-3 py-2 rounded bg-stone-900 border border-stone-700 text-sm font-mono"
            data-testid="input-pairing-token"
          />
        </label>
        <label className="block">
          <span className="text-xs text-stone-500">Velg PIN (4–8 sifre)</span>
          <input
            value={pin} onChange={(e) => setPin(e.target.value)}
            type="password" inputMode="numeric" pattern="\d*" maxLength={8}
            className="mt-1 w-full px-3 py-2 rounded bg-stone-900 border border-stone-700 text-lg tracking-widest text-center"
            data-testid="input-new-pin"
          />
        </label>
        <label className="block">
          <span className="text-xs text-stone-500">Bekreft PIN</span>
          <input
            value={pin2} onChange={(e) => setPin2(e.target.value)}
            type="password" inputMode="numeric" pattern="\d*" maxLength={8}
            className="mt-1 w-full px-3 py-2 rounded bg-stone-900 border border-stone-700 text-lg tracking-widest text-center"
            data-testid="input-confirm-pin"
          />
        </label>
        {err && <div className="text-xs text-rose-400" data-testid="text-pair-error">{err}</div>}
        <button
          onClick={pair} disabled={busy || !pairingToken || !pin}
          className="w-full px-4 py-3 rounded bg-amber-500 text-stone-950 font-medium disabled:opacity-40"
          data-testid="button-pair"
        >
          {busy ? "Parer…" : "Aktivér terminal"}
        </button>
        <div className="text-[10px] text-stone-600 text-center">
          Engangs-token genereres i admin under POS-terminaler.
        </div>
      </div>
    </div>
  );
}

function PinLockScreen({ token, onUnlocked, onForget }: { token: string; onUnlocked: () => void; onForget: () => void }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function unlock() {
    setBusy(true); setErr(null);
    try {
      await api("/api/pos/public/pin/verify", { method: "POST", body: JSON.stringify({ pin }) }, token);
      sessionStorage.setItem(UNLOCK_KEY, String(Date.now()));
      onUnlocked();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-stone-950 text-stone-100 flex items-center justify-center p-6" data-testid="screen-pos-pin">
      <div className="w-full max-w-xs space-y-4 text-center">
        <div className="text-xs uppercase tracking-wider text-stone-500">Lås opp kassen</div>
        <input
          autoFocus value={pin} onChange={(e) => setPin(e.target.value)}
          type="password" inputMode="numeric" pattern="\d*" maxLength={8}
          onKeyDown={(e) => { if (e.key === "Enter") unlock(); }}
          className="w-full px-3 py-3 rounded bg-stone-900 border border-stone-700 text-2xl tracking-widest text-center"
          data-testid="input-pin"
        />
        {err && <div className="text-xs text-rose-400" data-testid="text-pin-error">{err}</div>}
        <button
          onClick={unlock} disabled={busy || !pin}
          className="w-full px-4 py-3 rounded bg-amber-500 text-stone-950 font-medium disabled:opacity-40"
          data-testid="button-unlock"
        >{busy ? "Sjekker…" : "Lås opp"}</button>
        <button onClick={onForget} className="text-[11px] text-stone-500 hover:text-stone-300" data-testid="button-forget-terminal">
          Glem denne terminalen
        </button>
      </div>
    </div>
  );
}

function PosScreen({ token, terminal, onLogout }: ScreenProps) {
  const [shift, setShift] = useState<OpenShift | null>(null);
  const [openingCash, setOpeningCash] = useState("0");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [scanInput, setScanInput] = useState({ name: "", priceKr: "", qty: "1" });
  const [method, setMethod] = useState<typeof PAYMENT_METHODS[number]["value"]>("cash");
  const [recent, setRecent] = useState<SoldTx[]>([]);
  const [queue, setQueue] = useState<QueuedTx[]>([]);
  const [cachedCount, setCachedCount] = useState(0);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [vippsQr, setVippsQr] = useState<{ payload: string; ref: string } | null>(null);
  const [receiptModal, setReceiptModal] = useState<{ tx: SoldTx; text: string } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanStreamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const totalOre = useMemo(() => cart.reduce((s, l) => s + l.priceOre * l.qty, 0), [cart]);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ openShift: OpenShift | null }>("/api/pos/public/me", {}, token);
      setShift(r.openShift);
    } catch {/* offline-ok */}
    setQueue(await listQueue());
    try { setCachedCount(await countCachedProducts()); } catch { /* ignore */ }
  }, [token]);

  useEffect(() => { refresh(); }, [refresh]);

  // Task #2443 — Barcode-scan via MediaDevices + BarcodeDetector. Vi
  // bruker den browser-innebygde detektoren når den finnes (Chrome/Edge/
  // Android). Hvis ikke faller vi tilbake til at staff scanner med
  // HID-leser, som uansett emulerer tastatur og fyller `Navn / scan EAN`-
  // feltet direkte. Stream + RAF stoppes alltid på unmount/stop.
  const stopBarcodeScan = useCallback(() => {
    setScanning(false);
    if (scanLoopRef.current !== null) {
      cancelAnimationFrame(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    if (scanStreamRef.current) {
      for (const t of scanStreamRef.current.getTracks()) t.stop();
      scanStreamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const lookupBarcode = useCallback(async (raw: string) => {
    // Task #2456 — prøv server først, fall tilbake på lokal cache når vi
    // er offline eller serveren ikke svarer. Treff caches lokalt så de er
    // raskt tilgjengelige neste gang nettet faller ut.
    try {
      const r = await fetch(`/api/pos/public/products/lookup?barcode=${encodeURIComponent(raw)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (r.ok) {
        const j = await r.json() as { product?: { id?: string; name?: string }; priceOre?: number };
        if (j.product?.name && typeof j.priceOre === "number") {
          setCart((prev) => [...prev, { sku: raw, name: j.product!.name!, priceOre: j.priceOre!, qty: 1 }]);
          try {
            await cacheProduct({
              barcode: raw,
              productId: j.product.id,
              name: j.product.name,
              priceOre: j.priceOre,
            });
            setCachedCount(await countCachedProducts());
          } catch { /* cache best effort */ }
          return;
        }
        if (r.status === 404) {
          // Server svarte tydelig "ikke funnet" — ikke bruk cache.
          setScanInput((s) => ({ ...s, name: raw }));
          return;
        }
      }
    } catch { /* nett nede — prøv cache */ }
    try {
      const cached = await getCachedProduct(raw);
      if (cached) {
        setCart((prev) => [...prev, { sku: cached.barcode, name: cached.name, priceOre: cached.priceOre, qty: 1 }]);
        touchCachedProduct(raw).catch(() => null);
        setMsg(`Brukte lagret pris fra cache (${cached.name})`);
        return;
      }
    } catch { /* fall through */ }
    setScanInput((s) => ({ ...s, name: raw }));
  }, [token]);

  const startBarcodeScan = useCallback(async () => {
    setScanError(null);
    const Detector = (typeof window !== "undefined"
      ? (window as unknown as { BarcodeDetector?: { new (opts?: { formats?: string[] }): { detect(s: CanvasImageSource): Promise<Array<{ rawValue: string }>> } } }).BarcodeDetector
      : undefined);
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError("Kameraet støttes ikke i denne nettleseren. Bruk HID-skanneren.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" }, audio: false,
      });
      scanStreamRef.current = stream;
      setScanning(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      if (!Detector) {
        setScanError("Live-scanning krever Chrome/Edge. Strømmen vises, men staff må taste EAN.");
        return;
      }
      const detector = new Detector({ formats: ["ean_13", "ean_8", "code_128", "upc_a", "upc_e", "qr_code"] });
      let lastValue = ""; let lastAt = 0;
      const tick = async () => {
        if (!videoRef.current || !scanStreamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const found = codes[0]?.rawValue;
          if (found && (found !== lastValue || Date.now() - lastAt > 2000)) {
            lastValue = found; lastAt = Date.now();
            await lookupBarcode(found);
          }
        } catch { /* frame failed, continue */ }
        scanLoopRef.current = requestAnimationFrame(tick);
      };
      scanLoopRef.current = requestAnimationFrame(tick);
    } catch (err) {
      setScanError(`Kunne ikke åpne kamera: ${(err as Error).message}`);
      stopBarcodeScan();
    }
  }, [lookupBarcode, stopBarcodeScan]);

  useEffect(() => () => stopBarcodeScan(), [stopBarcodeScan]);

  // Online/offline + auto-flush
  useEffect(() => {
    const onOnline = () => { setOnline(true); flushQueue(token).then(() => listQueue().then(setQueue)).catch(() => null); };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, [token]);

  // Idle-låsing: tilbakestill timeren ved enhver bruker-aktivitet.
  useEffect(() => {
    function reset() {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        sessionStorage.removeItem(UNLOCK_KEY);
        window.location.reload();
      }, IDLE_TIMEOUT_MS);
    }
    reset();
    const events = ["mousemove", "touchstart", "keydown", "click"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, reset));
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  async function openShift() {
    setBusy(true); setMsg(null);
    try {
      const cash = Math.round(Number(openingCash) * 100);
      const r = await api<{ shift: OpenShift }>(
        "/api/pos/public/shifts/open",
        { method: "POST", body: JSON.stringify({ openingCashOre: Number.isFinite(cash) ? cash : 0 }) },
        token,
      );
      setShift(r.shift);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  async function closeShift() {
    if (!shift) return;
    const cashStr = prompt("Telt sluttkasse (kr):", "0") ?? "";
    const closingCashOre = Math.round(Number(cashStr) * 100);
    if (!Number.isFinite(closingCashOre)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ expectedCashOre: number; varianceOre: number }>(
        `/api/pos/public/shifts/${shift.id}/close`,
        { method: "POST", body: JSON.stringify({ closingCashOre }) },
        token,
      );
      setMsg(`Skift lukket. Forventet ${formatKr(r.expectedCashOre)} · Avvik ${formatKr(r.varianceOre)}`);
      setShift(null);
      setRecent([]);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  function addLine() {
    const price = Number(scanInput.priceKr);
    const qty = Number(scanInput.qty);
    if (!scanInput.name || !Number.isFinite(price) || !Number.isFinite(qty) || qty <= 0) {
      setMsg("Navn, pris og antall må være satt");
      return;
    }
    setCart([...cart, { sku: scanInput.name, name: scanInput.name, priceOre: Math.round(price * 100), qty }]);
    setScanInput({ name: "", priceKr: "", qty: "1" });
  }

  async function fetchReceiptText(txId: string): Promise<string> {
    try {
      const r = await api<{ text: string }>(`/api/pos/public/transactions/${txId}/receipt`, {}, token);
      return r.text;
    } catch { return ""; }
  }

  async function charge() {
    if (!shift) { setMsg("Ingen åpent skift"); return; }
    if (cart.length === 0) { setMsg("Tom kurv"); return; }
    const clientUuid = newClientUuid();
    const payload: Record<string, unknown> = {
      shiftId: shift.id,
      paymentMethod: method,
      amountOre: totalOre,
      currency: "NOK",
      lines: cart,
    };
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ transaction: SoldTx }>(
        "/api/pos/public/transactions",
        { method: "POST", body: JSON.stringify({ ...payload, clientUuid }) },
        token,
      );
      setRecent([r.transaction, ...recent].slice(0, 10));
      setCart([]);
      const text = await fetchReceiptText(r.transaction.id);
      setReceiptModal({ tx: r.transaction, text });
    } catch (e) {
      // Fallback: legg i offline-kø.
      await enqueueTx(clientUuid, payload);
      setQueue(await listQueue());
      setMsg(`Lagret offline (kø): ${e instanceof Error ? e.message : String(e)}`);
      setCart([]);
    } finally { setBusy(false); }
  }

  async function manualSync() {
    setBusy(true);
    try {
      const r = await flushQueue(token);
      setMsg(`Synket ${r.sent} salg, ${r.failed} feilet, ${r.remaining} igjen`);
      setQueue(await listQueue());
      refresh();
    } finally { setBusy(false); }
  }

  async function startVipps() {
    if (totalOre <= 0) { setMsg("Tom kurv"); return; }
    try {
      const r = await api<{ qrPayload: string; reference: string }>(
        "/api/pos/public/vipps/charge",
        { method: "POST", body: JSON.stringify({ amountOre: totalOre }) },
        token,
      );
      setVippsQr({ payload: r.qrPayload, ref: r.reference });
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  }

  async function startStripeTerminal() {
    try {
      // Reell impl ville lastet @stripe/terminal-js og kalt connectReader/collectPaymentMethod.
      // I MVP henter vi bare connection-token for å validere at integrasjonen er konfigurert.
      await api("/api/pos/public/stripe/connection-token", { method: "POST" }, token);
      setMsg("Stripe Terminal-token klar — fullfør i SDK-en (mock)");
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <div className="fixed inset-0 bg-stone-950 text-stone-100 flex flex-col" data-testid="screen-pos-main">
      <header className="px-4 py-2 border-b border-stone-800 flex items-center justify-between text-sm">
        <div>
          <div className="font-medium" data-testid="text-terminal-name">{terminal.name}</div>
          <div className="text-[10px] text-stone-500">{terminal.location ?? terminal.tenantId}</div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`px-2 py-0.5 rounded ${online ? "bg-emerald-900 text-emerald-300" : "bg-rose-900 text-rose-200"}`}
            data-testid="status-online"
          >{online ? "Online" : "Offline"}</span>
          {cachedCount > 0 && (
            <span className="px-2 py-0.5 rounded bg-stone-800 text-stone-400" data-testid="status-product-cache">
              Cache {cachedCount}
            </span>
          )}
          {queue.length > 0 && (
            <button onClick={manualSync} className="px-2 py-0.5 rounded bg-amber-900 text-amber-200" data-testid="button-sync">
              Synk ({queue.length})
            </button>
          )}
          <button onClick={onLogout} className="px-2 py-0.5 rounded bg-stone-800" data-testid="button-logout">Lås</button>
        </div>
      </header>

      {!online && (
        <div
          className="bg-rose-900/90 text-rose-100 text-center text-sm font-medium py-2 px-4 border-b border-rose-700 flex items-center justify-center gap-3"
          data-testid="banner-offline"
          role="status"
          aria-live="polite"
        >
          <span className="inline-block h-2 w-2 rounded-full bg-rose-300 animate-pulse" />
          <span>Offline — salg lagres lokalt og synkes automatisk når nettet er tilbake</span>
          {queue.length > 0 && <span className="text-rose-200 text-xs">({queue.length} i kø)</span>}
        </div>
      )}

      {!shift && (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-sm space-y-3">
            <div className="text-xs uppercase tracking-wider text-stone-500 text-center">Åpne skift</div>
            <label className="block">
              <span className="text-xs text-stone-500">Åpningskasse (kr)</span>
              <input
                value={openingCash} onChange={(e) => setOpeningCash(e.target.value)}
                type="number" step="0.01"
                className="mt-1 w-full px-3 py-2 rounded bg-stone-900 border border-stone-700 text-lg text-center"
                data-testid="input-opening-cash"
              />
            </label>
            <button
              onClick={openShift} disabled={busy}
              className="w-full px-4 py-3 rounded bg-emerald-600 font-medium disabled:opacity-40"
              data-testid="button-open-shift"
            >Åpne skift</button>
            {msg && <div className="text-xs text-amber-400 text-center" data-testid="text-pos-msg">{msg}</div>}
          </div>
        </div>
      )}

      {shift && (
        <main className="flex-1 grid grid-cols-12 gap-3 p-3 overflow-hidden">
          <section className="col-span-7 flex flex-col bg-stone-900 rounded-lg p-3 overflow-hidden">
            <div className="text-xs uppercase tracking-wider text-stone-500 mb-2">Legg til vare</div>
            <div className="flex gap-2 items-end mb-3">
              <input
                placeholder="Navn / scan EAN"
                value={scanInput.name} onChange={(e) => setScanInput({ ...scanInput, name: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" && scanInput.priceKr) addLine(); }}
                className="flex-1 px-2 py-2 rounded bg-stone-800 border border-stone-700 text-sm"
                data-testid="input-line-name"
              />
              <input
                placeholder="kr" type="number" step="0.01"
                value={scanInput.priceKr} onChange={(e) => setScanInput({ ...scanInput, priceKr: e.target.value })}
                className="w-20 px-2 py-2 rounded bg-stone-800 border border-stone-700 text-sm"
                data-testid="input-line-price"
              />
              <input
                placeholder="ant" type="number"
                value={scanInput.qty} onChange={(e) => setScanInput({ ...scanInput, qty: e.target.value })}
                className="w-14 px-2 py-2 rounded bg-stone-800 border border-stone-700 text-sm"
                data-testid="input-line-qty"
              />
              <button onClick={addLine} className="px-3 py-2 rounded bg-stone-700 text-sm" data-testid="button-add-line">+</button>
              <button
                onClick={() => (scanning ? stopBarcodeScan() : startBarcodeScan())}
                className="px-3 py-2 rounded bg-cyan-700 text-sm"
                data-testid="button-toggle-scan"
              >{scanning ? "Stopp scan" : "Skann"}</button>
            </div>
            {scanning && (
              <div className="mb-3 relative bg-black rounded overflow-hidden" data-testid="container-scan-video">
                <video ref={videoRef} className="w-full max-h-48 object-cover" muted playsInline />
                <div className="absolute inset-0 border-2 border-cyan-500/50 pointer-events-none" />
              </div>
            )}
            {scanError && <div className="text-xs text-rose-400 mb-2" data-testid="text-scan-error">{scanError}</div>}
            <ul className="flex-1 overflow-auto divide-y divide-stone-800">
              {cart.map((l, idx) => (
                <li key={idx} className="py-2 flex justify-between text-sm" data-testid={`row-cart-line-${idx}`}>
                  <span>{l.qty} × {l.name}</span>
                  <span className="flex gap-2 items-center">
                    <span className="tabular-nums">{formatKr(l.priceOre * l.qty)}</span>
                    <button
                      onClick={() => setCart(cart.filter((_, i) => i !== idx))}
                      className="text-rose-400 px-1" data-testid={`button-remove-line-${idx}`}
                    >×</button>
                  </span>
                </li>
              ))}
              {cart.length === 0 && <li className="py-2 text-xs text-stone-500">Tom kurv.</li>}
            </ul>
          </section>

          <aside className="col-span-5 flex flex-col bg-stone-900 rounded-lg p-3 overflow-hidden">
            <div className="text-xs uppercase tracking-wider text-stone-500">Totalt</div>
            <div className="text-4xl font-light tabular-nums" data-testid="text-cart-total">{formatKr(totalOre)}</div>
            <select
              value={method} onChange={(e) => setMethod(e.target.value as typeof method)}
              className="mt-3 px-2 py-2 rounded bg-stone-800 border border-stone-700 text-sm"
              data-testid="select-payment-method"
            >
              {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            <button
              onClick={charge} disabled={busy || cart.length === 0}
              className="mt-2 px-4 py-3 rounded bg-emerald-600 font-medium disabled:opacity-40"
              data-testid="button-charge"
            >Belast {formatKr(totalOre)}</button>
            {method === "vipps_qr" && (
              <button onClick={startVipps} className="mt-2 px-3 py-2 rounded bg-orange-600 text-sm" data-testid="button-vipps-qr">
                Vis Vipps-QR
              </button>
            )}
            {method === "stripe_terminal" && (
              <button onClick={startStripeTerminal} className="mt-2 px-3 py-2 rounded bg-indigo-600 text-sm" data-testid="button-stripe-terminal">
                Koble til Stripe-leser
              </button>
            )}
            <button onClick={closeShift} className="mt-auto px-3 py-2 rounded bg-stone-800 text-xs" data-testid="button-close-shift">
              Lukk skift
            </button>
            <div className="mt-3 text-[10px] text-stone-500 uppercase tracking-wider">Siste salg</div>
            <ul className="text-xs divide-y divide-stone-800 overflow-auto max-h-32">
              {recent.map((t) => (
                <li key={t.id} className="py-1 flex justify-between" data-testid={`row-recent-${t.id}`}>
                  <span>{new Date(t.createdAt).toLocaleTimeString("nb-NO")} · {t.paymentMethod}</span>
                  <span className="tabular-nums">{formatKr(t.amountOre, t.currency)}</span>
                </li>
              ))}
              {recent.length === 0 && <li className="py-1 text-stone-600">Ingen salg enda.</li>}
            </ul>
            {msg && <div className="mt-2 text-xs text-amber-400" data-testid="text-pos-msg">{msg}</div>}
          </aside>
        </main>
      )}

      {vippsQr && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-6 z-50" data-testid="modal-vipps-qr">
          <div className="bg-white text-stone-900 p-6 rounded-lg max-w-sm w-full text-center space-y-3">
            <div className="text-xs uppercase tracking-wider text-stone-500">Vipps</div>
            <div className="font-mono text-xs break-all bg-stone-100 p-3 rounded">{vippsQr.payload}</div>
            <div className="text-xs text-stone-500">Ref: {vippsQr.ref}</div>
            <div className="flex gap-2">
              <button
                onClick={() => { setVippsQr(null); charge(); }}
                className="flex-1 px-3 py-2 rounded bg-emerald-600 text-white text-sm"
                data-testid="button-vipps-confirm"
              >Bekreft betaling</button>
              <button onClick={() => setVippsQr(null)} className="px-3 py-2 rounded bg-stone-200 text-sm" data-testid="button-vipps-cancel">
                Avbryt
              </button>
            </div>
          </div>
        </div>
      )}

      {receiptModal && (
        <ReceiptModal
          tx={receiptModal.tx}
          text={receiptModal.text}
          terminal={terminal}
          token={token}
          onClose={() => setReceiptModal(null)}
        />
      )}
    </div>
  );
}

function ReceiptModal({ tx, text, terminal, token, onClose }: {
  tx: SoldTx; text: string; terminal: TerminalInfo; token: string; onClose: () => void;
}) {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function send() {
    setErr(null);
    try {
      const r = await api<{ email?: string; sms?: string }>(
        "/api/pos/public/receipt",
        {
          method: "POST",
          body: JSON.stringify({
            transactionId: tx.id,
            email: email || undefined,
            phone: phone || undefined,
          }),
        },
        token,
      );
      const parts: string[] = [];
      if (r.email) parts.push(`E-post: ${r.email}`);
      if (r.sms) parts.push(`SMS: ${r.sms}`);
      setSent(parts.join(" · ") || "Sendt");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function bluetooth() {
    setErr(null);
    try { await printViaBluetooth(text); setSent("Skrevet ut (Bluetooth)"); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50" data-testid="modal-receipt">
      <div className="bg-stone-900 border border-stone-800 rounded-lg max-w-md w-full p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-xs uppercase tracking-wider text-stone-500">Kvittering</div>
          <button onClick={onClose} className="text-stone-500 px-2" data-testid="button-receipt-close">×</button>
        </div>
        <pre className="font-mono text-[11px] bg-stone-950 p-3 rounded max-h-60 overflow-auto whitespace-pre-wrap" data-testid="text-receipt-preview">
          {text || `Kvittering #${tx.id.slice(0, 8)}\n${formatKr(tx.amountOre, tx.currency)}`}
        </pre>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => printViaWindow(text || `Kvittering #${tx.id.slice(0, 8)}\n${formatKr(tx.amountOre, tx.currency)}`, `Kvittering ${terminal.name}`)}
            className="px-3 py-2 rounded bg-stone-800 text-sm"
            data-testid="button-print-window"
          >Skriv ut</button>
          <button onClick={bluetooth} className="px-3 py-2 rounded bg-stone-800 text-sm" data-testid="button-print-bluetooth">
            Bluetooth-skriver
          </button>
        </div>
        <div className="space-y-2">
          <input
            placeholder="kunde@epost.no" type="email"
            value={email} onChange={(e) => setEmail(e.target.value)}
            className="w-full px-2 py-2 rounded bg-stone-800 border border-stone-700 text-sm"
            data-testid="input-receipt-email"
          />
          <input
            placeholder="+47…" type="tel"
            value={phone} onChange={(e) => setPhone(e.target.value)}
            className="w-full px-2 py-2 rounded bg-stone-800 border border-stone-700 text-sm"
            data-testid="input-receipt-phone"
          />
          <button
            onClick={send} disabled={!email && !phone}
            className="w-full px-3 py-2 rounded bg-amber-500 text-stone-950 font-medium text-sm disabled:opacity-40"
            data-testid="button-receipt-send"
          >Send kvittering</button>
        </div>
        {sent && <div className="text-xs text-emerald-400" data-testid="text-receipt-sent">{sent}</div>}
        {err && <div className="text-xs text-rose-400" data-testid="text-receipt-error">{err}</div>}
      </div>
    </div>
  );
}

export default function PosPwa() {
  const [token, setToken] = useState<string | null>(null);
  const [terminal, setTerminal] = useState<TerminalInfo | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Boot: les token fra localStorage og verifiser den.
  useEffect(() => {
    registerSw();
    const t = localStorage.getItem(TOKEN_KEY);
    const stored = localStorage.getItem(TERMINAL_KEY);
    if (!t || !stored) { setLoading(false); return; }
    setToken(t);
    try { setTerminal(JSON.parse(stored) as TerminalInfo); } catch { /* corrupt */ }
    api<{ terminal: TerminalInfo }>("/api/pos/public/me", {}, t)
      .then((r) => {
        setTerminal(r.terminal);
        localStorage.setItem(TERMINAL_KEY, JSON.stringify(r.terminal));
        const last = Number(sessionStorage.getItem(UNLOCK_KEY) ?? 0);
        if (Date.now() - last < IDLE_TIMEOUT_MS) setUnlocked(true);
      })
      .catch((e) => {
        setBootError(e instanceof Error ? e.message : String(e));
        // 401 → token er invalidert, krev re-pairing.
        if (String(e).includes("401") || String(e).toLowerCase().includes("ugyldig")) {
          localStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem(TERMINAL_KEY);
          setToken(null);
          setTerminal(null);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  function onPaired(t: string, term: TerminalInfo) {
    localStorage.setItem(TOKEN_KEY, t);
    localStorage.setItem(TERMINAL_KEY, JSON.stringify(term));
    sessionStorage.setItem(UNLOCK_KEY, String(Date.now()));
    setToken(t);
    setTerminal(term);
    setUnlocked(true);
  }

  function forget() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TERMINAL_KEY);
    sessionStorage.removeItem(UNLOCK_KEY);
    setToken(null); setTerminal(null); setUnlocked(false);
  }

  function lock() {
    sessionStorage.removeItem(UNLOCK_KEY);
    setUnlocked(false);
  }

  if (loading) {
    return <div className="fixed inset-0 bg-stone-950 text-stone-500 flex items-center justify-center text-sm">Laster…</div>;
  }
  if (!token || !terminal) {
    return (
      <>
        <PairingScreen onPaired={onPaired} />
        {bootError && <div className="fixed bottom-2 left-2 text-[10px] text-rose-400">{bootError}</div>}
      </>
    );
  }
  if (!unlocked) {
    return <PinLockScreen token={token} onUnlocked={() => setUnlocked(true)} onForget={forget} />;
  }
  return <PosScreen token={token} terminal={terminal} onLogout={lock} />;
}
