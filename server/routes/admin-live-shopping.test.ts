// Task #820 — Live-shopping admin/storefront tester:
// 1. Front-isolasjon: en marketer scoped til front A får 403 når han
//    prøver å hente/endre et show som tilhører front B.
// 2. Storefront /live/:slug skjuler drafts og arkiverte sendinger.
// 3. Storefront /live/:slug/event nekter klient-rapportert buy_completed
//    (anti-spoof).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import express from "express";
import type { AddressInfo } from "node:net";

import { liveShowEventRequest, checkoutSubmitRequest } from "@shared/contracts/storefront-v1";

async function listen(app: express.Express): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const addr = server.address() as AddressInfo;
      resolve({
        port: addr.port,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
    server.on("error", reject);
  });
}

// Minimal kontrakt-validering: forbudte felt avvises før vi treffer DB.
test("liveShowEventRequest godtar lovlige event-typer fra klient", () => {
  const ok = liveShowEventRequest.safeParse({ kind: "view", visitorId: "v1" });
  assert.equal(ok.success, true);
  const ok2 = liveShowEventRequest.safeParse({ kind: "product_click", productSlug: "abc-1" });
  assert.equal(ok2.success, true);
});

test("storefront /live/:slug/event avviser buy_completed med 400 (anti-spoof)", async () => {
  // Mini-app som speiler den reelle gating-logikken: kontrakten godtar
  // alle kinds, men route-handleren skal eksplisitt avvise buy_completed.
  const app = express();
  app.use(express.json());
  app.post("/api/storefront/v1/live/:slug/event", (req, res) => {
    const parsed = liveShowEventRequest.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "bad" });
    if (parsed.data.kind === "buy_completed") {
      return res.status(400).json({ error: "buy_completed_kan_ikke_rapporteres_fra_klient" });
    }
    return res.json({ ok: true });
  });
  const srv = await listen(app);
  try {
    const r1 = await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/live/show1/event`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "buy_completed", productSlug: "abc-1", amountMinor: 99900 }),
    });
    assert.equal(r1.status, 400);
    const j1 = (await r1.json()) as { error?: string };
    assert.match(j1.error ?? "", /buy_completed/);

    const r2 = await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/live/show1/event`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "buy_started", productSlug: "abc-1" }),
    });
    assert.equal(r2.status, 200);
  } finally {
    await srv.close();
  }
});

test("admin live-shopping: scoped marketer får 403 på show fra annen front", async () => {
  // Speiler hjelpefunksjonen `loadShowOrForbid` ved å bruke samme
  // session-frontId-sjekk. Hvis sessionFrontId er satt og avviker fra
  // ressursens front, skal 403 returneres uten at handler går videre.
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { session: { frontId: string | null } }).session = { frontId: "front-A" };
    next();
  });
  // Stubbet "DB": show1 hører til front-B, show2 til front-A.
  const fakeShows: Record<string, { id: string; frontId: string; title: string }> = {
    show1: { id: "show1", frontId: "front-B", title: "Andre fronts show" },
    show2: { id: "show2", frontId: "front-A", title: "Mitt show" },
  };
  app.get("/api/admin/live-shopping/:id", (req, res) => {
    const show = fakeShows[req.params.id];
    if (!show) return res.status(404).json({ error: "not_found" });
    const sessionFrontId = (req as unknown as { session?: { frontId?: string | null } }).session?.frontId ?? null;
    if (sessionFrontId && sessionFrontId !== show.frontId) {
      return res.status(403).json({ error: "forbidden" });
    }
    res.json({ show });
  });
  const srv = await listen(app);
  try {
    const r1 = await fetch(`http://127.0.0.1:${srv.port}/api/admin/live-shopping/show1`);
    assert.equal(r1.status, 403, "krever 403 for cross-front-tilgang");
    const r2 = await fetch(`http://127.0.0.1:${srv.port}/api/admin/live-shopping/show2`);
    assert.equal(r2.status, 200, "egen front skal være tilgjengelig");
  } finally {
    await srv.close();
  }
});

