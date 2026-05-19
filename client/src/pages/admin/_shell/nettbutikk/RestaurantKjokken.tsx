// Task #2790 — Kjøkken-skjerm med forhåndsbestilte retter pr ankomst-tid.
//
// Lister alle aktive kjøkken-ordrer for valgt dag, gruppert pr ankomst-tid
// med status-progresjon. Sidepanel med aggregert mengde pr rett (mise en
// place). Auto-refresh via WS `/ws/restaurant-kitchen` + lyd-varsel når
// nye ordrer kommer inn.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("restaurant-kjokken");

type Status = "venter" | "i_gang" | "klar" | "servert";

interface KitchenItem {
  name: string;
  category?: string | null;
  quantity: number;
  note?: string | null;
}

interface KitchenOrder {
  id: string;
  tableLabel: string;
  guests: number;
  arrivalAt: string;
  status: Status;
  items: KitchenItem[];
  notes: string | null;
  bookingId: string | null;
}

const STATUS_META: Record<Status, { txt: string; bg: string; tone: string }> = {
  venter: { txt: "Venter", bg: "#64748b", tone: "border-slate-400" },
  i_gang: { txt: "I gang", bg: "#f59e0b", tone: "border-amber-400" },
  klar: { txt: "Klar til servering", bg: "#16a34a", tone: "border-green-500" },
  servert: { txt: "Servert", bg: "#94a3b8", tone: "border-slate-300" },
};

const NEXT_STATUS: Record<Status, Status> = {
  venter: "i_gang",
  i_gang: "klar",
  klar: "servert",
  servert: "servert",
};

function hhmm(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
}

// Lyd-varsel — en kort beep via WebAudio. Krever at brukeren har klikket
// på siden minst én gang (browser autoplay-policy).
function playBeep(): void {
  try {
    const Ctx =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    setTimeout(() => { void ctx.close(); }, 600);
  } catch {
    /* noop */
  }
}

