// Task #1718 — Tester for gavekort-kvittering (CSV/PDF).
//
// Dekker:
//   - Enhetstester for `buildGiftCardReceiptCsv`: rekkefølge (eldste
//     først), signerte beløp (+/-) og at ordre-ref-kolonnen reflekterer
//     transaksjonens orderRef.
//   - Integrasjonstester for kunde-portalens nedlastings-endepunkter:
//     happy path for både CSV og PDF, og 404 når en innlogget kunde
//     prøver å hente et annet kort.
//   - Smoke: `Content-Disposition` har datostemplet filnavn
//     (`gavekort-GC-XXXX-YYYY-MM-DD.csv|.pdf`).

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import {
  buildGiftCardReceiptCsv,
  maskFilenameToken,
  type ReceiptCard,
  type ReceiptTransaction,
} from "./gift-card-receipt";

// ---------------------------------------------------------------------------
// Enhetstester for buildGiftCardReceiptCsv
// ---------------------------------------------------------------------------

describe("buildGiftCardReceiptCsv", () => {
  const card: ReceiptCard = {
    id: "card-1",
    code: "GC-ABCD-EFGH-JKLM",
    initialBalanceOre: 50000,
    currentBalanceOre: 17500,
    status: "active",
    issuedAt: new Date("2026-01-01T10:00:00Z"),
    expiresAt: new Date("2027-01-01T10:00:00Z"),
  };

  const txs: ReceiptTransaction[] = [
    // Sender bevisst i feil rekkefølge for å sjekke at builderen sorterer.
    {
      id: "t-redeem-2",
      kind: "redeem",
      amountOre: -20000,
      balanceAfterOre: 17500,
      orderRef: "WC-1002",
      note: null,
      createdAt: new Date("2026-03-10T09:00:00Z"),
    },
    {
      id: "t-issue",
      kind: "issue",
      amountOre: 50000,
      balanceAfterOre: 50000,
      orderRef: null,
      note: "Utstedt",
      createdAt: new Date("2026-01-01T10:00:00Z"),
    },
    {
      id: "t-redeem-1",
      kind: "redeem",
      amountOre: -12500,
      balanceAfterOre: 37500,
      orderRef: "WC-1001",
      note: null,
      createdAt: new Date("2026-02-05T12:00:00Z"),
    },
    {
      id: "t-refund",
      kind: "refund",
      amountOre: 0,
      balanceAfterOre: 17500,
      orderRef: "WC-1001",
      note: "Null-justering",
      createdAt: new Date("2026-04-01T08:00:00Z"),
    },
  ];

  const csv = buildGiftCardReceiptCsv(card, txs);
  const lines = csv.split("\n");

  it("avsluttes med trailing newline", () => {
    assert.equal(csv.endsWith("\n"), true);
  });

  it("har header-rad med riktige kolonner", () => {
    // Linjer som starter med # er metadata; finn header-en.
    const headerIdx = lines.findIndex((l) => l.startsWith('"Dato"'));
    assert.ok(headerIdx > 0, "Forventet header-rad");
    assert.equal(
      lines[headerIdx],
      '"Dato","Type","Beløp (kr)","Saldo etter (kr)","Ordre-ref","Notat"',
    );
  });

  it("sorterer transaksjoner kronologisk (eldste først)", () => {
    const headerIdx = lines.findIndex((l) => l.startsWith('"Dato"'));
    const dataLines = lines.slice(headerIdx + 1).filter((l) => l.length > 0);
    assert.equal(dataLines.length, 4);
    // Forventet rekkefølge basert på createdAt: issue → redeem-1 →
    // redeem-2 → refund. Sjekk via Type- og Ordre-ref-kolonnene.
    assert.match(dataLines[0]!, /"Utstedt"/);
    assert.match(dataLines[1]!, /"Brukt".*"WC-1001"/);
    assert.match(dataLines[2]!, /"Brukt".*"WC-1002"/);
    assert.match(dataLines[3]!, /"Refundert".*"WC-1001"/);
  });

  it("bruker signerte beløp (+/-) på beløp-kolonnen", () => {
    const headerIdx = lines.findIndex((l) => l.startsWith('"Dato"'));
    const dataLines = lines.slice(headerIdx + 1).filter((l) => l.length > 0);
    // Issue: positivt beløp → "+"
    assert.match(dataLines[0]!, /"\+500,00"/);
    // Redeem: negativt → "-"
    assert.match(dataLines[1]!, /"-125,00"/);
    assert.match(dataLines[2]!, /"-200,00"/);
    // 0-beløp → ingen prefiks (verken + eller -)
    assert.match(dataLines[3]!, /"0,00"/);
  });

  it("ordre-ref-kolonnen reflekterer transaksjonens orderRef", () => {
    const headerIdx = lines.findIndex((l) => l.startsWith('"Dato"'));
    const dataLines = lines.slice(headerIdx + 1).filter((l) => l.length > 0);
    // Issue har null orderRef → tom streng. Slutten av raden er
    // ,"<orderRef>","<note>" — sjekk eksplisitt at orderRef er tom.
    assert.match(dataLines[0]!, /,"","Utstedt"$/);
    // Redeem-1 har WC-1001.
    assert.match(dataLines[1]!, /,"WC-1001",/);
    // Redeem-2 har WC-1002.
    assert.match(dataLines[2]!, /,"WC-1002",/);
    // Refund har WC-1001 igjen (samme ordre).
    assert.match(dataLines[3]!, /,"WC-1001",/);
  });

  it("inkluderer maskert kortkode + saldo i metadata-headeren", () => {
    assert.ok(lines.some((l) => l === "# Gavekort: GC-ABCD-****-****"));
    assert.ok(lines.some((l) => l.startsWith("# Opprinnelig saldo: 500,00 kr")));
    assert.ok(lines.some((l) => l.startsWith("# Nåværende saldo: 175,00 kr")));
  });
});

