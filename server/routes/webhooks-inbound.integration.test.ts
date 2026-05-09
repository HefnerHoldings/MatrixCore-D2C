// Task #1892 — Innboks P2: Inbound e-post + SMS + AI-kategori.
//
// Integrasjonstester for `resolveOrCreateThread`, Resend Inbound-
// webhooken (signert + dev-usignert + prod-fail-closed) og Twilio
// Inbound-webhooken (signatur fail-closed + signed support_threads-
// fallback + alias-rute /api/webhooks/twilio/sms-inbound).
//
// AI-kategori-utlederen stubbes via __aiCategoryDeps slik at vi ikke
// treffer OpenAI fra CI. Auto-ack-utsendingen testes med
// BLOCK_OUTBOUND_COMMS=true så vi unngår faktiske Resend/Twilio-kall.
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke tilgjengelig.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createHmac } from "node:crypto";
import express from "express";
import twilio from "twilio";

import { db } from "../db";
import { sql, eq, and } from "drizzle-orm";
import {
  supportThreads,
  supportMessages,
  communicationLogs,
} from "@shared/schema";
import {
  resolveOrCreateThread,
  __aiCategoryDeps,
  inferInboundCategory,
  evaluateInboundGuards,
} from "../services/inbound-thread-resolver";
import { registerResendInboundWebhookRoute } from "./webhooks-resend-inbound";
import { registerTwilioWebhookRoutes } from "./webhooks-twilio";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const TAG = "task-1892-test";
const TEST_FROM = `${TAG}-kunde@example.test`;
const TEST_FROM_2 = `${TAG}-kunde2@example.test`;
const TEST_FROM_3 = `${TAG}-kunde3@example.test`;

interface ThreadMetadata {
  source?: string;
  recipientAddress?: string;
  isNew?: boolean;
}
interface MessageMetadata {
  providerMessageId?: string | null;
  autoAck?: boolean;
}

async function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const app = express();
  registerResendInboundWebhookRoute(app);
  registerTwilioWebhookRoutes(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((res) => server.close(() => res())),
  };
}

async function cleanup(): Promise<void> {
  try {
    const ourLogs = await db
      .select({ id: communicationLogs.id })
      .from(communicationLogs)
      .where(
        sql`${communicationLogs.senderAddress} IN (${TEST_FROM}, ${TEST_FROM_2}, ${TEST_FROM_3})
            OR ${communicationLogs.recipientAddress} IN (${TEST_FROM}, ${TEST_FROM_2}, ${TEST_FROM_3})`,
      );
    const logIds = ourLogs.map((r) => r.id);

    await db.delete(supportMessages).where(
      sql`${supportMessages.threadId} IN (
        SELECT id FROM support_threads
         WHERE (metadata->>'recipientAddress') IN (${TEST_FROM}, ${TEST_FROM_2}, ${TEST_FROM_3})
      )`,
    );
    await db
      .delete(supportThreads)
      .where(
        sql`(${supportThreads.metadata}->>'recipientAddress') IN (${TEST_FROM}, ${TEST_FROM_2}, ${TEST_FROM_3})`,
      );
    if (logIds.length > 0) {
      for (const id of logIds) {
        await db.delete(communicationLogs).where(eq(communicationLogs.id, id));
      }
    }
  } catch {
    /* best-effort */
  }
}

/** Bygg en gyldig Svix-signatur for en gitt rå-payload + secret. */
function signSvix(secret: string, msgId: string, ts: string, payload: string): {
  "svix-id": string;
  "svix-timestamp": string;
  "svix-signature": string;
} {
  const secretKey = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const key = Buffer.from(secretKey, "base64");
  const toSign = `${msgId}.${ts}.${payload}`;
  const sig = createHmac("sha256", key).update(toSign).digest("base64");
  return {
    "svix-id": msgId,
    "svix-timestamp": ts,
    "svix-signature": `v1,${sig}`,
  };
}

