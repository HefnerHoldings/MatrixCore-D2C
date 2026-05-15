// Task #2495 — Kiosk-modus PWA på `/kiosk`.
//
// Skiller seg fra `/pos` (PosPwa) ved:
//   - Fullskjerm tvinges ved aktivering — ingen admin-shell, ingen toolbar.
//   - Auto-reset av handlekurv etter 60s inaktivitet (kunde-vennlig
//     selvbetjening — ingen rester etter forrige kunde).
//   - Barcode-scan via WebRTC + BarcodeDetector (Chrome/Edge/Android). Samme
//     ZXing-kompatible formater som `/pos`. Manuell EAN-input alltid synlig
//     som fallback når kameraet er utilgjengelig eller browseren mangler
//     BarcodeDetector.
//   - Betaling: Stripe Terminal-trigger ved "Betal" — vi registrerer
//     transaksjonen mot åpent skift via `/api/pos/public/transactions`.
//
// Auth: gjenbruker den eksisterende POS-pairing-kontrakten
// (`POST /api/admin/pos/terminals/pair` med `{ pairingToken, pin }`). Etter
// pairing åpnes (eller gjenbrukes) et skift via `/api/pos/public/shifts/open`
// så `shiftId` er tilgjengelig før første salg. Terminalen må være
// registrert med `kind = "kiosk"` i admin (`/admin/nettbutikk/pos`).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const TOKEN_KEY = "matrixcore.kiosk.authToken";
const TERMINAL_KEY = "matrixcore.kiosk.terminal";
const RESET_TIMEOUT_MS = 60_000;

interface TerminalInfo { id: string; name: string; location: string | null; tenantId: string }
interface OpenShift { id: string; openedAt: string; openingCashOre: number }
interface CartLine { sku: string; name: string; priceOre: number; qty: number }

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

async function requestFullscreen() {
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void>;
  };
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" } as FullscreenOptions);
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
  } catch {
    /* user må interagere — vi prøver igjen ved første tap */
  }
}

function newClientUuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `kiosk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function KioskPwa() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [terminal, setTerminal] = useState<TerminalInfo | null>(() => {
    try { const raw = localStorage.getItem(TERMINAL_KEY); return raw ? JSON.parse(raw) as TerminalInfo : null; } catch { return null; }
  });
  const [pairToken, setPairToken] = useState("");
  const [pin, setPin] = useState("");
  const [pairing, setPairing] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);

  const [shift, setShift] = useState<OpenShift | null>(null);
  const [shiftError, setShiftError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [manualEan, setManualEan] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [paymentStep, setPaymentStep] = useState<"idle" | "connecting" | "awaiting_card" | "approved" | "declined">("idle");
  // Pending-tx holder en immutable snapshot av betalingen som ble
  // initiert. Lines/amount fryses ved `checkout()` så cart-mutasjoner
  // (eller en inactivity-reset) ikke kan endre hva som persisteres.
  const pendingTxRef = useRef<{
    clientUuid: string;
    amountOre: number;
    paymentIntentId: string;
    lines: Array<{ sku: string; name: string; priceOre: number; qty: number }>;
    currency: string;
    shiftId: string;
  } | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanStreamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  // ---- Pairing fra `?token=` i URL ----------------------------------
  useEffect(() => {
    if (token) return;
    const url = new URL(window.location.href);
    const t = url.searchParams.get("token");
    if (t) {
      setPairToken(t);
      url.searchParams.delete("token");
      window.history.replaceState({}, "", url.toString());
    }
  }, [token]);

  const pair = useCallback(async () => {
    setPairError(null);
    if (!pairToken.trim()) return;
    if (!/^\d{4,8}$/.test(pin)) {
      setPairError("Sett en service-PIN på 4–8 sifre (brukes til admin-overlay senere).");
      return;
    }
    setPairing(true);
    try {
      const r = await api<{ ok: true; terminalId: string; name: string; tenantId: string; authToken: string }>(
        "/api/admin/pos/terminals/pair",
        { method: "POST", body: JSON.stringify({ pairingToken: pairToken.trim(), pin }) },
      );
      const t: TerminalInfo = { id: r.terminalId, name: r.name, location: null, tenantId: r.tenantId };
      localStorage.setItem(TOKEN_KEY, r.authToken);
      localStorage.setItem(TERMINAL_KEY, JSON.stringify(t));
      setToken(r.authToken);
      setTerminal(t);
      setPairToken("");
      setPin("");
      requestFullscreen();
    } catch (e) {
      setPairError((e as Error).message);
    } finally {
      setPairing(false);
    }
  }, [pairToken, pin]);

  // ---- Etter pairing: hent åpent skift, eller åpne ett ---------------
  useEffect(() => {
    if (!token || shift) return;
    let cancelled = false;
    (async () => {
      try {
        const me = await api<{ terminal: TerminalInfo; openShift: OpenShift | null }>(
          "/api/pos/public/me", {}, token,
        );
        if (cancelled) return;
        if (me.terminal) {
          setTerminal((prev) => prev ?? me.terminal);
          localStorage.setItem(TERMINAL_KEY, JSON.stringify(me.terminal));
        }
        if (me.openShift) { setShift(me.openShift); return; }
        const opened = await api<{ shift: OpenShift }>(
          "/api/pos/public/shifts/open",
          { method: "POST", body: JSON.stringify({ openingCashOre: 0 }) },
          token,
        );
        if (!cancelled) setShift(opened.shift);
      } catch (e) {
        if (cancelled) return;
        // 401 → token er invalidert; tving re-pairing.
        if (/401|HTTP 401/.test((e as Error).message)) {
          localStorage.removeItem(TOKEN_KEY);
          setToken(null);
          return;
        }
        setShiftError((e as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [token, shift]);

  // ---- Auto-reset etter 60s inaktivitet -----------------------------
  // Kunde-fokusert kiosk: når noen forlater terminalen mister vi handle-
  // kurv-context for å unngå at neste kunde betaler for forrige sin vare.
  // Best-effort cancel av åpen PaymentIntent når kiosken nullstilles
  // mens vi venter på kort. Selv hvis kallet feiler stopper vi polling
  // lokalt, så server-laget vil uansett ikke ha noe `succeeded`-svar
  // å persistere mot.
  const cancelPendingPaymentIntent = useCallback((paymentIntentId: string) => {
    if (!token) return;
    fetch(`/api/pos/public/stripe/payment-intents/${encodeURIComponent(paymentIntentId)}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      keepalive: true,
    }).catch(() => { /* best-effort */ });
  }, [token]);

  const resetSession = useCallback(() => {
    // Hard cancel av evt. pågående betaling før vi tømmer UI: stopp
    // polling, void PaymentIntent server-side, og null ut snapshoten.
    // Uten dette kunne et sent `succeeded`-svar fra Stripe persistert
    // en transaksjon etter at kunden var borte fra kiosken.
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const pending = pendingTxRef.current;
    if (pending) cancelPendingPaymentIntent(pending.paymentIntentId);
    pendingTxRef.current = null;
    setCart([]);
    setPaymentStep("idle");
    setScanError(null);
    setManualEan("");
    setMsg(null);
  }, [cancelPendingPaymentIntent]);

  const armIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      resetSession();
      setMsg("Terminalen ble nullstilt etter 60s inaktivitet.");
    }, RESET_TIMEOUT_MS);
  }, [resetSession]);

  useEffect(() => {
    if (!token) return;
    const events: Array<keyof DocumentEventMap> = ["pointerdown", "keydown", "touchstart"];
    const handler = () => armIdleTimer();
    events.forEach((e) => document.addEventListener(e, handler, { passive: true }));
    armIdleTimer();
    return () => {
      events.forEach((e) => document.removeEventListener(e, handler));
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    };
  }, [token, armIdleTimer]);

  // ---- Barcode-scan -------------------------------------------------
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
    setScanError(null);
    try {
      const r = await fetch(`/api/pos/public/products/lookup?barcode=${encodeURIComponent(raw)}`, {
        headers: { Authorization: `Bearer ${token ?? ""}` },
      });
      if (r.ok) {
        const j = await r.json() as { product?: { id?: string; name?: string }; priceOre?: number };
        if (j.product?.name && typeof j.priceOre === "number") {
          setCart((prev) => {
            const idx = prev.findIndex((l) => l.sku === raw);
            if (idx >= 0) {
              const copy = prev.slice();
              copy[idx] = { ...copy[idx], qty: copy[idx].qty + 1 };
              return copy;
            }
            return [...prev, { sku: raw, name: j.product!.name!, priceOre: j.priceOre!, qty: 1 }];
          });
          return;
        }
      }
      setScanError(`Fant ikke produkt for ${raw}`);
    } catch (e) {
      setScanError(`Søk feilet: ${(e as Error).message}`);
    }
  }, [token]);

  const startBarcodeScan = useCallback(async () => {
    setScanError(null);
    const Detector = (typeof window !== "undefined"
      ? (window as unknown as { BarcodeDetector?: { new (opts?: { formats?: string[] }): { detect(s: CanvasImageSource): Promise<Array<{ rawValue: string }>> } } }).BarcodeDetector
      : undefined);
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError("Kamera støttes ikke. Bruk «Tast EAN»-feltet eller HID-skanner.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      scanStreamRef.current = stream;
      setScanning(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      if (!Detector) {
        setScanError("Live-scan krever Chrome/Edge — bruk «Tast EAN»-feltet eller HID-skanner i mellomtiden.");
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
        } catch { /* skip frame */ }
        scanLoopRef.current = requestAnimationFrame(tick);
      };
      scanLoopRef.current = requestAnimationFrame(tick);
    } catch (e) {
      setScanError(`Kunne ikke åpne kamera: ${(e as Error).message}`);
      stopBarcodeScan();
    }
  }, [lookupBarcode, stopBarcodeScan]);

  useEffect(() => () => stopBarcodeScan(), [stopBarcodeScan]);

  const submitManualEan = useCallback(async () => {
    const value = manualEan.trim();
    if (!value) return;
    setManualEan("");
    await lookupBarcode(value);
  }, [manualEan, lookupBarcode]);

  const totalOre = useMemo(() => cart.reduce((s, l) => s + l.priceOre * l.qty, 0), [cart]);

  // ---- Stripe Terminal-betaling -------------------------------------
  // Server-mediated PaymentIntent-flyt:
  //
  //   1. `checkout()` ber serveren opprette en `card_present`-PaymentIntent
  //      via `POST /api/pos/public/stripe/payment-intents`. Terminal-SDK-en
  //      (`@stripe/terminal-js`) skal lazy-lastes her og kjøre
  //      `terminal.collectPaymentMethod(clientSecret)` +
  //      `processPayment(...)` mot leseren. Inntil SDK-laget er ferdig
  //      lastet polles status fra `/stripe/payment-intents/:id` slik at
  //      flyten fortsatt fungerer end-to-end så snart en BBPOS/WisePOS
  //      faktisk gjennomfører betalingen.
  //   2. Når status === "succeeded" poster vi `/transactions` med
  //      `stripePaymentIntentId`. Serveren henter PaymentIntent på nytt
  //      fra Stripe og avviser med 402 hvis status ikke er "succeeded"
  //      eller beløp/valuta avviker. Dvs. UI-en kan ALDRI markere et salg
  //      som betalt uten reell kort-godkjenning.
  //   3. `cancelCharge()` forkaster lokal pending-tx; PaymentIntent-en
  //      forblir åpen på Stripe (auto-utløp etter 24t) og ingen tx
  //      registreres lokalt.
  // Bruker pending-snapshoten — ALDRI live `cart` — slik at en cart-
  // mutasjon eller reset mellom checkout og success ikke endrer
  // hverken beløp eller linjer som persisteres.
  const persistTransaction = useCallback(async (pending: NonNullable<typeof pendingTxRef.current>) => {
    if (!token) return;
    await api(
      "/api/pos/public/transactions",
      {
        method: "POST",
        body: JSON.stringify({
          shiftId: pending.shiftId,
          clientUuid: pending.clientUuid,
          paymentMethod: "stripe_terminal",
          amountOre: pending.amountOre,
          currency: pending.currency,
          stripePaymentIntentId: pending.paymentIntentId,
          lines: pending.lines,
          metadata: { source: "kiosk" },
        }),
      },
      token,
    );
  }, [token]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  // Maks 90s (45 ticks à 2s) før vi gir opp og markerer declined.
  // Stripe Terminal bruker `requires_payment_method` mellom forsøk —
  // vi avslutter umiddelbart ved `canceled` og etter timeout for
  // "no card presented".
  const startPolling = useCallback((paymentIntentId: string) => {
    stopPolling();
    let attempts = 0;
    const MAX_ATTEMPTS = 45;
    pollTimerRef.current = window.setInterval(async () => {
      attempts += 1;
      const pending = pendingTxRef.current;
      if (!pending || pending.paymentIntentId !== paymentIntentId) { stopPolling(); return; }
      try {
        const r = await api<{ id: string; status: string }>(
          `/api/pos/public/stripe/payment-intents/${encodeURIComponent(paymentIntentId)}`,
          {},
          token,
        );
        if (r.status === "succeeded") {
          stopPolling();
          try {
            await persistTransaction(pending);
            pendingTxRef.current = null;
            setPaymentStep("approved");
            setMsg(`Betaling godkjent: ${formatKr(pending.amountOre)}`);
            window.setTimeout(() => { resetSession(); }, 5_000);
          } catch (e) {
            setPaymentStep("declined");
            setMsg(`Kortet ble godkjent på Stripe, men registrering feilet: ${(e as Error).message}`);
          }
          return;
        }
        // Endelige feilstatuser fra Stripe — avslutt umiddelbart.
        if (r.status === "canceled" || r.status === "requires_capture") {
          stopPolling();
          pendingTxRef.current = null;
          setPaymentStep("declined");
          setMsg(`Betaling ikke fullført (status: ${r.status}).`);
          return;
        }
        // requires_payment_method / requires_confirmation / processing —
        // venter på at terminalen presenterer/behandler kort. Time out
        // etter 90s for å unngå at UI henger fast.
        if (attempts >= MAX_ATTEMPTS) {
          stopPolling();
          pendingTxRef.current = null;
          setPaymentStep("declined");
          setMsg("Tidsavbrudd — terminalen registrerte ingen betaling. Prøv igjen.");
        }
      } catch {
        /* nettverk-glitch — prøv igjen neste tick */
        if (attempts >= MAX_ATTEMPTS) {
          stopPolling();
          pendingTxRef.current = null;
          setPaymentStep("declined");
          setMsg("Tidsavbrudd ved status-sjekk. Prøv igjen.");
        }
      }
    }, 2_000);
  }, [token, persistTransaction, resetSession, stopPolling]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const checkout = useCallback(async () => {
    if (!cart.length || !token) return;
    if (!shift) { setMsg("Skiftet er ikke åpent ennå — vent et øyeblikk."); return; }
    setBusy(true);
    setPaymentStep("connecting");
    setMsg(null);
    try {
      // 1) Opprett PaymentIntent (card_present, automatic capture).
      const intent = await api<{ id: string; clientSecret: string; status: string }>(
        "/api/pos/public/stripe/payment-intents",
        { method: "POST", body: JSON.stringify({ amountOre: totalOre, currency: "NOK" }) },
        token,
      );
      pendingTxRef.current = {
        clientUuid: newClientUuid(),
        amountOre: totalOre,
        paymentIntentId: intent.id,
        currency: "NOK",
        shiftId: shift.id,
        // Frys linje-snapshoten — kopier slik at senere cart-mutasjoner
        // ikke endrer det vi persisterer.
        lines: cart.map((l) => ({ sku: l.sku, name: l.name, priceOre: l.priceOre, qty: l.qty })),
      };
      setPaymentStep("awaiting_card");
      setMsg("Hold kort/telefon mot terminalen — venter på godkjenning.");
      // 2) Forsøk å drive Stripe Terminal SDK direkte. Hvis SDK-en eller
      //    en leser ikke er tilgjengelig (f.eks. kiosk uten BBPOS) faller
      //    vi tilbake til ren polling — serveren krever uansett at
      //    PaymentIntent har status "succeeded" før transaksjonen
      //    registreres, så manuelle terminaler kan kjøre kortet selv.
      void runStripeTerminal(intent.clientSecret);
      // 3) Polling overvåker PaymentIntent-status uavhengig av SDK-flyten.
      startPolling(intent.id);
    } catch (e) {
      setPaymentStep("declined");
      pendingTxRef.current = null;
      setMsg(`Stripe Terminal-feil: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [cart, totalOre, token, shift, startPolling]);

  // Lazy-loadet Stripe Terminal-SDK. Holdes i ref slik at samme reader
  // gjenbrukes mellom betalinger. Dynamisk import gjør at admin-bundle
  // ikke trekker inn @stripe/terminal-js.
  const stripeTerminalRef = useRef<unknown>(null);
  const runStripeTerminal = useCallback(async (clientSecret: string) => {
    try {
      const mod = await import("@stripe/terminal-js");
      type Terminal = {
        discoverReaders: (cfg: { simulated?: boolean }) => Promise<{ discoveredReaders?: unknown[]; error?: { message?: string } }>;
        connectReader: (reader: unknown) => Promise<{ reader?: unknown; error?: { message?: string } }>;
        collectPaymentMethod: (cs: string) => Promise<{ paymentIntent?: unknown; error?: { message?: string } }>;
        processPayment: (pi: unknown) => Promise<{ paymentIntent?: unknown; error?: { message?: string } }>;
      };
      let terminal = stripeTerminalRef.current as Terminal | null;
      if (!terminal) {
        const created = await (mod as unknown as { loadStripeTerminal: () => Promise<{ create: (opts: { onFetchConnectionToken: () => Promise<string>; onUnexpectedReaderDisconnect: () => void }) => Terminal } | null> }).loadStripeTerminal();
        if (!created) return;
        terminal = created.create({
          onFetchConnectionToken: async () => {
            const r = await api<{ secret: string }>("/api/pos/public/stripe/connection-token", { method: "POST" }, token);
            return r.secret;
          },
          onUnexpectedReaderDisconnect: () => { /* polling fanger opp via PaymentIntent-status */ },
        });
        stripeTerminalRef.current = terminal;
      }
      const discover = await terminal.discoverReaders({ simulated: false });
      const reader = discover.discoveredReaders?.[0];
      if (!reader) return;
      await terminal.connectReader(reader);
      const collect = await terminal.collectPaymentMethod(clientSecret);
      if (collect.error || !collect.paymentIntent) return;
      await terminal.processPayment(collect.paymentIntent);
      // Polling persisterer transaksjonen når status === "succeeded".
    } catch {
      /* SDK ikke tilgjengelig eller leser ikke koblet — polling tar over */
    }
  }, [token]);

  const cancelCharge = useCallback(() => {
    stopPolling();
    const pending = pendingTxRef.current;
    if (pending) cancelPendingPaymentIntent(pending.paymentIntentId);
    pendingTxRef.current = null;
    setPaymentStep("idle");
    setMsg("Betaling avbrutt — ingen kort er belastet.");
  }, [stopPolling, cancelPendingPaymentIntent]);

  // ---- Render -------------------------------------------------------
  if (!token) {
    return (
      <div className="min-h-screen bg-stone-950 text-stone-100 flex items-center justify-center p-8">
        <div className="max-w-md w-full bg-stone-900 border border-stone-800 rounded-xl p-8 space-y-4" data-testid="container-kiosk-pair">
          <h1 className="text-2xl font-semibold">Kiosk-modus</h1>
          <p className="text-stone-400 text-sm">
            Lim inn pairing-token fra admin (Salgskanaler → POS → Ny terminal av type «Kiosk»)
            og sett en service-PIN som ansatte bruker for å åpne admin-overlay.
          </p>
          <input
            value={pairToken}
            onChange={(e) => setPairToken(e.target.value)}
            placeholder="Pairing-token"
            className="w-full px-3 py-2 bg-stone-800 border border-stone-700 rounded text-stone-100"
            data-testid="input-pairing-token"
          />
          <input
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Service-PIN (4–8 sifre)"
            type="password"
            inputMode="numeric"
            pattern="\d*"
            maxLength={8}
            className="w-full px-3 py-2 bg-stone-800 border border-stone-700 rounded text-stone-100"
            data-testid="input-service-pin"
          />
          <button
            onClick={pair}
            disabled={pairing || !pairToken.trim() || !pin}
            className="w-full py-2 rounded bg-amber-600 hover:bg-amber-700 disabled:opacity-50 font-medium"
            data-testid="button-pair-kiosk"
          >
            {pairing ? "Parer …" : "Aktiver kiosk"}
          </button>
          {pairError && <div className="text-rose-400 text-sm" data-testid="text-pair-error">{pairError}</div>}
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-stone-50 text-stone-900 flex flex-col"
      onClick={() => { if (!document.fullscreenElement) requestFullscreen(); }}
      data-testid="container-kiosk-shell"
    >
      <header className="bg-stone-900 text-stone-100 px-8 py-4 flex items-center justify-between">
        <div>
          <div className="text-xs uppercase tracking-widest text-stone-400">Selvbetjening</div>
          <div className="text-xl font-semibold" data-testid="text-kiosk-terminal">{terminal?.name ?? "Kiosk"}</div>
        </div>
        <div className="text-sm text-stone-400" data-testid="text-shift-status">
          {shift ? `Skift åpent ${new Date(shift.openedAt).toLocaleTimeString("nb-NO")}` : shiftError ? `Skift-feil: ${shiftError}` : "Åpner skift …"}
        </div>
      </header>

      <main className="flex-1 grid grid-cols-12 gap-6 p-8">
        <section className="col-span-7 bg-white rounded-xl border border-stone-200 p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Skann produkt</h2>
            <button
              onClick={scanning ? stopBarcodeScan : startBarcodeScan}
              className="px-4 py-2 rounded bg-amber-600 text-white hover:bg-amber-700"
              data-testid="button-toggle-scan"
            >
              {scanning ? "Stopp skanning" : "Start skanning"}
            </button>
          </div>
          <div className="relative bg-stone-900 rounded-lg overflow-hidden flex-1 min-h-[280px] flex items-center justify-center">
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline data-testid="video-scanner" />
            {!scanning && (
              <div className="absolute inset-0 flex items-center justify-center text-stone-400 text-sm text-center px-6">
                Trykk «Start skanning» og hold strekkoden mot kameraet, eller tast EAN under.
              </div>
            )}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              value={manualEan}
              onChange={(e) => setManualEan(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") submitManualEan(); }}
              placeholder="Tast EAN / SKU"
              inputMode="numeric"
              className="flex-1 px-3 py-2 border border-stone-300 rounded text-sm"
              data-testid="input-manual-ean"
            />
            <button
              onClick={submitManualEan}
              disabled={!manualEan.trim()}
              className="px-4 py-2 rounded bg-stone-800 text-white text-sm disabled:opacity-40"
              data-testid="button-submit-ean"
            >
              Legg til
            </button>
          </div>
          {scanError && <div className="text-rose-600 text-sm mt-3" data-testid="text-scan-error">{scanError}</div>}
        </section>

        <section className="col-span-5 bg-white rounded-xl border border-stone-200 p-6 flex flex-col">
          <h2 className="text-lg font-semibold mb-4">Handlekurv</h2>
          <div className="flex-1 overflow-y-auto space-y-2" data-testid="list-cart">
            {cart.length === 0 ? (
              <div className="text-stone-400 text-sm">Ingen varer skannet ennå.</div>
            ) : cart.map((l) => (
              <div key={l.sku} className="flex justify-between items-center py-2 border-b border-stone-100" data-testid={`row-cart-${l.sku}`}>
                <div>
                  <div className="font-medium text-sm">{l.name}</div>
                  <div className="text-xs text-stone-500">{l.sku} × {l.qty}</div>
                </div>
                <div className="text-sm font-semibold">{formatKr(l.priceOre * l.qty)}</div>
              </div>
            ))}
          </div>
          <div className="border-t border-stone-200 pt-4 mt-4 space-y-3">
            <div className="flex justify-between text-lg font-semibold">
              <span>Totalt</span>
              <span data-testid="text-cart-total">{formatKr(totalOre)}</span>
            </div>
            {paymentStep === "awaiting_card" ? (
              <div className="space-y-2">
                <div
                  className="w-full py-4 rounded-lg bg-amber-100 text-amber-900 text-center text-lg font-semibold"
                  data-testid="status-awaiting-terminal"
                >
                  Venter på terminal …
                </div>
                <button
                  onClick={cancelCharge}
                  disabled={busy}
                  className="w-full py-2 rounded text-rose-600 hover:text-rose-700 text-sm"
                  data-testid="button-cancel-charge"
                >
                  Avbryt — ikke registrer betaling
                </button>
              </div>
            ) : (
              <>
                <button
                  onClick={checkout}
                  disabled={busy || cart.length === 0 || !shift || paymentStep === "approved"}
                  className="w-full py-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-lg font-semibold disabled:opacity-40"
                  data-testid="button-checkout"
                >
                  {paymentStep === "connecting" ? "Kobler til terminal …" : `Betal ${formatKr(totalOre)}`}
                </button>
                {cart.length > 0 && paymentStep === "idle" && (
                  <button
                    onClick={resetSession}
                    className="w-full py-2 rounded text-stone-500 hover:text-stone-700 text-sm"
                    data-testid="button-cancel"
                  >
                    Avbryt
                  </button>
                )}
              </>
            )}
            {msg && (
              <div
                className={`text-sm ${paymentStep === "approved" ? "text-emerald-700" : paymentStep === "declined" ? "text-rose-600" : "text-stone-500"}`}
                data-testid="text-checkout-msg"
              >
                {msg}
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="px-8 py-3 text-xs text-stone-400 text-center border-t border-stone-200">
        MatrixCORE Kiosk · auto-nullstiller etter 60s inaktivitet · Stripe Terminal-betaling
      </footer>
    </div>
  );
}
