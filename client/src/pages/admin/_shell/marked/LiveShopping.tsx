// Task #820 — Admin-side: Live-shopping under Marked-huben.
//
// Lar admin opprette/redigere live shows, planlegge produkt-overlay-køen
// (med cue-tider og varigheter), velge rabattkode, og generere etter-
// show-rapport. PSP-sjekk varsler admin hvis fronten ikke har Vipps eller
// Apple Pay konfigurert.

import { useEffect, useMemo, useState } from "react";
import { NerveShell, markedNav, ACCENTS } from "../shared/_shell";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

type ShowStatus = "draft" | "scheduled" | "live" | "ended" | "archived";
type VideoKind = "hls" | "youtube" | "vimeo" | "bambuser";

interface ShowStats {
  views: number;
  uniqueViewers: number;
  productViews: number;
  productClicks: number;
  buysStarted: number;
  buysCompleted: number;
  revenueMinor: number;
  conversionRate: number;
  topProducts: Array<{ productSlug: string; clicks: number }>;
}

interface LiveShowRow {
  id: string;
  frontId: string;
  slug: string;
  title: string;
  description: string | null;
  videoKind: VideoKind;
  videoUrl: string;
  posterUrl: string | null;
  startAt: string;
  endAt: string;
  status: ShowStatus;
  discountCode: string | null;
  postShowSummary: { summary?: string; metrics?: Record<string, number> } | null;
  pinnedHostMessageId?: string | null;
  // Task #2379 — kobling til Bambuser Live show-id for ekstern synk.
  bambuserShowId?: string | null;
  // Task #2603 — Objektsti til opplastet replay-klipp. Cleanup-jobben
  // respekterer denne referansen så koblede replays ikke slettes som orphans.
  replayVideoPath?: string | null;
}

interface OverlayRow {
  id: string;
  productSlug: string;
  productName: string;
  priceMinor: number;
  imageUrl: string | null;
  cueAtSec: number;
  durationSec: number;
  pinned: boolean;
  position: number;
}

interface FrontOption { id: string; slug: string; name: string }

interface LiveEventRow {
  id: string;
  showId: string;
  frontId: string;
  kind: string;
  productSlug: string | null;
  visitorId: string | null;
  customerId: string | null;
  orderId: string | null;
  amountMinor: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

const emptyForm = {
  slug: "",
  title: "",
  description: "",
  videoKind: "hls" as VideoKind,
  videoUrl: "",
  posterUrl: "",
  startAt: "",
  endAt: "",
  status: "draft" as ShowStatus,
  discountCode: "",
  // Task #2379 — valgfri kobling til Bambuser-show.
  bambuserShowId: "",
};

function fmtNok(minor: number): string {
  return `${(minor / 100).toFixed(2)} kr`;
}

function toLocalInput(iso: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch { return ""; }
}

export default function LiveShopping() {
  const [fronts, setFronts] = useState<FrontOption[]>([]);
  const [frontId, setFrontId] = useState<string>("");
  const [pspOk, setPspOk] = useState<boolean | null>(null);
  const [shows, setShows] = useState<LiveShowRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overlays, setOverlays] = useState<OverlayRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  // Admin oppgir KUN katalog-slug + cue/varighet/pinned/posisjon. Navn,
  // pris og bilde leses serverside fra produkt-katalogen for å unngå at
  // admin må holde tre kilder synkronisert. `priceMinor` (overstyring)
  // er valgfri for live-pris som avviker fra katalog.
  const [overlayForm, setOverlayForm] = useState({
    productSlug: "", priceMinor: 0, cueAtSec: 0, durationSec: 60, pinned: false, position: 0,
  });
  // Task #826 — sanntids-feed for valgt show.
  const [liveEvents, setLiveEvents] = useState<LiveEventRow[]>([]);
  const [participants, setParticipants] = useState<number>(0);
  // Task #2117 — cue-publisering. Admin skriver inn type + payload og
  // POSTer til /cues; serveren bredkaster på /ws/live så storefront
  // overlays oppdateres i sanntid.
  const [cueForm, setCueForm] = useState<{
    kind: "product_spotlight" | "discount_code" | "status_change" | "message";
    productSlug: string;
    discountCode: string;
    message: string;
  }>({ kind: "product_spotlight", productSlug: "", discountCode: "", message: "" });
  const [cueBusy, setCueBusy] = useState(false);
  const [cueLastPublished, setCueLastPublished] = useState<string | null>(null);
  // Task #2345 — verts-chat. Verten kan sende meldinger som vises
  // tydelig annerledes enn vanlig seer-chat, og evt. pinne én melding
  // som forblir synlig over chat-strømmen.
  const [hostChatForm, setHostChatForm] = useState<{ text: string; hostName: string; pinned: boolean }>({
    text: "",
    hostName: "",
    pinned: false,
  });
  const [hostChatBusy, setHostChatBusy] = useState(false);
  // Task #2362 — verten kan svare på en konkret seer-melding fra
  // sanntids-feeden. Når satt forwardes id-en til POST /host-chat, og
  // serveren snapshot-er tekst/visitor på vert-eventet.
  const [replyingTo, setReplyingTo] = useState<{ id: string; text: string; visitorStub: string } | null>(null);
  const [hostChatItems, setHostChatItems] = useState<Array<{
    id: string;
    text: string;
    hostName: string | null;
    pinned: boolean;
    createdAt: string;
    replyTo: { messageId: string; text: string; visitorId: string | null } | null;
  }>>([]);
  const [hostChatPinnedId, setHostChatPinnedId] = useState<string | null>(null);
  // Task #2122 — antall storefront-klienter koblet på /ws/live for valgt show.
  // Oppdateres sammen med events-pollingen i tick() lengre ned.
  const [subscribers, setSubscribers] = useState<number>(0);
  // Task #2329 — statistikk pr. show: tilskuere, klikk, salg, omsetning.
  const [stats, setStats] = useState<ShowStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  // Task #2603 — Opplasting av replay-klipp. Verten velger en mp4/mov,
  // klienten ber backend om en signert PUT-URL, laster opp filen
  // direkte, og PATCH-er deretter `replayVideoPath` på showet slik at
  // klippet vises som on-demand-replay etter at sendingen er `ended`.
  const [replayBusy, setReplayBusy] = useState(false);
  const [replayMessage, setReplayMessage] = useState<string | null>(null);

