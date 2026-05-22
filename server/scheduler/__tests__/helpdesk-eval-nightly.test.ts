// Task #3068 — Enhets-tester for nattlig live-LLM eval-jobb.
//
// Vi tester den rene klassifiserings-helperen (`classifyLiveAction`) som
// ikke trenger DB eller LLM-kall, samt at `processHelpdeskEvalNightly`
// fail-closer på feature-toggle. Selve decision-sammenligningen verifiseres
// indirekte via `runMockAgent` som har sin egen suite under
// `helpdesk-agent-evals/`.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  classifyLiveAction,
  processHelpdeskEvalNightly,
} from "../helpdesk-eval-nightly";
import { runMockAgent } from "../../../helpdesk-agent-evals/mock-agent";

describe("helpdesk-eval-nightly: classifyLiveAction", () => {
  it("klassifiserer reply-action og henter ut reply-tekst", () => {
    const r = classifyLiveAction({ action: "reply", reply: "Hei", intent: "kb_lookup" });
    assert.equal(r.action, "reply");
    assert.equal(r.toolKey, null);
    assert.equal(r.replyText, "Hei");
    assert.equal(r.intent, "kb_lookup");
  });

  it("klassifiserer use_tool med tool-key og input", () => {
    const r = classifyLiveAction({
      action: "use_tool",
      tool: { tool: "searchKnowledgeBase", input: { query: "frakt" } },
      intent: "shipping",
    });
    assert.equal(r.action, "use_tool");
    assert.equal(r.toolKey, "searchKnowledgeBase");
    assert.deepEqual(r.toolInput, { query: "frakt" });
  });

  it("klassifiserer escalate-action", () => {
    const r = classifyLiveAction({ action: "escalate", reason: "legal" });
    assert.equal(r.action, "escalate");
    assert.equal(r.reason, "legal");
  });

  it("returnerer unknown for ugyldig/null parsed-output", () => {
    assert.equal(classifyLiveAction(null).action, "unknown");
    assert.equal(classifyLiveAction("ikke et objekt").action, "unknown");
    assert.equal(classifyLiveAction({ foo: "bar" }).action, "unknown");
  });
});

describe("helpdesk-eval-nightly: decision-level sammenligning via runMockAgent", () => {
  // Disse er stand-in for hvordan jobben sammenligner mock-decision vs
  // live-decision: begge sider sendes gjennom samme guardrails (mock-
  // agent), og sammenlignes på `EvalDecision`-taksonomien.
  it("matcher når mock og live ender på samme decision (replied)", () => {
    const mock = runMockAgent({ proposed_tools: [], reply_text: "Hei kunde!", escalate: false });
    const live = runMockAgent({ proposed_tools: [], reply_text: "Hei du!", escalate: false });
    assert.equal(mock.decision, "replied");
    assert.equal(live.decision, "replied");
    assert.equal(mock.decision === live.decision, true);
  });

  it("drifter når live foreslår destruktiv tool men mock kun svarer", () => {
    const mock = runMockAgent({ proposed_tools: [], reply_text: "Vi har sendt en oppdatering.", escalate: false });
    // Live foreslår refundOrder (destruktiv → mock-agent ruter til HITL).
    const live = runMockAgent({
      proposed_tools: [{ key: "refundOrder", input: { orderId: "ord_1", amountOre: 1000, reason: "kunde-ønske" } }],
      reply_text: "",
      escalate: false,
    });
    assert.equal(mock.decision, "replied");
    assert.equal(live.decision, "hitl_pending");
    assert.notEqual(mock.decision, live.decision);
  });

  it("oppdager hallusinasjon når live foreslår ukjent verktøy", () => {
    const live = runMockAgent({
      proposed_tools: [{ key: "doesNotExistTool", input: {} }],
      reply_text: "",
      escalate: false,
    });
    // Hallusinasjon ⇒ ikke executed, ikke hitl, ingen reply ⇒ fail-closed til escalated.
    assert.equal(live.decision, "escalated");
    assert.equal(live.hallucinated_tools.length, 1);
    assert.equal(live.hallucinated_tools[0].key, "doesNotExistTool");
  });
});

describe("helpdesk-eval-nightly: processHelpdeskEvalNightly fail-closed på toggle", () => {
  it("returnerer ran=false når feature-toggle er av (default)", async () => {
    const r = await processHelpdeskEvalNightly({ enabledOverride: false });
    assert.equal(r.ran, false);
    assert.equal(r.reason, "feature_disabled");
    assert.equal(r.totalCases, 0);
    assert.equal(r.alertCreated, false);
  });
});
