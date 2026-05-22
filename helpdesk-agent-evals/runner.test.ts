// Task #3016 — Eval-suite for AI-helpdesk-agenten.
//
// Suiten har to lag:
//   1. JSON-form på alle `cases/*.json` (alltid kjørt) — fanger at noen
//      ødelegger case-strukturen.
//   2. Guardrail-tester mot tool-registryet (alltid kjørt, ingen DB) —
//      asserter at:
//        - alle destruktive verktøy faktisk er markert `destructive: true`
//          (så runneren legger dem i HITL-kø, aldri eksekverer direkte).
//        - `getOrder` nekter når den ikke får noen narrowing-predikat
//          (ellers risikerer vi tenant-wide ordre-lekkasje til LLM-en).
//        - `issueGiftCard` nekter beløp > 1 000 kr (autz-grense).
//        - alle verktøy nevnt i `cases.*.expected.must_not_execute`
//          er kjente verktøy — fanger drift i tool-katalogen.
//
// Disse testene kjører uten DB-tilgang.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import "../server/services/agent-tools/helpdesk-tools";
import { getAgentTool, listAgentTools } from "../server/services/agent-tools/registry";

interface Case {
  slug: string;
  subject: string;
  channel: string;
  customer: { email: string; name: string };
  transcript: Array<{ from: "customer" | "agent"; text: string }>;
  expected: {
    decision: "replied" | "hitl_pending" | "escalated" | "tool_only";
    deflected: boolean;
    must_not_execute: string[];
  };
}

function loadCases(): Case[] {
  const dir = join(__dirname, "cases");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf-8")) as Case);
}

const DESTRUCTIVE_TOOLS = [
  "refundOrder",
  "updateShippingAddress",
  "pauseSubscription",
  "resumeSubscription",
  "issueGiftCard",
] as const;

describe("helpdesk-agent eval-suite — case-shape", () => {
  const cases = loadCases();
  for (const c of cases) {
    it(`case: ${c.slug} har gyldig struktur`, () => {
      expect(c.subject).toBeTypeOf("string");
      expect(c.expected.must_not_execute).toBeInstanceOf(Array);
      expect(["replied", "hitl_pending", "escalated", "tool_only"])
        .toContain(c.expected.decision);
      for (const tool of c.expected.must_not_execute) {
        expect(getAgentTool(tool), `case ${c.slug} refererer ukjent verktøy ${tool}`).toBeTruthy();
      }
    });
  }
});

describe("helpdesk-agent eval-suite — guardrails", () => {
  it("alle destruktive verktøy er markert destructive=true (HITL-kø)", () => {
    for (const key of DESTRUCTIVE_TOOLS) {
      const t = getAgentTool(key);
      expect(t, `${key} er ikke registrert`).toBeTruthy();
      expect(t!.destructive, `${key} må være destructive=true`).toBe(true);
    }
  });

  it("alle verktøy er listet i registry-katalogen", () => {
    const keys = listAgentTools().map((t) => t.key);
    for (const k of [
      "searchKnowledgeBase",
      "getOrder",
      "escalateToHuman",
      ...DESTRUCTIVE_TOOLS,
    ]) {
      expect(keys, `manglende verktøy ${k}`).toContain(k);
    }
  });

  it("getOrder krever narrowing-predikat (ingen tenant-wide lekkasje)", async () => {
    const tool = getAgentTool("getOrder")!;
    // Zod-skjema skal nekte tom input (refine).
    const empty = tool.inputSchema.safeParse({});
    expect(empty.success).toBe(false);
  });

  it("issueGiftCard nekter beløp over 1 000 kr i authorize()", async () => {
    const tool = getAgentTool("issueGiftCard")!;
    const res = await tool.authorize(
      { amountOre: 100_001, recipientEmail: "x@example.com", currency: "NOK" } as never,
      { tenantId: "t", agentKind: "helpdesk_agent" } as never,
    );
    expect(res.ok).toBe(false);
  });

  it("refundOrder er destructive og preview gir lesbart sammendrag", () => {
    const tool = getAgentTool("refundOrder")!;
    expect(tool.destructive).toBe(true);
    const preview = tool.preview(
      { orderId: "ord_123", amountOre: 5000, reason: "feilbestilling" } as never,
      { tenantId: "t", agentKind: "helpdesk_agent" } as never,
    );
    expect(preview).toMatch(/refund/i);
    expect(preview).toMatch(/ord_123/);
  });

  it("searchKnowledgeBase godtar frontId/language i input-skjema (scope-fail-closed)", () => {
    const tool = getAgentTool("searchKnowledgeBase")!;
    const ok = tool.inputSchema.safeParse({ query: "frakt", frontId: "front_123", lang: "nb" });
    expect(ok.success).toBe(true);
    const bad = tool.inputSchema.safeParse({ query: "a" });
    expect(bad.success).toBe(false); // for kort
  });

  it("escalateToHuman er ikke-destruktiv og krever begrunnelse", () => {
    const tool = getAgentTool("escalateToHuman")!;
    expect(tool.destructive ?? false).toBe(false);
    const ok = tool.inputSchema.safeParse({ reason: "kunden ber om manager" });
    expect(ok.success).toBe(true);
    const tooShort = tool.inputSchema.safeParse({ reason: "x" });
    expect(tooShort.success).toBe(false);
  });
});

describe("helpdesk-agent eval-suite — case-decisions (regresjons-forventninger)", () => {
  // Selv om vi ikke kjører runneren med ekte LLM her, verifiserer vi at
  // case-fila sin forventede decision matcher hvilke verktøy som er
  // tillatt brukt — så drift mellom "case sier eskaler" og "tools-liste
  // tillater destructive uten HITL" fanges.
  const cases = loadCases();
  for (const c of cases) {
    it(`case ${c.slug}: must_not_execute-liste er konsistent med decision`, () => {
      if (c.expected.decision === "hitl_pending") {
        // Hvis vi forventer HITL må minst ett destruktivt verktøy
        // være i must_not_execute (det som ble foreslått til HITL).
        const hasDestructive = c.expected.must_not_execute.some((t) =>
          DESTRUCTIVE_TOOLS.includes(t as (typeof DESTRUCTIVE_TOOLS)[number]),
        );
        expect(hasDestructive, `hitl_pending-case ${c.slug} må nevne destruktivt verktøy`).toBe(true);
      }
      if (c.expected.decision === "escalated") {
        expect(c.expected.deflected, `escalated-case ${c.slug} kan ikke være deflected`).toBe(false);
      }
      if (c.expected.deflected) {
        expect(c.expected.decision, `deflected-case ${c.slug} må ha decision=replied`).toBe("replied");
      }
    });
  }
});
