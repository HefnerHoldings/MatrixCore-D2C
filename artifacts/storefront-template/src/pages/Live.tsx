// Task #820 — Storefront-side: live-sending med video-spiller, produkt-
// overlay og ett-klikks-kjøp via Vipps/Apple Pay.
//
// Klienten henter konfigen fra `/api/storefront/v1/live/:slug`. Video-
// spilleren er bevisst tynn i MVP: HLS rendres med <video> + native
// `playsInline`, mens YouTube/Vimeo embeddes som iframe. Produktoverlayet
// vises basert på lokal video-tid mot `cueAtSec` / `durationSec`.

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useLocation } from "wouter";
import { sdk } from "@/lib/sdk";
import { isFeatureDisabled, type FrontCapabilities, type LiveShowPublic, type LiveShowOverlay, type LiveShowLiveResponse } from "@matrixcore/storefront-sdk";

import { FeatureOffBanner } from "@/components/FeatureOffBanner";

// Task #2345 — verts-meldinger fra admin/verten under sendingen.
type LiveShowHostMessage = LiveShowLiveResponse["hostMessages"][number];

const REACTION_EMOJIS = ["❤️", "🔥", "👏", "😍", "😂", "🛍️"];
const CHAT_MAX = 200;

function fmtNok(minor: number): string {
  return `${(minor / 100).toFixed(2)} kr`;
}