  // Task #2122 — Send en cue uten å åpne hovedskjemaet. Brukes av
  // hurtigknappene «Spotlight», «Vis rabattkode», «Avslutt sending» osv.
  // Returnerer true hvis publiseringen lyktes så kallere kan kjede neste
  // steg (f.eks. PATCH-e status til ended kun når cue-en faktisk gikk ut).
  async function sendCue(
    kind: "product_spotlight" | "discount_code" | "status_change" | "message",
    payload: Record<string, unknown>,
    label?: string,
  ): Promise<boolean> {
    if (!selectedId) return false;
    setCueBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/live-shopping/${selectedId}/cues`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, payload }),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      if (typeof data.subscribers === "number") setSubscribers(data.subscribers);
      const tag = label ?? kind;
      setCueLastPublished(`${tag} → ${data.subscribers ?? 0} mottakere (${new Date().toLocaleTimeString("no-NO")})`);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setCueBusy(false);
    }
  }

  async function publishCue() {
    let payload: Record<string, unknown> = {};
    let label = "";
    if (cueForm.kind === "product_spotlight") {
      const slug = cueForm.productSlug.trim();
      if (!slug) { setError("Velg et produkt fra sendingen først"); return; }
      payload = { productSlug: slug };
      label = `spotlight: ${slug}`;
    } else if (cueForm.kind === "discount_code") {
      const code = cueForm.discountCode.trim();
      if (!code) { setError("Skriv inn en rabattkode"); return; }
      payload = { code };
      label = `rabatt: ${code}`;
    } else if (cueForm.kind === "message") {
      const text = cueForm.message.trim();
      if (!text) { setError("Skriv inn en melding"); return; }
      payload = { text };
      label = `melding`;
    } else if (cueForm.kind === "status_change") {
      label = "status";
    }
    await sendCue(cueForm.kind, payload, label);
  }

  // Last fronter (bruker eksisterende admin-API).
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/fronts", { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        const list: FrontOption[] = Array.isArray(data) ? data : (data.fronts ?? []);
        setFronts(list);
        if (list.length > 0 && !frontId) setFrontId(list[0].id);
      } catch { /* noop — admin kan fortsatt se shows uten fronts */ }
    })();
  }, []);

  // PSP-sjekk når frontId endres.
  useEffect(() => {
    if (!frontId) { setPspOk(null); return; }
    fetch(`/api/admin/live-shopping/_psp-check/${frontId}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setPspOk(Boolean(d.ok)))
      .catch(() => setPspOk(null));
  }, [frontId]);

  async function loadShows() {
    setLoading(true);
    setError(null);
    try {
      const qs = frontId ? `?frontId=${encodeURIComponent(frontId)}` : "";
      const res = await fetch(`/api/admin/live-shopping${qs}`, { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setShows(data.shows ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }

  useEffect(() => { loadShows(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [frontId]);

  async function loadOverlays(id: string) {
    try {
      const res = await fetch(`/api/admin/live-shopping/${id}`, { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setOverlays(data.products ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function selectShow(id: string) {
    setSelectedId(id);
    setOverlays([]);
    setLiveEvents([]);
    setParticipants(0);
    setSubscribers(0);
    setStats(null);
    setCueLastPublished(null);
    setCueForm({ kind: "product_spotlight", productSlug: "", discountCode: "", message: "" });
    loadOverlays(id);
    loadStats(id);
  }

  async function loadStats(id: string) {
    setStatsLoading(true);
    try {
      const res = await fetch(`/api/admin/live-shopping/${id}/stats`, { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      const data = (await res.json()) as ShowStats;
      setStats(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStatsLoading(false);
    }
  }

  // Task #826 — Poll sanntids-events + deltakerteller for valgt show.
  // Vi bruker det autentiserte admin-endepunktet som inkluderer både
  // events og en front-skopet `participants`-teller. Det offentlige
  // storefront-endepunktet er ikke egnet her fordi det resolver `front`
  // fra host/sesjon, og admin-UI kan ha valgt en annen front i sin egen
  // dropdown.
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;

    async function tick() {
      try {
        const r = await fetch(`/api/admin/live-shopping/${selectedId}/events?limit=100`, { credentials: "include" });
        if (!r.ok) return;
        const data = await r.json();
        if (cancelled) return;
        setLiveEvents(Array.isArray(data.events) ? data.events : []);
        if (typeof data.participants === "number") setParticipants(data.participants);
        if (typeof data.subscribers === "number") setSubscribers(data.subscribers);
      } catch { /* best-effort */ }
    }
    tick();
    const id = window.setInterval(tick, 5000);
    // Refresh stats hvert 15. sek mens et show er valgt — billigere SQL
    // enn events-feeden, men nok til å se klikk/salg ticke opp live.
    const statsId = window.setInterval(() => {
      if (selectedId) loadStats(selectedId);
    }, 15000);
    return () => { cancelled = true; window.clearInterval(id); window.clearInterval(statsId); };
  }, [selectedId]);

  const selectedShow = useMemo(() => shows.find((s) => s.id === selectedId) ?? null, [shows, selectedId]);

  // Task #2345 — derive verts-meldinger fra events-feeden (kind="host_chat").
  // Vi merger inn lokalt sendte meldinger (de som finnes i hostChatItems
  // men ikke i events ennå pga. polling-vindu) for å unngå at meldingen
  // forsvinner mellom send-respons og neste tick.
  useEffect(() => {
    setHostChatItems((prev) => {
      const fromEvents = liveEvents
        .filter((e) => e.kind === "host_chat")
        .map((e) => {
          const meta = (e.metadata ?? {}) as Record<string, unknown>;
          // Task #2362 — events-feeden bærer både snake_case (eldre)
          // og camelCase (nye) replyTo-snapshot. Tolerer begge.
          const rawReply = (meta.replyTo ?? meta.reply_to) as Record<string, unknown> | undefined;
          let replyTo: { messageId: string; text: string; visitorId: string | null } | null = null;
          if (rawReply && typeof rawReply === "object") {
            const mid = String(rawReply.messageId ?? rawReply.message_id ?? "");
            const txt = String(rawReply.text ?? "");
            if (mid && txt) {
              const vRaw = rawReply.visitorId ?? rawReply.visitor_id;
              replyTo = {
                messageId: mid,
                text: txt,
                visitorId: vRaw == null ? null : String(vRaw),
              };
            }
          }
          return {
            id: String(meta.host_message_id ?? e.id),
            text: String(meta.text ?? ""),
            hostName: meta.host_name == null ? null : String(meta.host_name),
            pinned: Boolean(meta.pinned),
            createdAt: e.createdAt,
            replyTo,
          };
        })
        .filter((m) => m.text);
      const byId = new Map<string, typeof fromEvents[number]>();
      for (const m of fromEvents) byId.set(m.id, m);
      for (const m of prev) if (!byId.has(m.id)) byId.set(m.id, m);
      return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });
  }, [liveEvents]);

  useEffect(() => {
    setHostChatPinnedId(selectedShow?.pinnedHostMessageId ?? null);
  }, [selectedShow?.pinnedHostMessageId, selectedId]);

  // Task #2345 — verten sender melding. POST broadcaster `live:host_chat`
  // (og evt. `live:host_pin`) til /ws/live så storefront viser den uten
  // reload.
  async function sendHostChat() {
    if (!selectedId) return;
    const text = hostChatForm.text.trim();
    if (!text) return;
    setHostChatBusy(true);
    try {
      const replySnapshot = replyingTo
        ? {
            messageId: replyingTo.id,
            text: replyingTo.text,
            visitorId: replyingTo.visitorStub || null,
          }
        : null;
      const res = await fetch(`/api/admin/live-shopping/${selectedId}/host-chat`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          hostName: hostChatForm.hostName.trim() || undefined,
          pinned: hostChatForm.pinned,
          // Task #2362 — referert seer-melding (hvis valgt fra feeden).
          replyToMessageId: replyingTo?.id ?? null,
        }),
      });
      if (!res.ok) {
        setError(`Kunne ikke sende vert-melding (${res.status}).`);
        return;
      }
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      const wire = (data && typeof data === "object" && "message" in data
        ? (data as { message?: Record<string, unknown> }).message
        : null) ?? null;
      const msgId = typeof wire?.id === "string"
        ? wire.id
        : (typeof (data as { id?: unknown })?.id === "string" ? (data as { id: string }).id : null);
      const nowIso = new Date().toISOString();
      if (msgId) {
        setHostChatItems((prev) => {
          if (prev.some((m) => m.id === msgId)) return prev;
          return [...prev, {
            id: msgId,
            text,
            hostName: hostChatForm.hostName.trim() || null,
            pinned: hostChatForm.pinned,
            createdAt: nowIso,
            replyTo: replySnapshot,
          }];
        });
        if (hostChatForm.pinned) setHostChatPinnedId(msgId);
      }
      setHostChatForm((f) => ({ ...f, text: "", pinned: false }));
      setReplyingTo(null);
    } catch {
      setError("Kunne ikke sende vert-melding (nettverksfeil).");
    } finally {
      setHostChatBusy(false);
    }
  }

  async function pinHostMessage(messageId: string, pinned: boolean) {
    if (!selectedId) return;
    try {
      const res = await fetch(
        `/api/admin/live-shopping/${selectedId}/host-chat/${messageId}/pin`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pinned }),
        },
      );
      if (!res.ok) {
        setError(`Kunne ikke ${pinned ? "pinne" : "fjerne pin på"} melding (${res.status}).`);
        return;
      }
      setHostChatPinnedId(pinned ? messageId : null);
    } catch {
      setError("Kunne ikke endre pin (nettverksfeil).");
    }
  }

  async function createShow() {
    setError(null);
    if (!frontId) { setError("Velg en front først"); return; }
    if (pspOk === false) { setError("Fronten mangler Vipps/Apple Pay-PSP"); return; }
    try {
      const body = {
        frontId,
        slug: form.slug.trim(),
        title: form.title.trim(),
        description: form.description || null,
        videoKind: form.videoKind,
        videoUrl: form.videoUrl.trim(),
        posterUrl: form.posterUrl || null,
        startAt: form.startAt ? new Date(form.startAt).toISOString() : "",
        endAt: form.endAt ? new Date(form.endAt).toISOString() : "",
        status: form.status,
        discountCode: form.discountCode || null,
        bambuserShowId: form.bambuserShowId.trim() || null,
      };
      const res = await fetch("/api/admin/live-shopping", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      setShowForm(false);
      setForm({ ...emptyForm });
      await loadShows();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function deleteShow(id: string) {
    if (!confirm("Slette denne sendingen?")) return;
    try {
      const res = await fetch(`/api/admin/live-shopping/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      if (selectedId === id) setSelectedId(null);
      await loadShows();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  // Task #2379 — Synker det valgte showets produkter til Bambuser via vår
  // bambuser-adapter. Backend sjekker at brukeren har tilgang til
  // showets tenant og at det finnes en konfigurert Bambuser-kanal.
  async function syncBambuser() {
    if (!selectedShow) return;
    const idInput = window.prompt(
      "Bambuser-show-ID å synke produkter til:",
      selectedShow.bambuserShowId ?? "",
    );
    if (!idInput) return;
    try {
      const res = await fetch(`/api/admin/live-shopping/${selectedShow.id}/bambuser-sync`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bambuserShowId: idInput.trim() }),
      });
      const txt = await res.text();
      if (!res.ok) throw new Error(txt);
      window.alert(`Synket til Bambuser: ${txt}`);
      await loadShows();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function setStatus(id: string, status: ShowStatus) {
    try {
      const res = await fetch(`/api/admin/live-shopping/${id}`, {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(await res.text());
      await loadShows();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function addOverlay() {
    if (!selectedId) return;
    try {
      const res = await fetch(`/api/admin/live-shopping/${selectedId}/products`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productSlug: overlayForm.productSlug.trim(),
          // priceMinor er valgfri overstyring; tom = bruk katalog-pris.
          ...(overlayForm.priceMinor > 0 ? { priceMinor: Number(overlayForm.priceMinor) } : {}),
          cueAtSec: Number(overlayForm.cueAtSec) || 0,
          durationSec: Number(overlayForm.durationSec) || 60,
          pinned: overlayForm.pinned,
          position: Number(overlayForm.position) || 0,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      setOverlayForm({ productSlug: "", priceMinor: 0, cueAtSec: 0, durationSec: 60, pinned: false, position: 0 });
      await loadOverlays(selectedId);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function deleteOverlay(pid: string) {
    if (!selectedId) return;
    try {
      const res = await fetch(`/api/admin/live-shopping/${selectedId}/products/${pid}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      await loadOverlays(selectedId);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  // Task #2603 — Last opp et replay-klipp og koble det til valgt show.
  // 1) Be backend om en signert PUT-URL (med påkrevde headere som
  //    binder GCS `metadata.source`-taggen til kilden `live_shopping_clip`)
  // 2) PUT-e filen direkte til signert URL, inkl. de påkrevde headerne.
  // 3) PATCH-e `replayVideoPath` på showet.
  async function uploadReplayClip(file: File) {
    if (!selectedId) return;
    setReplayBusy(true);
    setReplayMessage(null);
    setError(null);
    try {
      const ALLOWED = ["video/mp4", "video/quicktime"];
      if (!ALLOWED.includes(file.type)) {
        throw new Error("Kun MP4 og MOV er tillatt");
      }
      const MAX_BYTES = 500 * 1024 * 1024;
      if (file.size > MAX_BYTES) {
        throw new Error("Filen er for stor (maks 500 MB)");
      }
      const signRes = await fetch("/api/admin/live-shopping/upload-url", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: file.type, size: file.size }),
      });
      if (!signRes.ok) throw new Error(await signRes.text());
      const sign = (await signRes.json()) as {
        uploadUrl: string;
        objectPath: string;
        requiredHeaders?: Record<string, string>;
      };
      setReplayMessage("Laster opp …");
      const putRes = await fetch(sign.uploadUrl, {
        method: "PUT",
        body: file,
        headers: {
          "Content-Type": file.type,
          ...(sign.requiredHeaders ?? {}),
        },
      });
      if (!putRes.ok) throw new Error(`Opplasting feilet (HTTP ${putRes.status})`);

      const patchRes = await fetch(`/api/admin/live-shopping/${selectedId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replayVideoPath: sign.objectPath }),
      });
      if (!patchRes.ok) throw new Error(await patchRes.text());
      await loadShows();
      setReplayMessage("Replay-klippet er koblet til sendingen.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setReplayMessage(null);
    } finally {
      setReplayBusy(false);
    }
  }

  async function clearReplayClip() {
    if (!selectedId) return;
    setReplayBusy(true);
    setReplayMessage(null);
    setError(null);
    try {
      const patchRes = await fetch(`/api/admin/live-shopping/${selectedId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replayVideoPath: null }),
      });
      if (!patchRes.ok) throw new Error(await patchRes.text());
      await loadShows();
      setReplayMessage("Replay-koblingen er fjernet.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReplayBusy(false);
    }
  }

  async function generateSummary() {
    if (!selectedId) return;
    try {
      const res = await fetch(`/api/admin/live-shopping/${selectedId}/summary`, { method: "POST", credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      await loadShows();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Live-shopping"]}
      pageTitle="Live-shopping"
      pageSubtitle={"Planlegg sendinger med produkt-overlay og ett-klikks-kjøp"}
      nav={markedNav("live")}
      accent={accent}
      headerActions={
        <button
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          onClick={() => setShowForm((v) => !v)}
          data-testid="button-new-live-show"
        >+ Ny sending</button>
      }
    >
      <div className="space-y-6">
        {/* Front-velger og PSP-status */}
        <div className="flex items-center gap-3 flex-wrap" data-testid="bar-front-select">
          <label className="text-sm">Front:&nbsp;
            <select
              className="border border-slate-200 px-2 py-1.5 text-sm"
              value={frontId}
              onChange={(e) => setFrontId(e.target.value)}
              data-testid="select-front"
            >
              <option value="">{"— velg —"}</option>
              {fronts.map((f) => (
                <option key={f.id} value={f.id}>{f.name} ({f.slug})</option>
              ))}
            </select>
          </label>
          {pspOk === true && (
            <span className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded" data-testid="status-psp-ok">
              ✓ Vipps/Apple Pay konfigurert
            </span>
          )}
          {pspOk === false && (
            <span className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-2 py-1 rounded" data-testid="status-psp-missing">
              {"⚠ Mangler Vipps eller Apple Pay-PSP — koble på under Koblinger → Betalinger"}
            </span>
          )}
        </div>

        {error && (
          <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2" data-testid="text-error">{error}</div>
        )}

        {/* Skjema for ny sending */}
        {showForm && (
          <div className="border border-slate-200 p-4 space-y-3" data-testid="form-new-live-show">
            <div className="text-base font-semibold">Ny live-sending</div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Slug *</div>
                <input className="w-full border border-slate-200 px-2 py-1.5" value={form.slug}
                  onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))} data-testid="input-slug" />
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Tittel *</div>
                <input className="w-full border border-slate-200 px-2 py-1.5" value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} data-testid="input-title" />
              </label>
              <label className="block text-sm col-span-2">
                <div className="text-slate-500 mb-1">Beskrivelse</div>
                <textarea className="w-full border border-slate-200 px-2 py-1.5" rows={2} value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} data-testid="input-description" />
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Video-type</div>
                <select className="w-full border border-slate-200 px-2 py-1.5" value={form.videoKind}
                  onChange={(e) => setForm((f) => ({ ...f, videoKind: e.target.value as VideoKind }))} data-testid="select-video-kind">
                  <option value="hls">{"HLS-strøm"}</option>
                  <option value="youtube">YouTube embed</option>
                  <option value="vimeo">Vimeo embed</option>
                  <option value="bambuser">Bambuser Live</option>
                </select>
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">
                  Video-URL *
                  {form.videoKind === "bambuser" && (
                    <span className="text-[11px] text-slate-400 ml-1">(https://*.bambuser.com/...)</span>
                  )}
                </div>
                <input className="w-full border border-slate-200 px-2 py-1.5" value={form.videoUrl}
                  onChange={(e) => setForm((f) => ({ ...f, videoUrl: e.target.value }))} data-testid="input-video-url" />
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Poster-URL</div>
                <input className="w-full border border-slate-200 px-2 py-1.5" value={form.posterUrl}
                  onChange={(e) => setForm((f) => ({ ...f, posterUrl: e.target.value }))} data-testid="input-poster-url" />
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Rabattkode (kun aktiv under sending)</div>
                <input className="w-full border border-slate-200 px-2 py-1.5" value={form.discountCode}
                  onChange={(e) => setForm((f) => ({ ...f, discountCode: e.target.value }))} data-testid="input-discount-code" />
              </label>
              {/* Task #2379 — Bambuser Live show-id (valgfri). Kobler dette
                  showet mot et eksternt Bambuser-show og lar oss synke
                  produkt-katalog + motta salg derfra. */}
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Bambuser-show-ID (valgfri)</div>
                <input className="w-full border border-slate-200 px-2 py-1.5" value={form.bambuserShowId}
                  placeholder="f.eks. abc123"
                  onChange={(e) => setForm((f) => ({ ...f, bambuserShowId: e.target.value }))}
                  data-testid="input-bambuser-show-id" />
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Start *</div>
                <input type="datetime-local" className="w-full border border-slate-200 px-2 py-1.5" value={form.startAt}
                  onChange={(e) => setForm((f) => ({ ...f, startAt: e.target.value }))} data-testid="input-start-at" />
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Slutt *</div>
                <input type="datetime-local" className="w-full border border-slate-200 px-2 py-1.5" value={form.endAt}
                  onChange={(e) => setForm((f) => ({ ...f, endAt: e.target.value }))} data-testid="input-end-at" />
              </label>
              <label className="block text-sm">
                <div className="text-slate-500 mb-1">Status</div>
                <select className="w-full border border-slate-200 px-2 py-1.5" value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as ShowStatus }))} data-testid="select-status">
                  <option value="draft">Utkast</option>
                  <option value="scheduled">Planlagt</option>
                  <option value="live">{"Live nå"}</option>
                  <option value="ended">Avsluttet</option>
                  <option value="archived">Arkivert</option>
                </select>
              </label>
            </div>
            <div className="flex gap-2">
              <button onClick={createShow} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="button-save-show">{"Lagre"}</button>
              <button onClick={() => setShowForm(false)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5" data-testid="button-cancel-show">{"Avbryt"}</button>
            </div>
          </div>
        )}

        {/* Liste over sendinger */}
        <div className="border border-slate-200" data-testid="list-shows">
          <div className="px-4 py-2 border-b border-slate-200 text-sm font-semibold">Sendinger</div>
          {loading && <div className="px-4 py-3 text-sm text-slate-500">Laster …</div>}
          {!loading && shows.length === 0 && (
            <div className="px-4 py-3 text-sm text-slate-500" data-testid="text-empty">{"Ingen sendinger ennå. Klikk «Ny sending» for å lage den første."}</div>
          )}
          {shows.map((s) => (
            <div key={s.id} className={`px-4 py-3 border-t border-slate-100 grid grid-cols-12 gap-2 items-center text-sm ${selectedId === s.id ? "bg-slate-50" : ""}`}
                 data-testid={`row-show-${s.id}`}>
              <div className="col-span-3">
                <div className="font-medium">{s.title}</div>
                <div className="text-xs text-slate-500">/live/{s.slug}</div>
              </div>
              <div className="col-span-2 text-xs text-slate-600">{new Date(s.startAt).toLocaleString("no-NO")}</div>
              <div className="col-span-2 text-xs">
                <span className={`px-2 py-0.5 rounded ${s.status === "live" ? "bg-rose-50 text-rose-700" : "bg-slate-50 text-slate-700"}`} data-testid={`status-${s.id}`}>{s.status}</span>
              </div>
              <div className="col-span-2 text-xs text-slate-600">{s.discountCode ?? "—"}</div>
              <div className="col-span-3 flex gap-1 justify-end">
                <button onClick={() => selectShow(s.id)} className="text-xs border border-slate-200 px-2 py-1 rounded" data-testid={`button-select-${s.id}`}>{"Åpne"}</button>
                {s.status !== "live" && (
                  <button onClick={() => setStatus(s.id, "live")} className="text-xs border border-rose-200 text-rose-700 px-2 py-1 rounded" data-testid={`button-go-live-${s.id}`}>{"Gå live"}</button>
                )}
                {s.status === "live" && (
                  <button onClick={() => setStatus(s.id, "ended")} className="text-xs border border-slate-200 px-2 py-1 rounded" data-testid={`button-end-${s.id}`}>Avslutt</button>
                )}
                <button onClick={() => deleteShow(s.id)} className="text-xs border border-slate-200 text-rose-700 px-2 py-1 rounded" data-testid={`button-delete-${s.id}`}>{"Slett"}</button>
              </div>
            </div>
          ))}
        </div>

        {/* Detalj-panel: produktoverlay-kø + summary */}
        {selectedShow && (
          <div className="border border-slate-200 p-4 space-y-4" data-testid="panel-show-detail">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-base font-semibold" data-testid="text-detail-title">{selectedShow.title}</div>
                <div className="text-xs text-slate-500">
                  Start: {new Date(selectedShow.startAt).toLocaleString("no-NO")} ·
                  Slutt: {new Date(selectedShow.endAt).toLocaleString("no-NO")}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 px-2 py-1 rounded" data-testid="text-live-participants">
                  👥 {participants} {"med nå"}
                </span>
                <a href={`/live/${selectedShow.slug}`} target="_blank" rel="noopener noreferrer"
                   className="text-xs border border-slate-200 px-2 py-1 rounded" data-testid="link-preview">{"Forhåndsvis"}</a>
                {/* Task #2379 — manuell trigger for å synke produktene til
                    Bambuser. Adapter faller tilbake til pending_setup hvis
                    api_key mangler. */}
                <button
                  type="button"
                  onClick={syncBambuser}
                  className="text-xs border border-fuchsia-200 bg-fuchsia-50 text-fuchsia-800 px-2 py-1 rounded"
                  data-testid="button-sync-bambuser"
                  title={selectedShow.bambuserShowId
                    ? `Bambuser-show: ${selectedShow.bambuserShowId}`
                    : "Synk til Bambuser"}
                >
                  Synk til Bambuser
                </button>
              </div>
            </div>

            {/* Task #2603 — Replay-klipp: vert/admin laster opp et innspilt
                klipp (mp4/mov) som lenkes til showet via
                `replayVideoPath`. Cleanup-jobben respekterer denne
                referansen, og storefront viser klippet som on-demand-
                replay etter at sendingen er `ended`. */}
            <div className="border border-slate-100 p-3 space-y-2" data-testid="panel-replay-clip">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-700">Replay-klipp</div>
                <div className="text-[11px] text-slate-500">
                  {selectedShow.replayVideoPath
                    ? "Vises på storefronten etter at sendingen er avsluttet"
                    : "Last opp et klipp som on-demand-replay (MP4/MOV, maks 500 MB)"}
                </div>
              </div>
              {selectedShow.replayVideoPath ? (
                <div className="flex items-center gap-2 flex-wrap" data-testid="row-replay-linked">
                  <code className="text-[11px] bg-slate-50 border border-slate-200 px-2 py-1 rounded text-slate-700" data-testid="text-replay-path">
                    {selectedShow.replayVideoPath}
                  </code>
                  <button
                    type="button"
                    onClick={clearReplayClip}
                    disabled={replayBusy}
                    className="text-xs border border-slate-200 text-rose-700 px-2 py-1 rounded disabled:opacity-50"
                    data-testid="button-clear-replay"
                  >
                    Fjern kobling
                  </button>
                  <label className="text-xs border border-slate-200 px-2 py-1 rounded cursor-pointer">
                    Bytt klipp
                    <input
                      type="file"
                      accept="video/mp4,video/quicktime"
                      className="hidden"
                      disabled={replayBusy}
                      data-testid="input-replay-clip-replace"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.currentTarget.value = "";
                        if (f) void uploadReplayClip(f);
                      }}
                    />
                  </label>
                </div>
              ) : (
                <label className="inline-flex items-center gap-2 text-xs border border-slate-200 px-3 py-1.5 rounded cursor-pointer">
                  <span>Last opp klipp</span>
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime"
                    className="hidden"
                    disabled={replayBusy}
                    data-testid="input-replay-clip"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.currentTarget.value = "";
                      if (f) void uploadReplayClip(f);
                    }}
                  />
                </label>
              )}
              {replayBusy && (
                <div className="text-[11px] text-slate-500" data-testid="text-replay-busy">Arbeider …</div>
              )}
              {replayMessage && !replayBusy && (
                <div className="text-[11px] text-emerald-700" data-testid="text-replay-message">{replayMessage}</div>
              )}
            </div>

            {/* Task #2329 — Statistikk pr. show. Tilskuere (unike + total visninger),
                klikk på produkt-overlay, salg (started/completed) og omsetning.
                Refreshes hvert 15. sek mens showet er valgt. */}
            <div className="border border-slate-100" data-testid="panel-show-stats">
              <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-700">Statistikk</div>
                <div className="text-[11px] text-slate-500">
                  {statsLoading ? "Oppdaterer…" : "Tilskuere · klikk · salg"}
                </div>
              </div>
              {!stats ? (
                <div className="px-3 py-3 text-xs text-slate-500" data-testid="text-stats-empty">
                  Ingen tall ennå.
                </div>
              ) : (
                <div className="p-3 space-y-3">
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                    <div className="border border-slate-100 p-2 rounded" data-testid="stat-unique-viewers">
                      <div className="text-[11px] text-slate-500">Unike tilskuere</div>
                      <div className="text-lg font-semibold text-slate-900">{stats.uniqueViewers}</div>
                      <div className="text-[10px] text-slate-400">{stats.views} visninger totalt</div>
                    </div>
                    <div className="border border-slate-100 p-2 rounded" data-testid="stat-product-clicks">
                      <div className="text-[11px] text-slate-500">Produktklikk</div>
                      <div className="text-lg font-semibold text-slate-900">{stats.productClicks}</div>
                      <div className="text-[10px] text-slate-400">{stats.productViews} overlay-visninger</div>
                    </div>
                    <div className="border border-slate-100 p-2 rounded" data-testid="stat-buys-started">
                      <div className="text-[11px] text-slate-500">Kjøp startet</div>
                      <div className="text-lg font-semibold text-slate-900">{stats.buysStarted}</div>
                    </div>
                    <div className="border border-slate-100 p-2 rounded" data-testid="stat-buys-completed">
                      <div className="text-[11px] text-slate-500">Salg fullført</div>
                      <div className="text-lg font-semibold text-emerald-700">{stats.buysCompleted}</div>
                      <div className="text-[10px] text-slate-400">
                        {(stats.conversionRate * 100).toFixed(1)}% konvertering
                      </div>
                    </div>
                    <div className="border border-slate-100 p-2 rounded" data-testid="stat-revenue">
                      <div className="text-[11px] text-slate-500">Omsetning</div>
                      <div className="text-lg font-semibold text-slate-900">{fmtNok(stats.revenueMinor)}</div>
                    </div>
                  </div>
                  {stats.topProducts.length > 0 && (
                    <div className="border border-slate-100" data-testid="list-top-products">
                      <div className="px-2 py-1 border-b border-slate-100 text-[11px] font-semibold text-slate-700">
                        Topp produkter (etter klikk)
                      </div>
                      {stats.topProducts.map((p) => (
                        <div key={p.productSlug}
                             className="px-2 py-1 border-t border-slate-100 text-xs flex items-center justify-between"
                             data-testid={`row-top-product-${p.productSlug}`}>
                          <span className="text-slate-700">{p.productSlug}</span>
                          <span className="text-slate-500">{p.clicks} klikk</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => selectedId && loadStats(selectedId)}
                    className="text-xs border border-slate-200 px-2 py-1 rounded"
                    data-testid="button-refresh-stats"
                  >
                    Oppdater nå
                  </button>
                </div>
              )}
            </div>

            {/* Task #826 — Sanntids-feed: chat, reaksjoner og deltaker-events. */}
            <div className="border border-slate-100" data-testid="panel-live-feed">
              <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-700">Sanntids-feed</div>
                <div className="text-[11px] text-slate-500">Oppdateres hvert 5. sek</div>
              </div>
              <div className="max-h-64 overflow-y-auto" data-testid="list-live-events">
                {/* Heartbeats teller mot deltakerteller, men er for støyete
                    for sanntids-feeden — vi skjuler dem fra visningen. */}
                {(() => {
                  const visible = liveEvents.filter((e) => e.kind !== "heartbeat");
                  if (visible.length === 0) {
                    return (
                      <div className="px-3 py-2 text-xs text-slate-500" data-testid="text-feed-empty">
                        {"Ingen aktivitet ennå."}
                      </div>
                    );
                  }
                  return visible.map((e) => {
                  const md = (e.metadata ?? {}) as { text?: string; emoji?: string };
                  const time = new Date(e.createdAt).toLocaleTimeString("no-NO");
                  const visitor = e.visitorId ? e.visitorId.slice(-4) : "anon";
                  let body: React.ReactNode = null;
                  if (e.kind === "chat") {
                    // Task #2362 — la verten svare på en konkret seer-melding
                    // direkte fra feeden. Knappen forhåndsutfyller `replyingTo`
                    // som vises som sitat over host-chat-input-en.
                    const chatText = String(md.text ?? "");
                    body = (
                      <span className="flex items-center gap-2">
                        <span className="flex-1 min-w-0">
                          <span className="font-medium">💬 chat</span> · {chatText}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReplyingTo({
                            id: e.id,
                            text: chatText,
                            visitorStub: visitor === "anon" ? "" : visitor,
                          })}
                          className="text-[10px] border border-amber-200 bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded hover:bg-amber-100 shrink-0"
                          data-testid={`button-reply-chat-${e.id}`}
                        >
                          ↩ Svar
                        </button>
                      </span>
                    );
                  } else if (e.kind === "reaction") {
                    body = <span><span className="font-medium">{md.emoji ?? "👍"}</span> reaksjon</span>;
                  } else if (e.kind === "view") {
                    body = <span className="text-slate-500">👀 visning</span>;
                  } else if (e.kind === "heartbeat") {
                    body = <span className="text-slate-400">⏱ heartbeat</span>;
                  } else if (e.kind === "product_click") {
                    body = <span>🛒 {"klikk på"} {e.productSlug}</span>;
                  } else if (e.kind === "buy_completed") {
                    body = <span className="text-emerald-700">{"✅ kjøp fullført"}</span>;
                  } else {
                    body = <span className="text-slate-500">{e.kind}{e.productSlug ? ` · ${e.productSlug}` : ""}</span>;
                  }
                  return (
                    <div key={e.id} className="px-3 py-1.5 border-t border-slate-100 text-xs flex items-center gap-2"
                         data-testid={`row-event-${e.id}`}>
                      <span className="text-[11px] text-slate-400 w-16 shrink-0">{time}</span>
                      <span className="text-[11px] text-slate-400 w-12 shrink-0">{visitor}</span>
                      <span className="flex-1 min-w-0">{body}</span>
                    </div>
                  );
                  });
                })()}
              </div>
            </div>

            {/* Task #2117 / #2122 — Manuell cue-publisering. Sender et
                signal til alle storefront-klienter koblet på
                /ws/live?slug=<show.slug> slik at overlays/banner kan
                oppdateres uten reload. Hurtigknappene gjør at verten kan
                trigge typiske cues med ett klikk mens sending pågår. */}
            <div
              className={`border ${selectedShow.status === "live" ? "border-rose-200 bg-rose-50/40" : "border-slate-100"} p-3 space-y-3`}
              data-testid="panel-publish-cue"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-xs font-semibold text-slate-700">Cue-panel</div>
                  <div className="text-[11px] text-slate-500">
                    {selectedShow.status === "live"
                      ? "Send signaler i sanntid til seerne — produkt-spotlight, rabattkode eller status."
                      : "Sendingen er ikke live ennå. Cues kan publiseres, men når kun klienter som lytter på /ws/live."}
                  </div>
                </div>
                <span
                  className="text-[11px] bg-slate-900 text-white px-2 py-1 rounded"
                  title="Antall storefront-klienter koblet på /ws/live for dette showet"
                  data-testid="text-cue-subscribers"
                >
                  📡 {subscribers} mottakere
                </span>
              </div>

              {/* Hurtigknapper */}
              <div className="flex flex-wrap gap-2" data-testid="row-cue-quick">
                {selectedShow.discountCode && (
                  <button
                    type="button"
                    onClick={() => sendCue(
                      "discount_code",
                      { code: selectedShow.discountCode },
                      `rabatt: ${selectedShow.discountCode}`,
                    )}
                    disabled={cueBusy}
                    className="text-xs border border-emerald-200 bg-emerald-50 text-emerald-800 px-2 py-1 rounded disabled:opacity-50"
                    data-testid="button-quick-discount"
                  >
                    🎟 Vis rabattkode «{selectedShow.discountCode}»
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    if (selectedShow.status === "live"
                      && !confirm("Avslutter sendingen for ALLE seere. Fortsette?")) {
                      return;
                    }
                    const ok = await sendCue("status_change", { status: "ended" }, "status: ended");
                    if (ok && selectedShow.status === "live") {
                      await setStatus(selectedShow.id, "ended");
                    }
                  }}
                  disabled={cueBusy}
                  className="text-xs border border-slate-300 bg-white text-slate-800 px-2 py-1 rounded disabled:opacity-50"
                  data-testid="button-quick-end"
                >
                  ⏹ Status: ended
                </button>
                {overlays.slice(0, 3).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => sendCue(
                      "product_spotlight",
                      { productSlug: o.productSlug },
                      `spotlight: ${o.productSlug}`,
                    )}
                    disabled={cueBusy}
                    className="text-xs border border-pink-200 bg-pink-50 text-pink-800 px-2 py-1 rounded disabled:opacity-50"
                    data-testid={`button-quick-spotlight-${o.id}`}
                  >
                    ✨ Spotlight: {o.productName}
                  </button>
                ))}
              </div>

              {/* Hovedskjema */}
              <div className="grid grid-cols-4 gap-2 items-center">
                <select
                  className="border border-slate-200 px-2 py-1 text-sm"
                  value={cueForm.kind}
                  onChange={(e) => setCueForm((f) => ({ ...f, kind: e.target.value as typeof f.kind }))}
                  data-testid="select-cue-kind"
                >
                  <option value="product_spotlight">Produkt-spotlight</option>
                  <option value="discount_code">Rabattkode</option>
                  <option value="status_change">Status-bytte</option>
                  <option value="message">Melding</option>
                </select>
                {cueForm.kind === "product_spotlight" && (
                  overlays.length > 0 ? (
                    <select
                      className="border border-slate-200 px-2 py-1 text-sm col-span-2"
                      value={cueForm.productSlug}
                      onChange={(e) => setCueForm((f) => ({ ...f, productSlug: e.target.value }))}
                      data-testid="select-cue-product"
                    >
                      <option value="">— velg produkt fra sendingen —</option>
                      {overlays.map((o) => (
                        <option key={o.id} value={o.productSlug}>{o.productName} ({o.productSlug})</option>
                      ))}
                    </select>
                  ) : (
                    <div className="col-span-2 text-xs text-slate-500" data-testid="text-cue-no-products">
                      Ingen produkter i sendingen ennå — legg til under «Produkt-overlay».
                    </div>
                  )
                )}
                {cueForm.kind === "discount_code" && (
                  <input
                    className="border border-slate-200 px-2 py-1 text-sm col-span-2"
                    placeholder={selectedShow.discountCode ?? "Rabattkode"}
                    value={cueForm.discountCode}
                    onChange={(e) => setCueForm((f) => ({ ...f, discountCode: e.target.value }))}
                    data-testid="input-cue-discount-code"
                  />
                )}
                {cueForm.kind === "message" && (
                  <input
                    className="border border-slate-200 px-2 py-1 text-sm col-span-2"
                    placeholder="Fri-tekst som vises som banner"
                    value={cueForm.message}
                    onChange={(e) => setCueForm((f) => ({ ...f, message: e.target.value }))}
                    data-testid="input-cue-message"
                  />
                )}
                {cueForm.kind === "status_change" && (
                  <div className="col-span-2 text-xs text-slate-500">
                    Sender et tomt status-signal — storefront re-henter show-status.
                  </div>
                )}
                <button
                  type="button"
                  onClick={publishCue}
                  disabled={cueBusy}
                  className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1 disabled:bg-stone-300`}
                  data-testid="button-publish-cue"
                >
                  {cueBusy ? "Sender…" : "Publiser cue"}
                </button>
              </div>
              {cueLastPublished && (
                <div className="text-[11px] text-emerald-700" data-testid="text-cue-last-published">
                  Sist publisert: {cueLastPublished}
                </div>
              )}
            </div>

            {/* Task #2345 — Verts-chat. Verten kan svare seerne i sanntid;
                meldinger bredkastes på /ws/live som `live:host_chat`. Én
                melding kan pinnes (`live:host_pin`) — den vises som
                banner over chat-strømmen i storefront. */}
            <div className="border border-amber-200 bg-amber-50/40 p-3 space-y-3" data-testid="panel-host-chat">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-xs font-semibold text-slate-700">Vertens chat</div>
                  <div className="text-[11px] text-slate-500">
                    Svar seerne i sanntid. Meldinger vises tydelig annerledes enn vanlig chat. Pin én melding for å holde den synlig.
                  </div>
                </div>
              </div>
              {/* Task #2362 — sitat-preview når verten svarer på en seer-melding. */}
              {replyingTo && (
                <div
                  className="border-l-4 border-amber-400 bg-white px-3 py-2 text-xs flex items-start gap-2"
                  data-testid="panel-reply-preview"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] uppercase tracking-wide text-amber-700 font-semibold">
                      Svarer {replyingTo.visitorStub ? `på ${replyingTo.visitorStub}` : "på seer"}
                    </div>
                    <div className="text-slate-700 truncate" data-testid="text-reply-preview">{replyingTo.text}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="text-[11px] border border-slate-200 px-2 py-0.5 rounded hover:bg-slate-50"
                    data-testid="button-cancel-reply"
                  >
                    Avbryt
                  </button>
                </div>
              )}
              <div className="grid grid-cols-12 gap-2 items-start">
                <input
                  className="border border-slate-200 px-2 py-1 text-sm col-span-3"
                  placeholder="Ditt navn (valgfritt)"
                  maxLength={60}
                  value={hostChatForm.hostName}
                  onChange={(e) => setHostChatForm((f) => ({ ...f, hostName: e.target.value }))}
                  data-testid="input-host-chat-name"
                />
                <input
                  className="border border-slate-200 px-2 py-1 text-sm col-span-6"
                  placeholder="Skriv en melding til seerne…"
                  maxLength={500}
                  value={hostChatForm.text}
                  onChange={(e) => setHostChatForm((f) => ({ ...f, text: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendHostChat(); } }}
                  data-testid="input-host-chat-text"
                />
                <label className="text-xs flex items-center gap-1 col-span-2">
                  <input
                    type="checkbox"
                    checked={hostChatForm.pinned}
                    onChange={(e) => setHostChatForm((f) => ({ ...f, pinned: e.target.checked }))}
                    data-testid="checkbox-host-chat-pin"
                  />
                  Pin denne
                </label>
                <button
                  type="button"
                  onClick={sendHostChat}
                  disabled={hostChatBusy || !hostChatForm.text.trim()}
                  className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1 col-span-1 disabled:bg-stone-300`}
                  data-testid="button-send-host-chat"
                >
                  {hostChatBusy ? "Sender…" : "Send"}
                </button>
              </div>
              <div className="border border-slate-100 bg-white max-h-48 overflow-y-auto" data-testid="list-host-chat">
                {hostChatItems.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-slate-500" data-testid="text-host-chat-empty">
                    Ingen vert-meldinger sendt ennå.
                  </div>
                ) : (
                  hostChatItems.slice().reverse().map((m) => {
                    const isPinned = hostChatPinnedId === m.id;
                    return (
                      <div
                        key={m.id}
                        className={`px-3 py-2 border-t border-slate-100 text-xs flex items-start gap-2 ${isPinned ? "bg-amber-100/60" : ""}`}
                        data-testid={`row-host-chat-${m.id}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="text-[10px] uppercase tracking-wide text-amber-800 font-semibold">
                            {m.hostName ?? "Vert"} · {new Date(m.createdAt).toLocaleTimeString("no-NO")}
                            {isPinned && <span className="ml-2 text-amber-900">📌 pinnet</span>}
                          </div>
                          {/* Task #2362 — sitat når meldingen er et svar. */}
                          {m.replyTo && (
                            <div
                              className="border-l-2 border-amber-300 pl-2 my-1 text-[11px] text-slate-500 italic truncate"
                              data-testid={`text-host-reply-${m.id}`}
                            >
                              {m.replyTo.visitorId ? `${m.replyTo.visitorId}: ` : ""}{m.replyTo.text}
                            </div>
                          )}
                          <div className="text-slate-800">{m.text}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => pinHostMessage(m.id, !isPinned)}
                          className="text-[11px] border border-slate-200 px-2 py-0.5 rounded hover:bg-slate-50"
                          data-testid={`button-toggle-pin-${m.id}`}
                        >
                          {isPinned ? "Fjern pin" : "Pin"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="text-sm font-semibold">Produkt-overlay (timeline)</div>
            <div className="border border-slate-100" data-testid="list-overlays">
              {overlays.length === 0 && (
                <div className="px-3 py-2 text-xs text-slate-500" data-testid="text-empty-overlays">{"Ingen produkter lagt til ennå."}</div>
              )}
              {overlays.map((o) => (
                <div key={o.id} className="grid grid-cols-12 gap-2 px-3 py-2 border-t border-slate-100 text-xs items-center"
                     data-testid={`row-overlay-${o.id}`}>
                  <div className="col-span-3">{o.productName}</div>
                  <div className="col-span-2 text-slate-500">{o.productSlug}</div>
                  <div className="col-span-2">{fmtNok(o.priceMinor)}</div>
                  <div className="col-span-2">cue: {o.cueAtSec}s · {o.durationSec}s</div>
                  <div className="col-span-1">{o.pinned ? "📌" : ""}</div>
                  <div className="col-span-2 text-right">
                    <button onClick={() => deleteOverlay(o.id)} className="border border-slate-200 text-rose-700 px-2 py-1 rounded" data-testid={`button-delete-overlay-${o.id}`}>Fjern</button>
                  </div>
                </div>
              ))}
            </div>

            <div className="border border-slate-100 p-3 space-y-2" data-testid="form-add-overlay">
              <div className="text-xs font-semibold text-slate-700">Legg til produkt-overlay</div>
              <div className="text-xs text-slate-500">
                Navn, pris og bilde leses fra produkt-katalogen — du oppgir kun katalog-slug.
              </div>
              <div className="grid grid-cols-4 gap-2">
                <input className="border border-slate-200 px-2 py-1 text-sm" placeholder="Produkt-slug fra katalog" value={overlayForm.productSlug}
                  onChange={(e) => setOverlayForm((f) => ({ ...f, productSlug: e.target.value }))} data-testid="input-overlay-slug" />
                <input className="border border-slate-200 px-2 py-1 text-sm" placeholder={"Live-pris i øre (valgfri)"} type="number" value={overlayForm.priceMinor || ""}
                  onChange={(e) => setOverlayForm((f) => ({ ...f, priceMinor: Number(e.target.value) }))} data-testid="input-overlay-price" />
                <input className="border border-slate-200 px-2 py-1 text-sm" placeholder="cue-tid (sek)" type="number" value={overlayForm.cueAtSec || ""}
                  onChange={(e) => setOverlayForm((f) => ({ ...f, cueAtSec: Number(e.target.value) }))} data-testid="input-overlay-cue" />
                <input className="border border-slate-200 px-2 py-1 text-sm" placeholder="Varighet (sek)" type="number" value={overlayForm.durationSec || ""}
                  onChange={(e) => setOverlayForm((f) => ({ ...f, durationSec: Number(e.target.value) }))} data-testid="input-overlay-duration" />
                <label className="text-xs flex items-center gap-1">
                  <input type="checkbox" checked={overlayForm.pinned}
                    onChange={(e) => setOverlayForm((f) => ({ ...f, pinned: e.target.checked }))} data-testid="checkbox-overlay-pinned" />
                  Pinned (alltid synlig)
                </label>
                <button onClick={addOverlay} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1`} data-testid="button-add-overlay">+ Legg til</button>
              </div>
            </div>

            <div className="border border-slate-100 p-3 space-y-2" data-testid="panel-summary">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-700">{"Etter-show-rapport"}</div>
                <button onClick={generateSummary} className="text-xs border border-slate-200 px-2 py-1 rounded" data-testid="button-generate-summary">{"Generer rapport"}</button>
              </div>
              {selectedShow.postShowSummary?.summary ? (
                <div className="text-xs text-slate-700" data-testid="text-summary">{selectedShow.postShowSummary.summary}</div>
              ) : (
                <div className="text-xs text-slate-500" data-testid="text-summary-empty">{"Ingen rapport generert ennå."}</div>
              )}
            </div>
          </div>
        )}

        <div className="text-xs text-slate-500" data-testid="text-help">
          Tips: Hvis fronten mangler Vipps eller Apple Pay-PSP, koble den på under Koblinger → Betalinger først. Funksjonen
          krever at storefront-flagget <code>live_shopping</code> er aktivert per front.
          {selectedShow ? <> · Lokal-tider parses som: <code>{toLocalInput(selectedShow.startAt)}</code></> : null}
        </div>
      </div>
    </NerveShell>
  );
}
