// Task #2203 — Tester for AI-forslag-endepunktet:
//
// 1. SSE-strømmen returnerer både `delta`- og `done`-events i riktig
//    rekkefølge (cache-hit-grenen, så vi kan mocke ut OpenAI helt).
// 2. p50/p95-statistikken regnes ut riktig fra lagrede samples og
//    flagger SLO-brudd når p95 > 2 s.
//
// Kjøres med node:test via `bash scripts/run-tests.sh`. Hopper over om
// DATABASE_URL ikke er satt, fordi latency-stats krever ekte DB.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import {
  registerAdminArticleSuggestionsRoutes,
  _resetSuggestionCacheForTests,
  _seedSuggestionCacheForTests,
} from "../admin-articles-suggestions";
import {
  _resetLatencyForTests,
  getLatencyStats,
  getLatencyBuckets,
  recordLatencySample,
} from "../../services/ai-suggestion-latency";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

function makeAdminApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role: "superadmin",
      frontId: null,
    };
    (req as Request & { user?: { id?: string; username?: string } }).user = {
      id: "test-admin",
      username: "test-admin",
    };
    next();
  });
  registerAdminArticleSuggestionsRoutes(app);
  return app;
}

interface RawResponse {
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}

function rawRequest(
  app: express.Express,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body === undefined ? null : JSON.stringify(body);
      const headers: Record<string, string | number> = { Accept: "*/*" };
      if (data !== null) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = Buffer.byteLength(data);
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              body: buf,
              headers: res.headers,
            });
          });
        },
      );
      req.on("error", (err) => {
        server.close();
        reject(err);
      });
      if (data !== null) req.write(data);
      req.end();
    });
  });
}

function parseSseEvents(raw: string): Array<{ event: string; data: unknown }> {
  const out: Array<{ event: string; data: unknown }> = [];
  for (const block of raw.split("\n\n")) {
    if (!block.trim()) continue;
    let event = "message";
    let dataLine = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice("event: ".length).trim();
      else if (line.startsWith("data: ")) dataLine = line.slice("data: ".length);
    }
    let data: unknown = dataLine;
    try { data = JSON.parse(dataLine); } catch { /* keep raw */ }
    out.push({ event, data });
  }
  return out;
}

describe("admin-articles-suggestions: SSE returnerer delta + done", () => {
  before(() => {
    _resetSuggestionCacheForTests();
  });
  after(() => {
    _resetSuggestionCacheForTests();
  });

  it("cache-hit-grenen sender både `delta` og `done` i SSE-strømmen", async () => {
    // Forhåndsfyll cachen direkte (uten OpenAI-rundtur) så vi
    // verifiserer SSE-formatet deterministisk.
    _seedSuggestionCacheForTests(
      "art-cached",
      "headline",
      "Test-prompt for SSE-verifisering",
      "Forhåndsgenerert tittel-forslag",
    );

    const app = makeAdminApp();
    const sse = await rawRequest(app, "POST", "/api/admin/articles/art-cached/suggestions", {
      field: "headline",
      prompt: "Test-prompt for SSE-verifisering",
      stream: true,
    });
    assert.equal(sse.status, 200);
    assert.match(String(sse.headers["content-type"] ?? ""), /text\/event-stream/);
    const events = parseSseEvents(sse.body);
    const types = events.map((e) => e.event);
    assert.ok(types.includes("delta"), `forventet 'delta' i events: ${types.join(",")}`);
    assert.ok(types.includes("done"), `forventet 'done' i events: ${types.join(",")}`);
    assert.ok(
      types.indexOf("done") > types.indexOf("delta"),
      "`done` må komme etter `delta`",
    );

    const deltaEvent = events.find((e) => e.event === "delta");
    const doneEvent = events.find((e) => e.event === "done");
    assert.equal(
      (deltaEvent?.data as { text?: string } | undefined)?.text,
      "Forhåndsgenerert tittel-forslag",
    );
    assert.equal(
      (doneEvent?.data as { cached?: boolean } | undefined)?.cached,
      true,
    );
  });
});