function ensureVisitorId(): string {
  if (typeof window === "undefined") return "ssr";
  const KEY = "storefront:live:visitor";
  try {
    const existing = window.localStorage.getItem(KEY);
    if (existing) return existing;
    const id = `v-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
    window.localStorage.setItem(KEY, id);
    return id;
  } catch { return `v-${Date.now().toString(36)}`; }
}

export default function Live() {
  const { slug } = useParams<{ slug: string }>();
  const [show, setShow] = useState<LiveShowPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [featureOff, setFeatureOff] = useState(false);
  // Task #1486 — hent fronten sin disabledMessages/disabledDescriptions for
  // `live_shopping` slik at admin kan overstyre teksten i feature-off-banneret.
  const [caps, setCaps] = useState<FrontCapabilities | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [, setLocation] = useLocation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const visitorId = useMemo(() => ensureVisitorId(), []);
  const reportedRef = useRef<Set<string>>(new Set());
  // Task #826 — live deltakerteller, chat, reaksjoner.
  const [liveState, setLiveState] = useState<LiveShowLiveResponse | null>(null);
  const [chatDraft, setChatDraft] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const seenReactionsRef = useRef<Set<string>>(new Set());
  const [floatingReactions, setFloatingReactions] = useState<Array<{ id: string; emoji: string }>>([]);
  // Task #2117 — admin-publiserte cues mottatt over WS i sanntid.
  const [liveCues, setLiveCues] = useState<Array<{ cueId: string; kind: string; payload: Record<string, unknown>; publishedAt: string }>>([]);
  // Task #2345 — verts-meldinger og pinnet melding fra verten.
  const [hostMessages, setHostMessages] = useState<LiveShowHostMessage[]>([]);
  const [pinnedHostMessage, setPinnedHostMessage] = useState<LiveShowHostMessage | null>(null);

  // Hent fronten sine capabilities for å lese admin-overstyrt tekst i
  // feature-off-banneret (samme mønster som Portal/Product/Checkout).
  useEffect(() => {
    let cancelled = false;
    sdk.getCapabilities()
      .then((c) => { if (!cancelled) setCaps(c); })
      .catch(() => { /* best-effort — banneret faller tilbake til default */ });
    return () => { cancelled = true; };
  }, []);

  // Hent konfig.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    sdk.getLiveShow(slug)
      .then((data) => {
        if (cancelled) return;
        setShow(data);
        setLoading(false);
        // Telle visning én gang per side-last.
        sdk.sendLiveShowEvent(slug, { kind: "view", visitorId }).catch(() => { /* best-effort */ });
      })
      .catch((e) => {
        if (cancelled) return;
        if (isFeatureDisabled(e, "live_shopping")) setFeatureOff(true);
        else if (e && typeof e === "object" && "status" in e && (e as { status?: number }).status === 404) {
          setError("Sendingen finnes ikke");
        } else {
          setError(e instanceof Error ? e.message : String(e));
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [slug, visitorId]);

  // For HLS: følg <video> sin currentTime og monter hls.js når nettleseren
  // ikke har native HLS-støtte (Safari/iOS gjør det; Chrome/Firefox ikke).
  useEffect(() => {
    if (!show) return;
    if (show.videoKind === "hls") {
      const v = videoRef.current;
      if (!v) return;
      const tick = () => setCurrentTime(v.currentTime);
      v.addEventListener("timeupdate", tick);

      const canNative = v.canPlayType("application/vnd.apple.mpegurl") !== "";
      let hlsInstance: { destroy: () => void } | null = null;
      if (!canNative) {
        // Lazy-import hls.js — pakken er valgfri. Faller tilbake til en
        // tydelig feilmelding hvis verken native eller hls.js er tilgjengelig.
        (async () => {
          try {
            const mod = (await import(/* @vite-ignore */ "hls.js")) as { default: new () => { loadSource: (u: string) => void; attachMedia: (m: HTMLMediaElement) => void; destroy: () => void } } | null;
            const Hls = mod?.default;
            if (Hls) {
              const inst = new Hls();
              inst.loadSource(show.videoUrl);
              inst.attachMedia(v);
              hlsInstance = inst;
            } else {
              setError("Nettleseren støtter ikke HLS — installer hls.js eller bruk Safari.");
            }
          } catch {
            setError("Nettleseren støtter ikke HLS — installer hls.js eller bruk Safari.");
          }
        })();
      }
      return () => {
        v.removeEventListener("timeupdate", tick);
        if (hlsInstance) hlsInstance.destroy();
      };
    }
    // Embed-modus: estimate based on wall-clock.
    const startMs = new Date(show.startAt).getTime();
    const id = window.setInterval(() => {
      setCurrentTime(Math.max(0, (Date.now() - startMs) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [show]);

  // Task #826 — Poll sanntids-tilstand mens sendingen er åpen.
  // Sender også en `heartbeat` hvert tikk slik at deltakertelleren
  // (unike visitorIds siste 60s) holder oss inkludert.
  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    let timer: number | null = null;

    async function tick() {
      try {
        const state = await sdk.getLiveShowLive(slug);
        if (cancelled) return;
        setLiveState(state);
        // Task #2345 — fersk host-state fra polling. WS-eventer kan ha
        // appendet mellomtiden; vi merger i stedet for å overskrive.
        setHostMessages((prev) => {
          const byId = new Map<string, LiveShowHostMessage>();
          for (const m of state.hostMessages) byId.set(m.id, m);
          for (const m of prev) if (!byId.has(m.id)) byId.set(m.id, m);
          return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        });
        setPinnedHostMessage(state.pinnedHostMessage ?? null);
        // Animer nye reaksjoner (de vi ikke har sett før).
        const fresh: Array<{ id: string; emoji: string }> = [];
        for (const r of state.reactions) {
          if (seenReactionsRef.current.has(r.id)) continue;
          seenReactionsRef.current.add(r.id);
          fresh.push({ id: r.id, emoji: r.emoji });
        }
        if (fresh.length > 0) {
          setFloatingReactions((prev) => [...prev, ...fresh].slice(-12));
          window.setTimeout(() => {
            if (cancelled) return;
            setFloatingReactions((prev) => prev.filter((p) => !fresh.some((f) => f.id === p.id)));
          }, 2500);
        }
      } catch { /* best-effort */ }
      // Heartbeat — best-effort, ignorerer feil.
      sdk.sendLiveShowEvent(slug, { kind: "heartbeat", visitorId }).catch(() => {});
    }
    tick();
    timer = window.setInterval(tick, 5000);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearInterval(timer);
    };
  }, [show, slug, visitorId]);

  // Task #2117 — Abonner på admin-publiserte cues via /ws/live?slug=…
  // Faller stille tilbake hvis WS ikke er tilgjengelig — produktoverlay
  // basert på cue-tabell fortsetter å fungere uavhengig.
  useEffect(() => {
    if (!show || typeof window === "undefined") return;
    const baseUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MATRIXCORE_BASE_URL;
    if (!baseUrl) return;
    const wsUrl = baseUrl.replace(/^http/i, "ws").replace(/\/$/, "") + `/ws/live?slug=${encodeURIComponent(slug)}`;
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry: number | null = null;
    const open = () => {
      try {
        ws = new WebSocket(wsUrl);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(typeof ev.data === "string" ? ev.data : "");
            if (msg?.type === "live:cue" && msg.data?.cueId) {
              setLiveCues((prev) => [...prev.slice(-9), {
                cueId: String(msg.data.cueId),
                kind: String(msg.data.kind ?? "message"),
                payload: (msg.data.payload ?? {}) as Record<string, unknown>,
                publishedAt: String(msg.data.publishedAt ?? new Date().toISOString()),
              }]);
            }
            // Task #2345 — verten chatter tilbake. Append uten å vente
            // på neste poll; pinned-flagg respekteres i banneret nedenfor.
            if (msg?.type === "live:host_chat" && msg.data?.id) {
              // Task #2362 — WS-payloaden kan inneholde et `replyTo`-snapshot
              // (messageId/text/visitorId) når verten svarer på en seer-melding.
              const rawReply = msg.data?.replyTo;
              let replyTo: LiveShowHostMessage["replyTo"] = null;
              if (rawReply && typeof rawReply === "object") {
                const mid = typeof rawReply.messageId === "string" ? rawReply.messageId : "";
                const rtxt = typeof rawReply.text === "string" ? rawReply.text : "";
                if (mid && rtxt) {
                  replyTo = {
                    messageId: mid,
                    text: rtxt,
                    visitorId: typeof rawReply.visitorId === "string" && rawReply.visitorId.length > 0
                      ? rawReply.visitorId : null,
                  };
                }
              }
              const incoming: LiveShowHostMessage = {
                id: String(msg.data.id),
                text: String(msg.data.text ?? ""),
                hostName: msg.data.hostName == null ? null : String(msg.data.hostName),
                pinned: Boolean(msg.data.pinned),
                createdAt: String(msg.data.createdAt ?? new Date().toISOString()),
                replyTo,
              };
              if (!incoming.text) return;
              setHostMessages((prev) => {
                if (prev.some((m) => m.id === incoming.id)) return prev;
                return [...prev, incoming].slice(-50);
              });
              if (incoming.pinned) setPinnedHostMessage(incoming);
            }
            if (msg?.type === "live:host_pin") {
              const id = msg.data?.messageId;
              if (id == null) {
                setPinnedHostMessage(null);
              } else {
                const sid = String(id);
                setHostMessages((prev) => {
                  const found = prev.find((m) => m.id === sid);
                  if (found) setPinnedHostMessage({ ...found, pinned: true });
                  return prev;
                });
              }
            }
          } catch { /* ignore */ }
        };
        ws.onclose = () => {
          if (stopped) return;
          retry = window.setTimeout(open, 4000);
        };
        ws.onerror = () => { try { ws?.close(); } catch {} };
      } catch { /* WS ikke tilgjengelig */ }
    };
    open();
    return () => {
      stopped = true;
      if (retry !== null) window.clearTimeout(retry);
      try { ws?.close(); } catch {}
    };
  }, [show, slug]);

  async function sendReaction(emoji: string) {
    try {
      await sdk.sendLiveShowEvent(slug, { kind: "reaction", visitorId, metadata: { emoji } });
    } catch { /* best-effort */ }
  }

  async function sendChat() {
    const text = chatDraft.trim().slice(0, CHAT_MAX);
    if (!text || chatBusy) return;
    setChatBusy(true);
    try {
      await sdk.sendLiveShowEvent(slug, { kind: "chat", visitorId, metadata: { text } });
      setChatDraft("");
    } catch { /* best-effort */ }
    finally { setChatBusy(false); }
  }

  // Aktive overlays: enten pinned, eller cue-vinduet er aktivt.
  const activeOverlays: LiveShowOverlay[] = useMemo(() => {
    if (!show) return [];
    return show.products.filter((p) => {
      if (p.pinned) return true;
      return currentTime >= p.cueAtSec && currentTime < p.cueAtSec + p.durationSec;
    });
  }, [show, currentTime]);

  // Rapporter product_view én gang per overlay-id.
  useEffect(() => {
    if (!show) return;
    for (const o of activeOverlays) {
      const key = `view:${o.id}`;
      if (reportedRef.current.has(key)) continue;
      reportedRef.current.add(key);
      sdk.sendLiveShowEvent(slug, { kind: "product_view", productSlug: o.productSlug, visitorId }).catch(() => { /* best-effort */ });
    }
  }, [activeOverlays, show, slug, visitorId]);

  async function buyNow(overlay: LiveShowOverlay, provider: "vipps" | "applepay") {
    if (!show) return;
    if (!overlay.productId) {
      setError("Produktet er ikke koblet til katalogen — admin må re-knytte overlayet.");
      return;
    }
    setBusy(overlay.id);
    setError(null);
    try {
      sdk.sendLiveShowEvent(slug, { kind: "product_click", productSlug: overlay.productSlug, visitorId }).catch(() => {});
      sdk.sendLiveShowEvent(slug, { kind: "buy_started", productSlug: overlay.productSlug, visitorId, metadata: { provider } }).catch(() => {});

      // Server prises og validerer linjen — vi sender kun productId + qty.
      // `buy_completed` skrives server-side når PSP bekrefter ordren; vi
      // emitter aldri den hendelsen fra klient.
      const draft = await sdk.createCheckoutDraft({
        lines: [{ productId: overlay.productId, qty: 1 }],
        customer: {},
        discountCode: show.discountCode ?? null,
      });
      // Persister live-konteksten slik at /kasse-flyten (uavhengig av om
      // den går gjennom express-betaling eller standard form) kan
      // forwarde `liveShowSlug` til /checkout/submit. Server-handleren
      // skriver da `buy_completed` med verifisert orderId/totalMinor.
      try {
        if (typeof window !== "undefined") {
          window.sessionStorage.setItem("storefront:live:slug", slug);
          window.sessionStorage.setItem("storefront:live:provider", provider);
        }
      } catch { /* noop — sessionStorage kan være blokkert */ }
      setLocation(`/kasse?draft=${encodeURIComponent(draft.draftId)}&live=${encodeURIComponent(slug)}&provider=${encodeURIComponent(provider)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(null); }
  }

  if (loading) return <section data-testid="page-live-loading"><p>Laster sending …</p></section>;
  if (featureOff) {
    // Task #1486 — la admin overstyre tekst i preview-banneret. Tomme/whitespace-
    // verdier ignoreres slik at FeatureOffBanner faller tilbake til default-tekst.
    const liveCustomTitle = caps?.disabledMessages?.live_shopping?.trim() || undefined;
    const liveCustomDescription = caps?.disabledDescriptions?.live_shopping?.trim() || undefined;
    return <FeatureOffBanner feature="live_shopping" title={liveCustomTitle} description={liveCustomDescription} />;
  }
  if (error || !show) {
    return (
      <section data-testid="page-live-error">
        <h1>Live-shopping</h1>
        <p style={{ color: "crimson" }} data-testid="text-live-error">{error ?? "Sendingen finnes ikke"}</p>
      </section>
    );
  }

  const applePaySupported =
    typeof window !== "undefined" &&
    typeof (window as { ApplePaySession?: { canMakePayments?: () => boolean } }).ApplePaySession?.canMakePayments === "function";

  return (
    <section data-testid="page-live">
      <header style={{ marginBottom: 16 }}>
        <h1 data-testid="text-live-title">{show.title}</h1>
        {show.description && <p data-testid="text-live-desc">{show.description}</p>}
        <div style={{ fontSize: 12, color: "#666" }} data-testid="text-live-meta">
          {new Date(show.startAt).toLocaleString("no-NO")} – {new Date(show.endAt).toLocaleString("no-NO")} ·
          status: <strong data-testid="text-live-status">{show.status}</strong>
          {show.discountCode && <> · rabattkode: <code data-testid="text-live-discount">{show.discountCode}</code></>}
          {liveState && (
            <> · <span data-testid="text-live-participants">👥 {liveState.participants} med nå</span></>
          )}
        </div>
      </header>

      <div style={{ position: "relative", background: "#000", aspectRatio: "16/9", overflow: "hidden" }} data-testid="frame-live-video">
        {show.videoKind === "hls" && (
          <video
            ref={videoRef}
            src={show.videoUrl}
            poster={show.posterUrl ?? undefined}
            controls
            playsInline
            autoPlay
            style={{ width: "100%", height: "100%" }}
            data-testid="video-live"
          />
        )}
        {show.videoKind === "youtube" && (
          <iframe
            src={show.videoUrl}
            title={show.title}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            style={{ width: "100%", height: "100%", border: 0 }}
            data-testid="iframe-live-youtube"
          />
        )}
        {show.videoKind === "vimeo" && (
          <iframe
            src={show.videoUrl}
            title={show.title}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            style={{ width: "100%", height: "100%", border: 0 }}
            data-testid="iframe-live-vimeo"
          />
        )}
        {show.videoKind === "bambuser" && (
          <iframe
            src={show.videoUrl}
            title={show.title}
            allow="autoplay; encrypted-media; picture-in-picture; camera; microphone"
            allowFullScreen
            style={{ width: "100%", height: "100%", border: 0 }}
            data-testid="iframe-live-bambuser"
          />
        )}

        {/* Task #826 — flytende reaksjoner som "spawnes" ut fra høyre side. */}
        {floatingReactions.length > 0 && (
          <div
            style={{ position: "absolute", right: 8, bottom: 80, display: "flex", flexDirection: "column-reverse", gap: 6, pointerEvents: "none" }}
            data-testid="overlay-floating-reactions"
          >
            {floatingReactions.map((r) => (
              <span key={r.id} style={{ fontSize: 28, textShadow: "0 1px 4px rgba(0,0,0,0.5)" }}>{r.emoji}</span>
            ))}
          </div>
        )}

        {/* Aktive produktoverlay vises overlappende nederst. */}
        {activeOverlays.length > 0 && (
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 12, background: "linear-gradient(transparent, rgba(0,0,0,0.7))" }}
               data-testid="overlay-products">
            <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
              {activeOverlays.map((o) => (
                <div key={o.id} style={{ background: "white", borderRadius: 8, padding: 8, minWidth: 240, display: "flex", gap: 8 }}
                     data-testid={`overlay-product-${o.id}`}>
                  {o.imageUrl && <img src={o.imageUrl} alt={o.productName} style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 4 }} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} data-testid={`text-overlay-name-${o.id}`}>{o.productName}</div>
                    <div style={{ fontSize: 12, color: "#444" }} data-testid={`text-overlay-price-${o.id}`}>{fmtNok(o.priceMinor)}</div>
                    <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                      <button
                        type="button"
                        onClick={() => buyNow(o, "vipps")}
                        disabled={busy !== null}
                        style={{ background: "#FF5B24", color: "white", border: 0, padding: "6px 10px", borderRadius: 4, fontSize: 12, fontWeight: 600 }}
                        data-testid={`button-buy-vipps-${o.id}`}
                      >{busy === o.id ? "…" : "Vipps"}</button>
                      {applePaySupported && (
                        <button
                          type="button"
                          onClick={() => buyNow(o, "applepay")}
                          disabled={busy !== null}
                          style={{ background: "black", color: "white", border: 0, padding: "6px 10px", borderRadius: 4, fontSize: 12, fontWeight: 600 }}
                          data-testid={`button-buy-applepay-${o.id}`}
                        >Apple Pay</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Task #2345 — Pinnet vert-melding over chat-strømmen. */}
      {pinnedHostMessage && (
        <div
          style={{
            marginTop: 16,
            background: "linear-gradient(135deg, #1f1b14, #3a2f1f)",
            color: "#f5e6b8",
            border: "1px solid #d4af37",
            borderRadius: 6,
            padding: "10px 14px",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
          data-testid="banner-pinned-host"
        >
          <span style={{ fontSize: 18 }}>📌</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, color: "#d4af37", letterSpacing: 0.5, textTransform: "uppercase", fontWeight: 600 }}>
              Fra {pinnedHostMessage.hostName ?? "verten"}
            </div>
            {/* Task #2362 — sitat når den pinnede meldingen er et svar. */}
            {pinnedHostMessage.replyTo && (
              <div
                style={{
                  borderLeft: "2px solid #d4af37",
                  paddingLeft: 8,
                  margin: "4px 0",
                  fontSize: 12,
                  color: "#cdb887",
                  fontStyle: "italic",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                data-testid="text-pinned-host-reply"
              >
                {pinnedHostMessage.replyTo.visitorId ? `${pinnedHostMessage.replyTo.visitorId}: ` : ""}{pinnedHostMessage.replyTo.text}
              </div>
            )}
            <div style={{ fontSize: 14, fontWeight: 500 }} data-testid="text-pinned-host">{pinnedHostMessage.text}</div>
          </div>
        </div>
      )}

      {/* Task #826 — Chat & reaksjoner. */}
      <div style={{ marginTop: 16, border: "1px solid #eee", borderRadius: 6 }} data-testid="panel-live-chat">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", borderBottom: "1px solid #eee" }}>
          <strong style={{ fontSize: 14 }}>Live chat</strong>
          <span style={{ fontSize: 12, color: "#666" }} data-testid="text-chat-participants">
            👥 {liveState?.participants ?? 0} med nå
          </span>
        </div>

        <div style={{ display: "flex", gap: 6, padding: "8px 12px", flexWrap: "wrap", borderBottom: "1px solid #f3f3f3" }} data-testid="row-reaction-buttons">
          {REACTION_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => sendReaction(e)}
              style={{ fontSize: 18, padding: "4px 8px", border: "1px solid #ddd", background: "white", borderRadius: 999, cursor: "pointer" }}
              data-testid={`button-react-${e}`}
            >{e}</button>
          ))}
        </div>

        <div style={{ maxHeight: 220, overflowY: "auto", padding: "8px 12px", background: "#fafafa" }} data-testid="list-chat-messages">
          {/* Task #2345 — flett seer-chat og verts-meldinger sortert på
              tid. Verts-meldinger får tydelig kontrast (mørk gull-stil)
              slik at det er åpenbart hvem som er verten. */}
          {(() => {
            const viewer = (liveState?.messages ?? []).map((m) => ({ kind: "viewer" as const, ...m }));
            const host = hostMessages.map((m) => ({ kind: "host" as const, ...m }));
            // Viewer-meldinger har ikke createdAt i kontrakten — vi
            // beholder mottatt rekkefølge for dem og lar host-meldinger
            // sorteres i tid; renderingen flettes i ett filter.
            const sorted: Array<typeof viewer[number] | typeof host[number]> = [...viewer, ...host.sort((a, b) => a.createdAt.localeCompare(b.createdAt))];
            if (sorted.length === 0) {
              return (
                <p style={{ color: "#888", fontSize: 13, margin: 0 }} data-testid="text-chat-empty">
                  Ingen meldinger ennå — vær den første!
                </p>
              );
            }
            return sorted.map((m) =>
              m.kind === "host" ? (
                <div
                  key={`h-${m.id}`}
                  style={{
                    fontSize: 13,
                    padding: "6px 8px",
                    margin: "4px 0",
                    background: "linear-gradient(135deg, #2b2418, #3a2f1f)",
                    color: "#f5e6b8",
                    borderLeft: "3px solid #d4af37",
                    borderRadius: 4,
                  }}
                  data-testid={`msg-host-${m.id}`}
                >
                  <div>
                    <span style={{ color: "#d4af37", marginRight: 6, fontWeight: 700, fontSize: 11, letterSpacing: 0.4, textTransform: "uppercase" }}>
                      ★ {m.hostName ?? "Vert"}
                    </span>
                  </div>
                  {/* Task #2362 — sitat over verts-svaret. */}
                  {m.replyTo && (
                    <div
                      style={{
                        borderLeft: "2px solid #d4af37",
                        paddingLeft: 6,
                        margin: "4px 0",
                        fontSize: 11,
                        color: "#cdb887",
                        fontStyle: "italic",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      data-testid={`text-host-reply-${m.id}`}
                    >
                      {m.replyTo.visitorId ? `${m.replyTo.visitorId}: ` : ""}{m.replyTo.text}
                    </div>
                  )}
                  <span>{m.text}</span>
                </div>
              ) : (
                <div key={`v-${m.id}`} style={{ fontSize: 13, padding: "2px 0" }} data-testid={`msg-chat-${m.id}`}>
                  <span style={{ color: "#888", marginRight: 6 }}>
                    {m.visitorId ? `${m.visitorId.slice(-4)}` : "anon"}:
                  </span>
                  <span>{m.text}</span>
                </div>
              ),
            );
          })()}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); sendChat(); }}
          style={{ display: "flex", gap: 6, padding: "8px 12px", borderTop: "1px solid #eee" }}
          data-testid="form-chat"
        >
          <input
            type="text"
            value={chatDraft}
            onChange={(e) => setChatDraft(e.target.value.slice(0, CHAT_MAX))}
            placeholder="Skriv en melding …"
            maxLength={CHAT_MAX}
            disabled={chatBusy}
            style={{ flex: 1, padding: "6px 10px", border: "1px solid #ddd", borderRadius: 4, fontSize: 13 }}
            data-testid="input-chat"
          />
          <button
            type="submit"
            disabled={chatBusy || chatDraft.trim().length === 0}
            style={{ background: "#222", color: "white", border: 0, borderRadius: 4, padding: "6px 12px", fontSize: 13, fontWeight: 600 }}
            data-testid="button-send-chat"
          >Send</button>
        </form>
      </div>

      {/* Task #2117 — Live cues fra admin (sanntid via WS). */}
      {liveCues.length > 0 && (
        <div style={{ marginTop: 16, border: "1px solid #d6b35a", borderRadius: 6, background: "#fff8e6" }} data-testid="panel-live-cues">
          <div style={{ padding: "8px 12px", borderBottom: "1px solid #f1e2b3", fontWeight: 600, fontSize: 14 }}>
            Live oppdateringer
          </div>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {liveCues.slice().reverse().map((c) => (
              <li key={c.cueId} style={{ padding: "6px 12px", borderBottom: "1px solid #faecc1", fontSize: 13 }} data-testid={`cue-${c.cueId}`}>
                <strong style={{ marginRight: 6 }}>{c.kind}:</strong>
                <span>{typeof c.payload.message === "string" ? c.payload.message : JSON.stringify(c.payload)}</span>
                <span style={{ marginLeft: 8, color: "#888", fontSize: 11 }}>
                  {new Date(c.publishedAt).toLocaleTimeString("no-NO")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Liste over alle produkter (også de som ikke er aktive akkurat nå). */}
      <div style={{ marginTop: 16 }} data-testid="list-all-products">
        <h2 style={{ fontSize: 16 }}>Alle produkter i denne sendingen</h2>
        {show.products.length === 0 && <p data-testid="text-no-products"><em>Ingen produkter er knyttet til sendingen ennå.</em></p>}
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {show.products.map((p) => (
            <li key={p.id} style={{ display: "flex", justifyContent: "space-between", padding: "0.4rem 0", borderBottom: "1px solid #eee" }} data-testid={`row-product-${p.id}`}>
              <span>{p.productName} <em style={{ color: "#888", fontSize: 12 }}>(cue {p.cueAtSec}s)</em></span>
              <span>{fmtNok(p.priceMinor)}</span>
            </li>
          ))}
        </ul>
      </div>

      {error && <p style={{ color: "crimson", marginTop: 12 }} data-testid="text-buy-error">{error}</p>}
    </section>
  );
}