describe("maskFilenameToken", () => {
  it("returnerer kun GC-XXXX-prefiksen (ikke hele koden)", () => {
    assert.equal(maskFilenameToken("GC-ABCD-EFGH-JKLM"), "GC-ABCD");
  });
  it("returnerer GC for unormalt korte koder", () => {
    assert.equal(maskFilenameToken("GC-AB"), "GC");
  });
});

// ---------------------------------------------------------------------------
// Integrasjonstester (krever DATABASE_URL)
// ---------------------------------------------------------------------------

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

describe("Task #1718 — gift-card receipt routes", { skip: SKIP }, () => {
  let registerCustomerPortalRoutes: typeof import("../routes/customer-portal").registerCustomerPortalRoutes;
  let svc: typeof import("./gift-card-balance-service");
  let db: typeof import("../db").db;
  let customers: typeof import("@shared/schema").customers;
  let giftCards: typeof import("@shared/schema").giftCards;
  let giftCardTransactions: typeof import("@shared/schema").giftCardTransactions;

  const RUN_ID = `t1718_${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
  const createdCustomerIds: string[] = [];
  const createdGiftCardIds: string[] = [];

  function makeApp(customerId: string | null): express.Express {
    const app = express();
    app.use(express.json());
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const r = req as Request & {
        session?: Record<string, unknown> & {
          regenerate?: (cb: (err?: unknown) => void) => void;
          save?: (cb: (err?: unknown) => void) => void;
        };
        sessionID?: string;
      };
      const state: Record<string, unknown> = {};
      if (customerId) state.customerId = customerId;
      r.session = Object.assign(state, {
        regenerate(cb: (err?: unknown) => void) { cb(); },
        save(cb: (err?: unknown) => void) { cb(); },
      });
      r.sessionID = `sess-${Math.random().toString(36).slice(2)}`;
      next();
    });
    registerCustomerPortalRoutes(app);
    return app;
  }

  interface BinResponse {
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: Buffer;
  }

  async function requestRaw(app: express.Express, path: string): Promise<BinResponse> {
    return new Promise((resolve, reject) => {
      const server = app.listen(0, () => {
        const port = (server.address() as { port: number }).port;
        const req = http.request({ host: "127.0.0.1", port, path, method: "GET" }, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers as Record<string, string | string[] | undefined>,
              body: Buffer.concat(chunks),
            });
          });
          res.on("error", (err) => { server.close(); reject(err); });
        });
        req.on("error", (err) => { server.close(); reject(err); });
        req.end();
      });
    });
  }

  let ownerId: string;
  let strangerId: string;
  let cardId: string;

  before(async () => {
    ({ registerCustomerPortalRoutes } = await import("../routes/customer-portal"));
    svc = await import("./gift-card-balance-service");
    ({ db } = await import("../db"));
    const schema = await import("@shared/schema");
    customers = schema.customers;
    giftCards = schema.giftCards;
    giftCardTransactions = schema.giftCardTransactions;

    const ensure = await import("./gift-card-balance-ensure");
    await ensure.ensureGiftCardBalanceTables();

    const phoneOwner = `+47${String(40_000_000 + (Date.now() % 50_000_000)).padStart(8, "0")}`;
    const phoneStranger = `+47${String(40_000_000 + ((Date.now() + 1) % 50_000_000)).padStart(8, "0")}`;

    const [owner] = await db.insert(customers).values({
      phone: phoneOwner,
      email: `gc-receipt-owner-${RUN_ID}@example.test`,
      firstName: "Eier",
      lastName: "Test",
    }).returning();
    const [stranger] = await db.insert(customers).values({
      phone: phoneStranger,
      email: `gc-receipt-stranger-${RUN_ID}@example.test`,
      firstName: "Fremmed",
      lastName: "Test",
    }).returning();

    ownerId = owner.id;
    strangerId = stranger.id;
    createdCustomerIds.push(owner.id, stranger.id);

    const card = await svc.issueGiftCard({
      amountOre: 50000,
      customerId: owner.id,
      issueSource: "test_t1718",
      sourceId: `seed-${RUN_ID}`,
    });
    cardId = card.id;
    createdGiftCardIds.push(card.id);

    // Trigg en redeem så transaksjons-listen har > 1 rad å rapportere.
    const r = await svc.reserveRedemption({ code: card.code, amountOre: 12500, frontId: null });
    await svc.finalizeRedemption(r.reservationToken, "00000000-0000-0000-0000-000000001718");
  });

  after(async () => {
    if (createdGiftCardIds.length > 0) {
      try { await db.delete(giftCardTransactions).where(inArray(giftCardTransactions.giftCardId, createdGiftCardIds)); } catch { /* ignore */ }
      try { await db.delete(giftCards).where(inArray(giftCards.id, createdGiftCardIds)); } catch { /* ignore */ }
    }
    if (createdCustomerIds.length > 0) {
      try { await db.delete(customers).where(inArray(customers.id, createdCustomerIds)); } catch { /* ignore */ }
    }
  });

  it("happy path: kortets eier kan laste ned CSV-kvittering", async () => {
    const app = makeApp(ownerId);
    const res = await requestRaw(app, `/api/customer-portal/gift-cards/${cardId}/usage.csv`);
    assert.equal(res.status, 200);
    const ct = String(res.headers["content-type"] ?? "");
    assert.match(ct, /text\/csv/);
    assert.match(ct, /charset=utf-8/);
    const cd = String(res.headers["content-disposition"] ?? "");
    // Smoke: filnavn med datestamp og GC-prefiks.
    assert.match(cd, /attachment; filename="gavekort-GC-[A-Z0-9]+-\d{4}-\d{2}-\d{2}\.csv"/);
    const text = res.body.toString("utf8");
    // Excel-BOM + CRLF.
    assert.equal(text.charCodeAt(0), 0xfeff, "Forventet UTF-8 BOM først");
    assert.match(text, /\r\n/);
    // Innhold: header + minst én transaksjons-rad.
    assert.match(text, /"Dato","Type","Beløp \(kr\)"/);
    assert.match(text, /"Brukt"/);
  });

  it("happy path: kortets eier kan laste ned PDF-kvittering", async () => {
    const app = makeApp(ownerId);
    const res = await requestRaw(app, `/api/customer-portal/gift-cards/${cardId}/usage.pdf`);
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "application/pdf");
    const cd = String(res.headers["content-disposition"] ?? "");
    assert.match(cd, /attachment; filename="gavekort-GC-[A-Z0-9]+-\d{4}-\d{2}-\d{2}\.pdf"/);
    // PDF starter alltid med "%PDF-".
    assert.equal(res.body.slice(0, 5).toString("ascii"), "%PDF-");
  });

  it("404: en annen innlogget kunde får ikke laste ned CSV", async () => {
    const app = makeApp(strangerId);
    const res = await requestRaw(app, `/api/customer-portal/gift-cards/${cardId}/usage.csv`);
    assert.equal(res.status, 404);
  });

  it("404: en annen innlogget kunde får ikke laste ned PDF", async () => {
    const app = makeApp(strangerId);
    const res = await requestRaw(app, `/api/customer-portal/gift-cards/${cardId}/usage.pdf`);
    assert.equal(res.status, 404);
  });

  it("401: uinnlogget request avvises", async () => {
    const app = makeApp(null);
    const res = await requestRaw(app, `/api/customer-portal/gift-cards/${cardId}/usage.csv`);
    assert.equal(res.status, 401);
  });
});