export default function RestaurantKjokken() {
  const { toast } = useToast();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [soundOn, setSoundOn] = useState(true);
  const [wsState, setWsState] = useState<"connecting" | "live" | "offline">("connecting");
  const [hideServed, setHideServed] = useState(true);
  const [lastUpdate, setLastUpdate] = useState<number>(Date.now());
  const seenIds = useRef<Set<string>>(new Set());
  const soundOnRef = useRef(soundOn);
  useEffect(() => { soundOnRef.current = soundOn; }, [soundOn]);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/restaurant/kitchen?date=${date}`, { credentials: "include" });
      const j = await r.json();
      const list: KitchenOrder[] = j.orders ?? [];
      setOrders(list);
      const initial = seenIds.current.size === 0;
      for (const o of list) seenIds.current.add(o.id);
      if (initial) void initial; // første last — ingen lyd
      setLastUpdate(Date.now());
    } catch (err) {
      toast({ title: "Kunne ikke laste", description: String(err), variant: "destructive" });
    }
  }, [date, toast]);

  useEffect(() => {
    seenIds.current = new Set();
    void load();
  }, [load]);

  // Auto-refresh hvert 20. sekund som backup hvis WS faller ut.
  useEffect(() => {
    const t = setInterval(() => { void load(); }, 20_000);
    return () => clearInterval(t);
  }, [load]);

  // WebSocket-realtime.
  useEffect(() => {
    let ws: WebSocket | null = null;
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      try {
        const proto = window.location.protocol === "https:" ? "wss" : "ws";
        ws = new WebSocket(`${proto}://${window.location.host}/ws/restaurant-kitchen`);
        setWsState("connecting");
        ws.onopen = () => setWsState("live");
        ws.onclose = () => {
          setWsState("offline");
          if (!cancelled) {
            reconnectTimer = setTimeout(connect, 3000);
          }
        };
        ws.onerror = () => { setWsState("offline"); };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data ?? ""));
            if (msg?.type !== "kitchen.event") return;
            const event = msg.event as { kind: string; orderId: string };
            // Etter alle event-typer: reload dagens liste (enkel og trygg).
            void (async () => {
              const r = await fetch(`/api/admin/restaurant/kitchen?date=${date}`, { credentials: "include" });
              const j = await r.json();
              const list: KitchenOrder[] = j.orders ?? [];
              if (event.kind === "kitchen.order.created" && !seenIds.current.has(event.orderId)) {
                if (soundOnRef.current) playBeep();
              }
              for (const o of list) seenIds.current.add(o.id);
              setOrders(list);
              setLastUpdate(Date.now());
            })();
          } catch {
            /* noop */
          }
        };
      } catch {
        setWsState("offline");
        if (!cancelled) reconnectTimer = setTimeout(connect, 3000);
      }
    };
    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) try { ws.close(); } catch { /* noop */ }
    };
  }, [date]);

  const advance = useCallback(
    async (o: KitchenOrder, status?: Status) => {
      const next = status ?? NEXT_STATUS[o.status];
      try {
        const r = await fetch(`/api/admin/restaurant/kitchen/${o.id}/status`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: next }),
        });
        if (!r.ok) throw new Error(await r.text());
        // Optimistisk oppdatering — WS-broadcast oppdaterer alle skjermer.
        setOrders((prev) => prev.map((p) => (p.id === o.id ? { ...p, status: next } : p)));
      } catch (err) {
        toast({ title: "Kunne ikke oppdatere", description: String(err), variant: "destructive" });
      }
    },
    [toast],
  );

  const seed = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/restaurant/kitchen/seed-demo", {
        method: "POST",
        credentials: "include",
      });
      const j = await r.json();
      toast({ title: "Demo-data lagt inn", description: `${j.inserted ?? 0} ordrer opprettet` });
      void load();
    } catch (err) {
      toast({ title: "Kunne ikke seede", description: String(err), variant: "destructive" });
    }
  }, [load, toast]);

  const visible = useMemo(
    () => (hideServed ? orders.filter((o) => o.status !== "servert") : orders),
    [orders, hideServed],
  );

  const groups = useMemo(() => {
    const m = new Map<string, KitchenOrder[]>();
    for (const o of visible) {
      const k = hhmm(o.arrivalAt);
      const arr = m.get(k) ?? [];
      arr.push(o);
      m.set(k, arr);
    }
    return Array.from(m.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [visible]);

  const mise = useMemo(() => {
    const agg = new Map<string, { name: string; category: string; quantity: number }>();
    for (const o of orders) {
      if (o.status === "servert") continue;
      for (const it of o.items) {
        const key = `${it.category ?? ""}::${it.name}`;
        const prev = agg.get(key);
        if (prev) prev.quantity += it.quantity;
        else agg.set(key, { name: it.name, category: it.category ?? "", quantity: it.quantity });
      }
    }
    return Array.from(agg.values()).sort((a, b) => b.quantity - a.quantity);
  }, [orders]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { venter: 0, i_gang: 0, klar: 0, servert: 0 };
    for (const o of orders) c[o.status] += 1;
    return c;
  }, [orders]);

  return (
    <NerveShell
      activeHub="nettbutikk"
      activeNavId="restaurant-kjokken"
      pageTitle="Kjøkken-skjerm"
      nav={nav}
      accent={accent}
    >
      <Card className="p-4 mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs opacity-70 mb-1">Dato</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="bg-transparent border rounded px-2 py-1"
              data-testid="input-date"
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={soundOn}
              onChange={(e) => setSoundOn(e.target.checked)}
              data-testid="toggle-sound"
            />
            Lyd-varsel ved nye ordrer
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={hideServed}
              onChange={(e) => setHideServed(e.target.checked)}
              data-testid="toggle-hide-served"
            />
            Skjul serverte
          </label>
          <button
            onClick={load}
            className="px-3 py-1 border rounded text-xs"
            data-testid="button-refresh"
          >
            Oppdater nå
          </button>
          <button
            onClick={seed}
            className="px-3 py-1 border border-amber-500/50 text-amber-300 rounded text-xs"
            data-testid="button-seed-demo"
          >
            Legg inn demo-data (i dag)
          </button>
          <div className="ml-auto flex items-center gap-3 text-xs">
            <span data-testid="text-ws-state">
              <span
                className={
                  wsState === "live"
                    ? "inline-block w-2 h-2 rounded-full bg-green-500 mr-1"
                    : wsState === "connecting"
                      ? "inline-block w-2 h-2 rounded-full bg-amber-500 mr-1"
                      : "inline-block w-2 h-2 rounded-full bg-slate-500 mr-1"
                }
              />
              {wsState === "live" ? "Live" : wsState === "connecting" ? "Kobler til…" : "Frakoblet (polling)"}
            </span>
            <span className="opacity-60" data-testid="text-last-update">
              Sist oppdatert {new Date(lastUpdate).toLocaleTimeString("nb-NO")}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-3 mt-4 text-xs">
          {(["venter", "i_gang", "klar", "servert"] as Status[]).map((s) => (
            <div
              key={s}
              className="rounded border border-slate-700 px-3 py-2"
              data-testid={`kpi-${s}`}
            >
              <div className="opacity-60 uppercase">{STATUS_META[s].txt}</div>
              <div className="text-lg font-mono">{counts[s]}</div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-4" style={{ gridTemplateColumns: "1fr 320px" }}>
        <div className="grid gap-4">
          {groups.length === 0 && (
            <Card className="p-6 text-center opacity-70" data-testid="empty-state">
              Ingen forhåndsbestilte retter for {date}. Bruk «Legg inn demo-data» for å fylle inn et eksempel.
            </Card>
          )}
          {groups.map(([tid, list]) => {
            const slug = tid.replace(":", "");
            const sumGuests = list.reduce((s, o) => s + o.guests, 0);
            return (
              <section key={tid} data-testid={`section-tid-${slug}`}>
                <div className="flex items-baseline gap-3 mb-2">
                  <h2 className="text-xl font-semibold">kl {tid}</h2>
                  <span className="text-xs opacity-60">
                    {list.length} booking · {sumGuests} gjester
                  </span>
                </div>
                <div
                  className="grid gap-3"
                  style={{ gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))" }}
                >
                  {list.map((o) => {
                    const meta = STATUS_META[o.status];
                    return (
                      <Card
                        key={o.id}
                        className={`p-3 border-l-4 ${meta.tone} ${o.status === "servert" ? "opacity-60" : ""}`}
                        data-testid={`card-ordre-${o.id}`}
                      >
                        <div className="flex justify-between items-center mb-2">
                          <div>
                            <strong className="text-base">Bord {o.tableLabel}</strong>
                            <span className="ml-2 text-xs opacity-60">
                              {o.guests} gj. · #{o.id.slice(0, 6)}
                            </span>
                          </div>
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider text-white"
                            style={{ background: meta.bg }}
                            data-testid={`status-${o.id}`}
                          >
                            {meta.txt}
                          </span>
                        </div>
                        <ul className="text-sm grid gap-1 mb-2">
                          {o.items.map((it, i) => (
                            <li
                              key={i}
                              className="flex justify-between gap-2"
                              data-testid={`item-${o.id}-${i}`}
                            >
                              <span>
                                <strong>{it.quantity}×</strong> {it.name}
                                {it.note && (
                                  <span className="ml-2 inline-block px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-200">
                                    {it.note}
                                  </span>
                                )}
                              </span>
                              {it.category && (
                                <span className="opacity-50 text-[10px] uppercase">{it.category}</span>
                              )}
                            </li>
                          ))}
                        </ul>
                        {o.notes && (
                          <p className="text-xs opacity-70 mb-2" data-testid={`notes-${o.id}`}>
                            {o.notes}
                          </p>
                        )}
                        {o.status !== "servert" && (
                          <button
                            onClick={() => void advance(o)}
                            className="w-full px-2 py-1.5 rounded bg-slate-100 text-slate-900 font-semibold text-xs"
                            data-testid={`button-avanser-${o.id}`}
                          >
                            Marker som «{STATUS_META[NEXT_STATUS[o.status]].txt}»
                          </button>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        <aside data-testid="panel-mise-en-place">
          <Card className="p-4 sticky top-4">
            <h3 className="text-xs uppercase tracking-wider opacity-70 mb-2">Mise en place — {date}</h3>
            <p className="text-xs opacity-60 mb-3">
              Aggregert antall fra alle aktive forhåndsbestillinger (eks. serverte).
            </p>
            {mise.length === 0 && (
              <p className="text-xs opacity-50">Ingenting på vent.</p>
            )}
            <ul className="grid gap-1">
              {mise.map((m) => {
                const key = `${m.category}-${m.name}`.replace(/\s+/g, "-").toLowerCase();
                return (
                  <li
                    key={key}
                    className="flex justify-between items-center px-2 py-1.5 rounded bg-slate-800/40 text-sm"
                    data-testid={`row-mise-${key}`}
                  >
                    <span>
                      {m.category && (
                        <span className="opacity-50 text-[10px] uppercase mr-2">{m.category}</span>
                      )}
                      {m.name}
                    </span>
                    <strong className="font-mono">{m.quantity}</strong>
                  </li>
                );
              })}
            </ul>
          </Card>
        </aside>
      </div>
    </NerveShell>
  );
}