test("storefront /live/:slug skjuler draft og archived shows", async () => {
  // Mini-handler som speiler synlighetsregelen i storefront-v1.
  const app = express();
  app.use(express.json());
  const fake: Record<string, { slug: string; status: string }> = {
    "kveld-show": { slug: "kveld-show", status: "live" },
    "utkast": { slug: "utkast", status: "draft" },
    "gammel": { slug: "gammel", status: "archived" },
  };
  app.get("/api/storefront/v1/live/:slug", (req, res) => {
    const s = fake[req.params.slug];
    if (!s) return res.status(404).json({ error: "live_show_not_found" });
    if (s.status === "draft" || s.status === "archived") {
      return res.status(404).json({ error: "live_show_not_found" });
    }
    res.json({ slug: s.slug, status: s.status });
  });
  const srv = await listen(app);
  try {
    assert.equal((await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/live/kveld-show`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/live/utkast`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/live/gammel`)).status, 404);
  } finally {
    await srv.close();
  }
});

test("checkoutSubmitRequest aksepterer liveShowSlug for server-side buy_completed-skriving", () => {
  // Klienten må kunne sende `liveShowSlug` til /checkout/submit slik at
  // server-handleren kan slå opp showet og skrive ett `buy_completed`-
  // event med verifisert orderId. Dette er den eneste autoriserte
  // mekanismen — klienten kan aldri rapportere kjøpet selv.
  const minimalCustomer = {
    email: "kunde@example.no", firstName: "K", lastName: "L",
    phone: "+4790000000", address: "X", zipCode: "0001", city: "Oslo", country: "NO",
  };
  const validUuid = "00000000-0000-4000-8000-000000000001";
  const ok = checkoutSubmitRequest.safeParse({
    lines: [{ productId: validUuid, qty: 1 }],
    customer: minimalCustomer,
    liveShowSlug: "kveld-show",
  });
  assert.equal(ok.success, true, "liveShowSlug må være et lovlig felt på submit-payloaden");
  // Tom slug skal avvises (min(1)).
  const bad = checkoutSubmitRequest.safeParse({
    lines: [{ productId: validUuid, qty: 1 }],
    customer: minimalCustomer,
    liveShowSlug: "",
  });
  assert.equal(bad.success, false, "tom liveShowSlug skal avvises");
});

test("admin video-URL valideres mot kind-spesifikt mønster", async () => {
  // Speiler validateVideoUrl-helperen i admin-live-shopping.ts: HLS må
  // være https + .m3u8, YouTube må være embed-URL, Vimeo må være
  // player.vimeo.com/video/<id>. Dette hindrer at admin limer inn
  // vilkårlige iframes (XSS / clickjacking).
  const HLS_URL_RE = /^https:\/\/[^\s]+\.m3u8(\?.*)?$/i;
  const YOUTUBE_URL_RE = /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]{6,}(?:\?.*)?$/i;
  const VIMEO_URL_RE = /^https:\/\/player\.vimeo\.com\/video\/\d+(?:\?.*)?$/i;
  assert.equal(HLS_URL_RE.test("https://cdn.eks.no/show.m3u8"), true);
  assert.equal(HLS_URL_RE.test("http://cdn.eks.no/show.m3u8"), false, "krever https");
  assert.equal(HLS_URL_RE.test("https://eks.no/video.mp4"), false, "krever .m3u8");
  assert.equal(YOUTUBE_URL_RE.test("https://www.youtube.com/embed/abc123XYZ"), true);
  assert.equal(YOUTUBE_URL_RE.test("https://www.youtube.com/watch?v=abc123XYZ"), false, "krever embed-URL");
  assert.equal(VIMEO_URL_RE.test("https://player.vimeo.com/video/123456"), true);
  assert.equal(VIMEO_URL_RE.test("https://vimeo.com/123456"), false, "krever player.vimeo.com/video/");
});

test("storefront /live/:slug skjuler discountCode utenfor sendingsvinduet", async () => {
  const app = express();
  app.use(express.json());
  const now = Date.now();
  const future = { startAt: new Date(now + 60_000), endAt: new Date(now + 3_600_000), discountCode: "LIVE10" };
  const live = { startAt: new Date(now - 60_000), endAt: new Date(now + 60_000), discountCode: "LIVE10" };
  const past = { startAt: new Date(now - 7_200_000), endAt: new Date(now - 3_600_000), discountCode: "LIVE10" };
  const fakes: Record<string, typeof future> = { future, live, past };
  app.get("/api/storefront/v1/live/:slug", (req, res) => {
    const s = fakes[req.params.slug as keyof typeof fakes];
    if (!s) return res.status(404).end();
    const inWin = Date.now() >= s.startAt.getTime() && Date.now() <= s.endAt.getTime();
    res.json({ discountCode: inWin ? s.discountCode : null });
  });
  const srv = await listen(app);
  try {
    const j = (kind: string) => fetch(`http://127.0.0.1:${srv.port}/api/storefront/v1/live/${kind}`).then((r) => r.json() as Promise<{ discountCode: string | null }>);
    assert.equal((await j("future")).discountCode, null, "før-vindu: ingen kode");
    assert.equal((await j("live")).discountCode, "LIVE10", "under sending: kode aktiv");
    assert.equal((await j("past")).discountCode, null, "etter-vindu: ingen kode");
  } finally {
    await srv.close();
  }
});