describe("Task #1892 — inbound e-post + SMS", { skip: SKIP }, () => {
  let serverUrl = "";
  let closeServer: () => Promise<void> = async () => {};
  const originalAi = __aiCategoryDeps.run;
  const originalBlock = process.env.BLOCK_OUTBOUND_COMMS;

  before(async () => {
    process.env.BLOCK_OUTBOUND_COMMS = "true";
    __aiCategoryDeps.run = async (subject: string) => ({
      slaCategory: subject.toLowerCase().includes("frakt") ? "frakt" : "default",
      priority: "normal",
      reasoning: "stub",
    });
    await cleanup();
    const s = await startServer();
    serverUrl = s.url;
    closeServer = s.close;
  });

  after(async () => {
    __aiCategoryDeps.run = originalAi;
    if (originalBlock === undefined) delete process.env.BLOCK_OUTBOUND_COMMS;
    else process.env.BLOCK_OUTBOUND_COMMS = originalBlock;
    await cleanup();
    await closeServer();
  });

  it("oppretter ny tråd ved ukjent inbound-e-post + AI-kategori + autoAck én gang", async () => {
    const r1 = await resolveOrCreateThread({
      channel: "email",
      fromAddress: TEST_FROM,
      toAddress: "support@betakaroten.plus",
      subject: "Spørsmål om frakt på ordre RT-9999",
      providerMessageId: "<msg-1892-a@example.test>",
      body: "Hei, når kommer pakken min?",
    });
    assert.equal(r1.isNew, true);
    assert.equal(r1.matchKind, "new");
    assert.ok(r1.threadId);

    const [thread1] = await db.select().from(supportThreads).where(eq(supportThreads.id, r1.threadId));
    assert.equal(thread1.channel, "email");
    assert.equal(thread1.status, "new", "ny inbound-tråd skal ha status='new'");
    assert.equal(thread1.slaCategory, "frakt", "AI stub skal sette frakt-kategori basert på subject");
    const meta1 = thread1.metadata as ThreadMetadata;
    assert.equal(meta1.source, "inbound");
    assert.equal(meta1.recipientAddress, TEST_FROM);

    const { sendSupportAutoAck } = await import("../services/inbound-thread-resolver");
    const ack1 = await sendSupportAutoAck({
      threadId: r1.threadId,
      channel: "email",
      toAddress: TEST_FROM,
      originalSubject: "Spørsmål om frakt på ordre RT-9999",
    });
    assert.equal(ack1.sent, true);
    const ack2 = await sendSupportAutoAck({
      threadId: r1.threadId,
      channel: "email",
      toAddress: TEST_FROM,
      originalSubject: "Spørsmål om frakt på ordre RT-9999",
    });
    assert.equal(ack2.sent, false);
    assert.equal(ack2.reason, "already_acked");

    const acks = await db
      .select({ id: supportMessages.id, body: supportMessages.body })
      .from(supportMessages)
      .where(
        and(
          eq(supportMessages.threadId, r1.threadId),
          eq(supportMessages.direction, "out"),
          sql`${supportMessages.metadata} ->> 'autoAck' = 'true'`,
        ),
      );
    assert.equal(acks.length, 1, "kun én auto-ack-melding skal eksistere på tråden");

    // Auto-ack-malen skal være interpolert — ingen råe {{firstName}}
    // eller {{originalSubject}}-placeholders skal slippe gjennom.
    assert.ok(!acks[0].body.includes("{{"), "template-variabler skal være interpolert");
    assert.ok(
      acks[0].body.toLowerCase().includes("hei"),
      "template skal ha rendret en hilsen",
    );
  });

  it("matcher inbound mot eksisterende tråd via In-Reply-To", async () => {
    const [existing] = await db
      .select()
      .from(supportThreads)
      .where(sql`(${supportThreads.metadata}->>'recipientAddress') = ${TEST_FROM}`)
      .limit(1);
    assert.ok(existing, "skal ha en tråd fra forrige steg");

    const [ack] = await db
      .select()
      .from(supportMessages)
      .where(
        and(
          eq(supportMessages.threadId, existing.id),
          eq(supportMessages.direction, "out"),
          sql`${supportMessages.metadata} ->> 'autoAck' = 'true'`,
        ),
      )
      .limit(1);
    assert.ok(ack, "auto-ack-melding mangler");
    const ackMeta = ack.metadata as MessageMetadata;
    const providerId = ackMeta.providerMessageId;

    const r = await resolveOrCreateThread({
      channel: "email",
      fromAddress: TEST_FROM,
      toAddress: "support@betakaroten.plus",
      subject: "Re: Spørsmål om frakt",
      inReplyTo: providerId ?? "<msg-1892-a@example.test>",
      body: "Takk for svaret — finnes det sporing?",
    });

    assert.equal(r.isNew, false, "skal IKKE opprette ny tråd");
    assert.equal(r.threadId, existing.id);
    assert.ok(["in_reply_to", "subject_recent"].includes(r.matchKind));
  });

  it("matcher inbound mot eksisterende tråd via subject + from-fallback", async () => {
    const r = await resolveOrCreateThread({
      channel: "email",
      fromAddress: TEST_FROM,
      toAddress: "support@betakaroten.plus",
      subject: "Re: Spørsmål om frakt på ordre RT-9999",
      providerMessageId: "<msg-1892-c@example.test>",
      body: "Glemte å si: leveringsadresse er endret.",
    });
    assert.equal(r.isNew, false);
    assert.equal(r.matchKind, "subject_recent");
  });

  it("oppretter ny tråd for SMS uten match og setter telefon i metadata", async () => {
    const phone = `+4799${Date.now() % 1000000}`;
    const r = await resolveOrCreateThread({
      channel: "sms",
      fromAddress: phone,
      toAddress: "+4759123456",
      providerMessageId: "SMxxxx-test-1892",
      body: "Hei, kan dere ringe meg?",
    });
    assert.equal(r.isNew, true);
    const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, r.threadId));
    assert.equal(thread.channel, "sms");
    assert.equal(thread.status, "new");
    const tMeta = thread.metadata as ThreadMetadata;
    assert.equal(tMeta.recipientAddress, phone);

    const r2 = await resolveOrCreateThread({
      channel: "sms",
      fromAddress: phone,
      toAddress: "+4759123456",
      providerMessageId: "SMxxxx-test-1892-b",
      body: "Glemte å nevne ordrenummer: RT-1234",
    });
    assert.equal(r2.isNew, false);
    assert.equal(r2.matchKind, "phone_recent");
    assert.equal(r2.threadId, r.threadId);

    await db.delete(supportMessages).where(eq(supportMessages.threadId, r.threadId));
    await db.delete(supportThreads).where(eq(supportThreads.id, r.threadId));
    await db.delete(communicationLogs).where(eq(communicationLogs.senderAddress, phone));
  });

  it("auto-ack retrier ved failed delivery (idempotens-flagget settes kun ved sent)", async () => {
    // Bruk en ny tråd dedikert til retry-testen så vi ikke kolliderer
    // med tråden fra første test (som allerede har en sent auto-ack).
    const phone = `+4798${(Date.now() % 1000000) + 1}`;
    const r = await resolveOrCreateThread({
      channel: "sms",
      fromAddress: phone,
      toAddress: "+4759123456",
      providerMessageId: "SM-retry-1892",
      body: "Retry-test",
    });
    assert.equal(r.isNew, true);

    // Tving feil i sendingen ved å midlertidig slå AV
    // BLOCK_OUTBOUND_COMMS slik at sendSmsRaw faktisk forsøker å bruke
    // Twilio-klienten — som ikke er konfigurert i test-env og kaster.
    const prevBlock = process.env.BLOCK_OUTBOUND_COMMS;
    delete process.env.BLOCK_OUTBOUND_COMMS;
    const { sendSupportAutoAck } = await import("../services/inbound-thread-resolver");
    try {
      const ackFail = await sendSupportAutoAck({
        threadId: r.threadId,
        channel: "sms",
        toAddress: phone,
      });
      assert.equal(ackFail.sent, false, "send skal feile uten Twilio-konfig");
    } finally {
      if (prevBlock !== undefined) process.env.BLOCK_OUTBOUND_COMMS = prevBlock;
    }

    // Idempotens-flagget skal IKKE være satt — neste forsøk kan retry-e.
    const ackedRows = await db
      .select({ id: supportMessages.id })
      .from(supportMessages)
      .where(
        and(
          eq(supportMessages.threadId, r.threadId),
          sql`${supportMessages.metadata} ->> 'autoAck' = 'true'`,
        ),
      );
    assert.equal(ackedRows.length, 0, "failed auto-ack skal ikke blokkere retry");

    // Andre forsøk med BLOCK_OUTBOUND_COMMS=true skal lykkes.
    process.env.BLOCK_OUTBOUND_COMMS = "true";
    const ackOk = await sendSupportAutoAck({
      threadId: r.threadId,
      channel: "sms",
      toAddress: phone,
    });
    assert.equal(ackOk.sent, true, "retry skal lykkes når sendingen virker");

    // Tredje forsøk skal være no-op (idempotens).
    const ackNoop = await sendSupportAutoAck({
      threadId: r.threadId,
      channel: "sms",
      toAddress: phone,
    });
    assert.equal(ackNoop.sent, false);
    assert.equal(ackNoop.reason, "already_acked");

    // Cleanup.
    await db.delete(supportMessages).where(eq(supportMessages.threadId, r.threadId));
    await db.delete(supportThreads).where(eq(supportThreads.id, r.threadId));
    await db.delete(communicationLogs).where(eq(communicationLogs.senderAddress, phone));
    await db.delete(communicationLogs).where(eq(communicationLogs.recipientAddress, phone));
  });

  it("AI-kategori faller tilbake til default/normal når OpenAI ikke svarer (Task #1911)", async () => {
    // Task #1911 — Tving __aiCategoryDeps.run til å kaste (simulerer
    // OpenAI nedetid / nettverksfeil) og bekreft at inferInboundCategory
    // selv catcher og returnerer default/normal-fallback. Dette gir
    // robust inbound-routing også når AI-laget er nede.
    const prev = __aiCategoryDeps.run;
    __aiCategoryDeps.run = async () => {
      throw new Error("openai unavailable");
    };
    try {
      const result = await inferInboundCategory("ny henvendelse", "tekst");
      assert.equal(result.slaCategory, "default");
      assert.equal(result.priority, "normal");
      assert.equal(result.reasoning, "deps_threw");
    } finally {
      __aiCategoryDeps.run = prev;
    }

    // Bekreft også at fallback-stien i defaultAiCategoryRun gjør samme
    // jobb når OPENAI_API_KEY ikke er satt (no_api_key-grenen). Vi MÅ
    // midlertidig restaurere __aiCategoryDeps.run til defaultAiCategoryRun
    // — global before() stubber den med en frakt-klassifiserer som ellers
    // ville gjort denne assertion misvisende.
    const prevKey = process.env.OPENAI_API_KEY;
    const stubbed = __aiCategoryDeps.run;
    const { defaultAiCategoryRun } = await import("../services/inbound-thread-resolver");
    delete process.env.OPENAI_API_KEY;
    __aiCategoryDeps.run = defaultAiCategoryRun;
    try {
      const result2 = await inferInboundCategory("x", "y");
      assert.equal(result2.slaCategory, "default");
      assert.equal(result2.priority, "normal");
      assert.equal(result2.reasoning, "no_api_key");
    } finally {
      __aiCategoryDeps.run = stubbed;
      if (prevKey !== undefined) process.env.OPENAI_API_KEY = prevKey;
    }
  });

  it("Resend Inbound-route avviser usignert request i prod-modus", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    const prevSecret2 = process.env.RESEND_WEBHOOK_SECRET;
    process.env.NODE_ENV = "production";
    delete process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    delete process.env.RESEND_WEBHOOK_SECRET;
    try {
      const r = await fetch(`${serverUrl}/api/webhooks/resend/inbound`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "email.received", data: { from: TEST_FROM, subject: "x", text: "y" } }),
      });
      assert.equal(r.status, 503, "fail-closed uten secret i prod");
    } finally {
      process.env.NODE_ENV = prevEnv ?? "test";
      if (prevSecret) process.env.RESEND_INBOUND_WEBHOOK_SECRET = prevSecret;
      if (prevSecret2) process.env.RESEND_WEBHOOK_SECRET = prevSecret2;
    }
  });

  it("Resend Inbound-route aksepterer usignert i dev og oppretter tråd", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    const prevSecret2 = process.env.RESEND_WEBHOOK_SECRET;
    process.env.NODE_ENV = "development";
    delete process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    delete process.env.RESEND_WEBHOOK_SECRET;
    try {
      const r = await fetch(`${serverUrl}/api/webhooks/resend/inbound`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "email.received",
          data: {
            from: `Kunde Test <${TEST_FROM_2}>`,
            to: "support@betakaroten.plus",
            subject: "Reklamasjon på pakke",
            text: "Pakken kom ødelagt — kan jeg få ny?",
            email_id: "rs-1892-inbound",
            headers: [{ name: "Message-Id", value: "<rs-1892-inbound@example.test>" }],
          },
        }),
      });
      assert.equal(r.status, 200);
      const body = (await r.json()) as { ok: boolean; threadId: string; isNew: boolean };
      assert.equal(body.ok, true);
      assert.equal(body.isNew, true);
      assert.ok(body.threadId);
    } finally {
      process.env.NODE_ENV = prevEnv ?? "test";
      if (prevSecret) process.env.RESEND_INBOUND_WEBHOOK_SECRET = prevSecret;
      if (prevSecret2) process.env.RESEND_WEBHOOK_SECRET = prevSecret2;
    }
  });

  it("Resend Inbound-route aksepterer Svix-signert prod-request og oppretter tråd", async () => {
    // Bruk en gyldig base64-secret (32 bytes) — `whsec_`-prefiks valgfritt.
    const secret = "whsec_" + Buffer.alloc(32, 7).toString("base64");
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    process.env.NODE_ENV = "production";
    process.env.RESEND_INBOUND_WEBHOOK_SECRET = secret;
    try {
      const payload = JSON.stringify({
        type: "email.received",
        data: {
          from: `Signed Test <${TEST_FROM_3}>`,
          to: "support@betakaroten.plus",
          subject: "Frakt-spørsmål (signert test)",
          text: "Sender en signert melding for å teste verifiseringen.",
          email_id: "rs-1892-signed",
          headers: [{ name: "Message-Id", value: "<rs-1892-signed@example.test>" }],
        },
      });
      const headers = signSvix(secret, "msg_test_1892", String(Math.floor(Date.now() / 1000)), payload);
      const r = await fetch(`${serverUrl}/api/webhooks/resend/inbound`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: payload,
      });
      assert.equal(r.status, 200, "signert request skal aksepteres i prod");
      const body = (await r.json()) as { ok: boolean; threadId: string; isNew: boolean };
      assert.equal(body.ok, true);
      assert.equal(body.isNew, true);

      // Negativ: tukla payload med samme signatur skal feile.
      const tampered = payload.replace("Signed Test", "Tampered Test");
      const r2 = await fetch(`${serverUrl}/api/webhooks/resend/inbound`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: tampered,
      });
      assert.equal(r2.status, 401, "tukla payload skal avvises");
    } finally {
      process.env.NODE_ENV = prevEnv ?? "test";
      if (prevSecret) process.env.RESEND_INBOUND_WEBHOOK_SECRET = prevSecret;
      else delete process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    }
  });

  it("Twilio inbound /sms-inbound-alias verifiserer signatur og ruter til support_threads", async () => {
    const prevToken = process.env.TWILIO_AUTH_TOKEN;
    const prevUrl = process.env.TWILIO_INBOUND_URL;
    const authToken = "test-token-1892";
    process.env.TWILIO_AUTH_TOKEN = authToken;
    // Eksplisitt URL så signaturen treffer det vi POST-er til.
    const inboundUrl = `${serverUrl}/api/webhooks/twilio/sms-inbound`;
    process.env.TWILIO_INBOUND_URL = inboundUrl;

    const phone = `+4798${Date.now() % 1000000}`;
    const params: Record<string, string> = {
      MessageSid: "SMtest1892alias",
      From: phone,
      To: "+4759123456",
      Body: "Twilio alias-test — kan dere svare?",
    };
    const sig = twilio.getExpectedTwilioSignature(authToken, inboundUrl, params);
    const form = new URLSearchParams(params).toString();

    try {
      // Negativ: ingen signatur → 401.
      const rNo = await fetch(inboundUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: form,
      });
      assert.equal(rNo.status, 401);

      // Negativ: feil signatur → 401.
      const rBad = await fetch(inboundUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-twilio-signature": "bogus",
        },
        body: form,
      });
      assert.equal(rBad.status, 401);

      // Positiv: gyldig signatur → 200 + tråd opprettes.
      const rOk = await fetch(inboundUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-twilio-signature": sig,
        },
        body: form,
      });
      assert.equal(rOk.status, 200);

      // Verifiser at en SMS-tråd ble opprettet for nummeret (Task #1911:
      // dette nummeret har INGEN åpen survey_followup, så Twilio-handleren
      // skal eskalere til support_threads-fallback-grenen).
      const [thread] = await db
        .select()
        .from(supportThreads)
        .where(
          sql`${supportThreads.channel} = 'sms'
              AND (${supportThreads.metadata}->>'recipientAddress') = ${phone}`,
        )
        .limit(1);
      assert.ok(thread, "SMS-tråd skal være opprettet av Twilio inbound-handleren");
      assert.equal(thread.status, "new");
      const tMeta = thread.metadata as ThreadMetadata;
      assert.equal(tMeta.source, "inbound");

      // Task #1911 — eskaleringen skal også fyre auto-ack (én melding).
      const ackRows = await db
        .select({ id: supportMessages.id })
        .from(supportMessages)
        .where(
          and(
            eq(supportMessages.threadId, thread.id),
            eq(supportMessages.direction, "out"),
            sql`${supportMessages.metadata} ->> 'autoAck' = 'true'`,
          ),
        );
      assert.equal(ackRows.length, 1, "auto-ack skal sendes ved support_threads-fallback");

      // Cleanup denne tråden.
      await db.delete(supportMessages).where(eq(supportMessages.threadId, thread.id));
      await db.delete(supportThreads).where(eq(supportThreads.id, thread.id));
      await db.delete(communicationLogs).where(eq(communicationLogs.senderAddress, phone));
      await db.delete(communicationLogs).where(eq(communicationLogs.recipientAddress, phone));
    } finally {
      if (prevToken) process.env.TWILIO_AUTH_TOKEN = prevToken;
      else delete process.env.TWILIO_AUTH_TOKEN;
      if (prevUrl) process.env.TWILIO_INBOUND_URL = prevUrl;
      else delete process.env.TWILIO_INBOUND_URL;
    }
  });

  it("Twilio inbound CANONICAL /twilio-inbound-route eskalerer ukjent telefon til support_threads + auto-ack (Task #1911)", async () => {
    // Task #1911 — alias-ruten /twilio/sms-inbound deler handler med
    // den kanoniske /twilio-inbound (Task #908), men en regresjon i
    // route-wiringen (manglende registrering, endret middleware-rekke-
    // følge, signatur-URL-mismatch) ville bare blitt fanget hvis vi
    // tester den kanoniske ruten *eksplisitt*. Denne testen poster en
    // signert request mot /api/webhooks/twilio-inbound for et nummer
    // uten åpen survey_followup, og bekrefter både support-tråd-
    // opprettelsen og at auto-ack ble fyrt.
    const prevToken = process.env.TWILIO_AUTH_TOKEN;
    const prevUrl = process.env.TWILIO_INBOUND_URL;
    const authToken = "test-token-1911-canonical";
    process.env.TWILIO_AUTH_TOKEN = authToken;
    const inboundUrl = `${serverUrl}/api/webhooks/twilio-inbound`;
    process.env.TWILIO_INBOUND_URL = inboundUrl;

    const phone = `+4797${Date.now() % 1000000}`;
    const params: Record<string, string> = {
      MessageSid: "SMtest1911canonical",
      From: phone,
      To: "+4759123456",
      Body: "Kanonisk-route-test — kan dere svare?",
    };
    const sig = twilio.getExpectedTwilioSignature(authToken, inboundUrl, params);
    const form = new URLSearchParams(params).toString();

    try {
      // Negativ: ingen signatur → 401 også på kanonisk rute.
      const rNo = await fetch(inboundUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: form,
      });
      assert.equal(rNo.status, 401);

      // Positiv: gyldig signatur → 200 + tråd + auto-ack.
      const rOk = await fetch(inboundUrl, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-twilio-signature": sig,
        },
        body: form,
      });
      assert.equal(rOk.status, 200);

      const [thread] = await db
        .select()
        .from(supportThreads)
        .where(
          sql`${supportThreads.channel} = 'sms'
              AND (${supportThreads.metadata}->>'recipientAddress') = ${phone}`,
        )
        .limit(1);
      assert.ok(thread, "kanonisk rute skal opprette SMS-støtte-tråd");
      assert.equal(thread.status, "new");
      const tMeta = thread.metadata as ThreadMetadata;
      assert.equal(tMeta.source, "inbound");

      const ackRows = await db
        .select({ id: supportMessages.id })
        .from(supportMessages)
        .where(
          and(
            eq(supportMessages.threadId, thread.id),
            eq(supportMessages.direction, "out"),
            sql`${supportMessages.metadata} ->> 'autoAck' = 'true'`,
          ),
        );
      assert.equal(ackRows.length, 1, "auto-ack skal også fyres på kanonisk rute");

      await db.delete(supportMessages).where(eq(supportMessages.threadId, thread.id));
      await db.delete(supportThreads).where(eq(supportThreads.id, thread.id));
      await db.delete(communicationLogs).where(eq(communicationLogs.senderAddress, phone));
      await db.delete(communicationLogs).where(eq(communicationLogs.recipientAddress, phone));
    } finally {
      if (prevToken) process.env.TWILIO_AUTH_TOKEN = prevToken;
      else delete process.env.TWILIO_AUTH_TOKEN;
      if (prevUrl) process.env.TWILIO_INBOUND_URL = prevUrl;
      else delete process.env.TWILIO_INBOUND_URL;
    }
  });

  // ---------------------------------------------------------------------
  // Task #1913 — Spam-/loop-vern: self-reply, auto-generated, rate-limit.
  // ---------------------------------------------------------------------

  it("Task #1913: dropper inbound fra vår egen support-adresse (self_reply)", async () => {
    const guard = await evaluateInboundGuards({
      channel: "email",
      fromAddress: "support@betakaroten.plus",
      toAddress: "support@betakaroten.plus",
      subject: "Re: Re: bounce",
      body: "loop",
    });
    assert.equal(guard.drop, true);
    assert.equal(guard.reason, "self_reply");

    // Custom override via SUPPORT_OUTBOUND_ADDRESSES.
    const prevExtra = process.env.SUPPORT_OUTBOUND_ADDRESSES;
    process.env.SUPPORT_OUTBOUND_ADDRESSES = "alarm@vita-pura.no, hello@royal-tan.no";
    try {
      const g2 = await evaluateInboundGuards({
        channel: "email",
        fromAddress: "Alarm <alarm@vita-pura.no>".replace(/.*<|>$/g, ""),
        body: "x",
      });
      assert.equal(g2.drop, true);
      assert.equal(g2.reason, "self_reply");
    } finally {
      if (prevExtra === undefined) delete process.env.SUPPORT_OUTBOUND_ADDRESSES;
      else process.env.SUPPORT_OUTBOUND_ADDRESSES = prevExtra;
    }
  });

  it("Task #1913: dropper auto-generated headers (Auto-Submitted, List-Unsubscribe, Precedence)", async () => {
    const fromBase = `${TAG}-auto-${Date.now()}@example.test`;
    const cases: Array<{ headers: Record<string, string>; label: string }> = [
      { label: "Auto-Submitted", headers: { "Auto-Submitted": "auto-generated" } },
      { label: "List-Unsubscribe", headers: { "List-Unsubscribe": "<mailto:u@x>" } },
      { label: "Precedence: bulk", headers: { Precedence: "bulk" } },
      { label: "X-Auto-Response-Suppress", headers: { "X-Auto-Response-Suppress": "All" } },
    ];
    for (const c of cases) {
      const guard = await evaluateInboundGuards({
        channel: "email",
        fromAddress: `${c.label}-${fromBase}`,
        body: "vacation reply",
        headers: c.headers,
      });
      assert.equal(guard.drop, true, `${c.label} skal droppes`);
      assert.equal(guard.reason, "auto_generated");
    }

    // Auto-Submitted: no skal IKKE droppes.
    const ok = await evaluateInboundGuards({
      channel: "email",
      fromAddress: `ok-${fromBase}`,
      body: "ekte e-post",
      headers: { "Auto-Submitted": "no" },
    });
    assert.equal(ok.drop, false);
  });

  it("Task #1913: rate-limiter dropper avsender etter N tråder per time", async () => {
    const prevLimit = process.env.INBOUND_THREAD_RATE_LIMIT_PER_HOUR;
    process.env.INBOUND_THREAD_RATE_LIMIT_PER_HOUR = "2";
    const phone = `+4796${Date.now() % 1000000}`;
    const created: string[] = [];
    try {
      // Pre-fyll med to tråder for samme avsender innenfor time-vinduet.
      for (let i = 0; i < 2; i++) {
        const [row] = await db
          .insert(supportThreads)
          .values({
            frontId: null,
            customerId: null,
            channel: "sms",
            subject: `rate-limit fixture ${i}`,
            status: "new",
            priority: "normal",
            slaCategory: "default",
            lastCustomerMessageAt: new Date(),
            metadata: { source: "inbound", recipientAddress: phone },
          })
          .returning();
        created.push(row.id);
      }

      const guard = await evaluateInboundGuards({
        channel: "sms",
        fromAddress: phone,
        body: "tredje på under en time",
      });
      assert.equal(guard.drop, true, "skal droppe avsender med ≥ 2 tråder siste time");
      assert.equal(guard.reason, "rate_limited");

      // En annen avsender skal IKKE være ratebegrenset.
      const okGuard = await evaluateInboundGuards({
        channel: "sms",
        fromAddress: `+4795${Date.now() % 1000000}`,
        body: "fersk",
      });
      assert.equal(okGuard.drop, false);
    } finally {
      if (prevLimit === undefined) delete process.env.INBOUND_THREAD_RATE_LIMIT_PER_HOUR;
      else process.env.INBOUND_THREAD_RATE_LIMIT_PER_HOUR = prevLimit;
      for (const id of created) {
        await db.delete(supportMessages).where(eq(supportMessages.threadId, id));
        await db.delete(supportThreads).where(eq(supportThreads.id, id));
      }
    }
  });

  it("Task #1913: Resend Inbound dropper self-reply uten å opprette tråd", async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    try {
      const r = await fetch(`${serverUrl}/api/webhooks/resend/inbound`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "email.received",
          data: {
            from: "support@betakaroten.plus",
            to: "support@betakaroten.plus",
            subject: "Bounce loop",
            text: "noreply forwarded",
            email_id: "rs-1913-self",
          },
        }),
      });
      assert.equal(r.status, 200);
      const body = (await r.json()) as { ok: boolean; dropped?: string; threadId?: string };
      assert.equal(body.dropped, "self_reply");
      assert.equal(body.threadId, undefined);

      // Audit-log skal være skrevet med type 'inbound_email_dropped'.
      const [log] = await db
        .select()
        .from(communicationLogs)
        .where(
          and(
            eq(communicationLogs.type, "inbound_email_dropped"),
            eq(communicationLogs.senderAddress, "support@betakaroten.plus"),
          ),
        )
        .limit(1);
      assert.ok(log, "audit-log for droppet inbound skal eksistere");
      await db.delete(communicationLogs).where(eq(communicationLogs.id, log.id));
    } finally {
      process.env.NODE_ENV = prevEnv ?? "test";
    }
  });

  it("Task #1913: dropper inbound med tom body (empty_body)", async () => {
    // Ren tom string.
    const g1 = await evaluateInboundGuards({
      channel: "email",
      fromAddress: `empty-${Date.now()}@example.test`,
      body: "",
    });
    assert.equal(g1.drop, true);
    assert.equal(g1.reason, "empty_body");

    // Bare whitespace + control-chars (samme strip som sanitizeBody).
    const g2 = await evaluateInboundGuards({
      channel: "sms",
      fromAddress: `+4794${Date.now() % 1000000}`,
      body: "\u0000  \t\n  \u0007  ",
    });
    assert.equal(g2.drop, true);
    assert.equal(g2.reason, "empty_body");

    // Resend webhook — tom text/html skal returnere 200 + dropped uten å skape tråd.
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    const fromAddr = `empty-webhook-${Date.now()}@example.test`;
    try {
      const r = await fetch(`${serverUrl}/api/webhooks/resend/inbound`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "email.received",
          data: {
            from: fromAddr,
            to: "support@betakaroten.plus",
            subject: "(no body)",
            text: "",
            email_id: "rs-1913-empty",
          },
        }),
      });
      assert.equal(r.status, 200);
      const body = (await r.json()) as { dropped?: string; threadId?: string };
      assert.equal(body.dropped, "empty_body");
      assert.equal(body.threadId, undefined);

      const threads = await db
        .select({ id: supportThreads.id })
        .from(supportThreads)
        .where(sql`(${supportThreads.metadata}->>'recipientAddress') = ${fromAddr}`);
      assert.equal(threads.length, 0, "ingen tråd for tom inbound");

      await db
        .delete(communicationLogs)
        .where(eq(communicationLogs.senderAddress, fromAddr));
    } finally {
      process.env.NODE_ENV = prevEnv ?? "test";
    }
  });

  it("Task #1913: Resend Inbound dropper Auto-Submitted-vacation-reply", async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    const fromAddr = `vacation-${Date.now()}@example.test`;
    try {
      const r = await fetch(`${serverUrl}/api/webhooks/resend/inbound`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "email.received",
          data: {
            from: fromAddr,
            to: "support@betakaroten.plus",
            subject: "Out of office",
            text: "I'm away until next week",
            email_id: "rs-1913-auto",
            headers: [{ name: "Auto-Submitted", value: "auto-replied" }],
          },
        }),
      });
      assert.equal(r.status, 200);
      const body = (await r.json()) as { dropped?: string; threadId?: string };
      assert.equal(body.dropped, "auto_generated");
      assert.equal(body.threadId, undefined);

      // Ingen tråd skal være opprettet.
      const threads = await db
        .select({ id: supportThreads.id })
        .from(supportThreads)
        .where(sql`(${supportThreads.metadata}->>'recipientAddress') = ${fromAddr}`);
      assert.equal(threads.length, 0, "ingen tråd for auto-replied inbound");

      await db
        .delete(communicationLogs)
        .where(eq(communicationLogs.senderAddress, fromAddr));
    } finally {
      process.env.NODE_ENV = prevEnv ?? "test";
    }
  });
});