describe("ai-suggestion-latency: p50/p95 + SLO-flagg", { skip: SKIP }, () => {
  beforeEach(async () => {
    await _resetLatencyForTests();
  });
  after(async () => {
    await _resetLatencyForTests();
  });

  it("regner ut p50 og p95 fra lagrede samples", async () => {
    // Skriv 20 samples: 10 raske (500 ms) og 10 trege (1500 ms).
    for (let i = 0; i < 10; i++) {
      await recordLatencySample({ field: "headline", totalMs: 500, ttftMs: 100 });
    }
    for (let i = 0; i < 10; i++) {
      await recordLatencySample({ field: "headline", totalMs: 1500, ttftMs: 300 });
    }
    const stats = await getLatencyStats(60);
    assert.ok(stats.count >= 20, `forventet >= 20, fikk ${stats.count}`);
    // Medianen ligger blant 500-bucketen.
    assert.ok(stats.p50Ms <= 1000, `p50 ${stats.p50Ms} skal være <= 1000`);
    // p95 ligger blant 1500-bucketen.
    assert.ok(stats.p95Ms <= 1500, `p95 ${stats.p95Ms} skal være <= 1500`);
    // Innenfor SLO.
    assert.equal(stats.p50Breach, false);
    assert.equal(stats.p95Breach, false);
  });

  it("flagger p95-brudd når halen overstiger 2 s", async () => {
    for (let i = 0; i < 18; i++) {
      await recordLatencySample({ field: "seo", totalMs: 800 });
    }
    for (let i = 0; i < 2; i++) {
      await recordLatencySample({ field: "seo", totalMs: 4000 });
    }
    const stats = await getLatencyStats(60);
    assert.ok(stats.count >= 20, `forventet >= 20, fikk ${stats.count}`);
    assert.equal(stats.p95Breach, true);
    assert.ok(stats.p95Ms >= 2000, `p95 skal være >= 2000, var ${stats.p95Ms}`);
  });

  // Task #2209 — Trend-buckets-endepunktet skal validere query og
  // returnere bucket-payload.
  it("GET /latency-buckets returnerer payload og clamper ugyldig query", async () => {
    for (let i = 0; i < 5; i++) {
      await recordLatencySample({ field: "headline", totalMs: 700 });
    }
    const app = makeAdminApp();
    const ok = await rawRequest(
      app,
      "GET",
      "/api/admin/articles/suggestions/latency-buckets?windowMinutes=60&bucketMinutes=15",
    );
    assert.equal(ok.status, 200);
    const body = JSON.parse(ok.body) as {
      windowMinutes: number;
      bucketMinutes: number;
      sloP95Ms: number;
      buckets: Array<{ count: number; p50Ms: number; p95Ms: number }>;
    };
    assert.equal(body.windowMinutes, 60);
    assert.equal(body.bucketMinutes, 15);
    assert.equal(body.sloP95Ms, 2000);
    assert.equal(body.buckets.length, 4);

    // Ugyldig query (negative tall) skal falle tilbake til defaults.
    const fallback = await rawRequest(
      app,
      "GET",
      "/api/admin/articles/suggestions/latency-buckets?windowMinutes=-5&bucketMinutes=abc",
    );
    assert.equal(fallback.status, 200);
    const fb = JSON.parse(fallback.body) as { windowMinutes: number; bucketMinutes: number };
    assert.equal(fb.windowMinutes, 24 * 60);
    assert.equal(fb.bucketMinutes, 60);
  });

  // Task #2209 — Trend-buckets for sparkline.
  it("getLatencyBuckets returnerer en bøtte pr. interval med p50/p95", async () => {
    for (let i = 0; i < 6; i++) {
      await recordLatencySample({ field: "headline", totalMs: 600 });
    }
    for (let i = 0; i < 4; i++) {
      await recordLatencySample({ field: "headline", totalMs: 2400 });
    }
    const result = await getLatencyBuckets(60, 60);
    assert.equal(result.bucketMinutes, 60);
    assert.equal(result.sloP95Ms, 2000);
    assert.ok(result.buckets.length >= 1, "skal ha minst én bøtte");
    const filled = result.buckets.filter((b) => b.count > 0);
    assert.ok(filled.length >= 1, "minst én bøtte skal ha samples");
    const total = filled.reduce((a, b) => a + b.count, 0);
    assert.ok(total >= 10, `forventet >= 10 samples i bøttene, fikk ${total}`);
    // Den nyeste bøtta inneholder samples fra denne testen og skal ha
    // p95 over SLO-grensen pga. de 2400 ms-samplene.
    const last = result.buckets[result.buckets.length - 1];
    assert.ok(last.p95Ms >= 2000, `p95 i siste bøtte ${last.p95Ms}`);
  });
});
