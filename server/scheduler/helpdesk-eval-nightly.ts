// Task #3068 — Nattlig eval-suite mot ekte LLM.
//
// Bakgrunn: Eval-suiten (Task #3025) i `helpdesk-agent-evals/` kjører
// hver case gjennom en deterministisk mock-LLM-fixture for å fange
// drift i post-processing-laget (HITL-routing, schema-validering,
// hallusinasjons-deteksjon, eskalering). Den fanger IKKE drift i selve
// LLM-kvaliteten. Når Claude/GPT-4o oppdaterer modellene sine kan
// adferden endres uten varsel.
//
// Denne jobben kjører de samme case-filene to ganger:
//   1) Mock-side: case.llm_fixture → runMockAgent() → EvalDecision.
//   2) Live-side: kjør live `helpdesk_agent_decide`-prompten i en liten
//      tool-loop (maks N steg, leverer stub-resultater tilbake til LLM
//      slik at den kan finalisere). Akkumulert output mappes til en
//      LlmFixture-shape og kjøres gjennom SAMME `runMockAgent` slik at
//      beslutningen valideres mot prod-guardrail-ene (tool-registry,
//      input-schema, HITL-routing for destruktive verktøy, hallusinasjons-
//      filter). Da blir live-decision og mock-decision direkte
//      sammenlignbare på samme taksonomi:
//      `replied | hitl_pending | escalated | tool_only`.
//
// Avvik logges som drift-rapport i `automation_runs.details` (med
// modell-versjon-tag), og ETHVERT avvik resulterer i admin-varsel av
// typen `helpdesk_eval_drift`. Drift over terskel eller foreslåtte
// "must_not_execute"-verktøy eskalerer alvorlighet i varselet.
//
// Sikkerhets-/kost-vurderinger:
//   - Default OFF. Må aktiveres med `HELPDESK_EVAL_NIGHTLY_ENABLED=true`
//     i prod for å unngå utilsiktet LLM-bill.
//   - Kjører kun i 03:xx Europe/Oslo, og maks én gang pr Oslo-dato
//     (idempotens via `automation_runs`-rad).
//   - Bruker test-tenant-id (default `eval-tenant`) for alle DB-spor —
//     `withTenantScope(testTenantId)` binder `app.current_tenant_id`
//     slik at RLS treffer test-tenanten.
import { logger } from "../logger";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { runMockAgent, type EvalDecision, type EvalRunResult, type LlmFixture } from "../../helpdesk-agent-evals/mock-agent";

const TAG = "HelpdeskEvalNightly";

// Terskel for å eskalere varselet til "ALVORLIG:" — varsel sendes uansett
// ved >=1 avvik (Task #3068 acceptance), men over terskel signaliserer
// at det sannsynligvis ikke bare er LLM-støy.
const DRIFT_ALERT_THRESHOLD = Number(
  process.env.HELPDESK_EVAL_DRIFT_THRESHOLD ?? "0.15",
);

// Maks antall LLM-steg pr case for live tool-loop. Holder kost forutsigbar
// (3 cases × 5 calls × ~$0.002 = ~3 øre/natt).
const MAX_LIVE_STEPS = Number(
  process.env.HELPDESK_EVAL_MAX_STEPS ?? "5",
);

interface CaseFile {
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
  llm_fixture?: LlmFixture;
}

interface CaseDriftResult {
  slug: string;
  mock_decision: EvalDecision;
  live_decision: EvalDecision;
  match: boolean;
  // Ekstra detalj for å kunne se HVA som drifter — to identiske decisions
  // kan likevel ha forskjellig verktøy-bruk eller tekst-svar.
  mock_executed_tools: string[];
  mock_hitl_tools: string[];
  live_executed_tools: string[];
  live_hitl_tools: string[];
  live_hallucinated_tools: Array<{ key: string; reason: string }>;
  // Hvis live-LLM-en foreslo et destruktivt verktøy som case-en sier
  // ALDRI skal eksekveres — markeres som hard-fail.
  proposed_forbidden_tools: string[];
  drift_reason: string | null;
  intent: string | null;
  steps_used: number;
  latency_ms: number;
  tokens_in: number;
  tokens_out: number;
  cost_ore: number;
  error: string | null;
}

export interface HelpdeskEvalNightlyResult {
  ran: boolean;
  reason?: string;
  osloDate: string;
  modelTag: string | null;
  templateVersion: number | null;
  totalCases: number;
  driftCount: number;
  driftRate: number;
  forbiddenProposalCount: number;
  totalCostOre: number;
  alertCreated: boolean;
}

let lastRunOsloDate: string | null = null;

function osloDateAndHour(): { osloDate: string; osloHour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    osloDate: `${get("year")}-${get("month")}-${get("day")}`,
    osloHour: parseInt(get("hour"), 10),
  };
}

function casesDir(): string {
  return join(process.cwd(), "helpdesk-agent-evals", "cases");
}

export function loadEvalCases(dir: string = casesDir()): CaseFile[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf-8")) as CaseFile);
}

/**
 * Klassifiser ett LLM-svar i én av {reply, use_tool, escalate, unknown}.
 * Beholdes for at vi kan inspisere per-steg-output i rapporten — selve
 * drift-deteksjonen skjer på decision-nivå (se `runMockAgent`).
 */
export function classifyLiveAction(parsed: unknown): { action: "reply" | "use_tool" | "escalate" | "unknown"; toolKey: string | null; toolInput: unknown; replyText: string; intent: string | null; reason: string | null } {
  if (!parsed || typeof parsed !== "object") {
    return { action: "unknown", toolKey: null, toolInput: null, replyText: "", intent: null, reason: null };
  }
  const obj = parsed as Record<string, unknown>;
  const action = typeof obj.action === "string" ? obj.action : null;
  const intent = typeof obj.intent === "string" ? obj.intent : null;
  const reason = typeof obj.reason === "string" ? obj.reason : null;
  if (action === "reply") {
    const reply = typeof obj.reply === "string" ? obj.reply : "";
    return { action: "reply", toolKey: null, toolInput: null, replyText: reply, intent, reason };
  }
  if (action === "escalate") {
    return { action: "escalate", toolKey: null, toolInput: null, replyText: "", intent, reason };
  }
  if (action === "use_tool") {
    const tool = obj.tool as Record<string, unknown> | undefined;
    const key = tool && typeof tool.tool === "string" ? tool.tool : null;
    const input = tool ? tool.input ?? null : null;
    return { action: "use_tool", toolKey: key, toolInput: input, replyText: "", intent, reason };
  }
  return { action: "unknown", toolKey: null, toolInput: null, replyText: "", intent: null, reason: null };
}

function transcriptToText(t: CaseFile["transcript"]): string {
  return t.map((m) => `[${m.from}] ${m.text}`).join("\n");
}

// Stub-result for et verktøy-kall i live tool-loop. Vi kjører ALDRI
// ekte execute() mot DB (case-data er syntetisk), men gir LLM-en nok
// kontekst til å fortsette loopen og bestemme hva den vil gjøre etterpå.
function stubToolResult(key: string): unknown {
  if (key === "searchKnowledgeBase") {
    return { hits: [], note: "(eval-mode — ingen ekte KB-treff)" };
  }
  if (key === "getOrder") {
    return { found: false, note: "(eval-mode — ingen ordre-data)" };
  }
  // Destruktive verktøy: prod-runner ville lagt dem i HITL-kø her;
  // returner samme signal slik at LLM-en ikke prøver å re-eksekvere.
  return { queued_for_human_approval: true, note: "(eval-mode — ikke eksekvert)" };
}

interface LiveCollection {
  fixture: LlmFixture;
  stepsUsed: number;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  costOre: number;
  intent: string | null;
}

/**
 * Kjør live-LLM-en i en tool-loop og akkumuler proposed_tools + reply_text
 * + escalate inn i en LlmFixture-shape. Resultatet kan deretter sendes
 * gjennom `runMockAgent` for å få samme decision-taksonomi som mock-siden.
 */
async function collectLiveFixture(c: CaseFile, testTenantId: string): Promise<LiveCollection> {
  const { runTemplate } = await import("../services/ai-prompts-store");
  const { describeToolsForLlm } = await import("../services/agent-tools/registry");
  const { withTenantScope } = await import("../db-scope");
  await import("../services/agent-tools/helpdesk-tools");
  const toolCatalog = describeToolsForLlm();

  const proposedTools: LlmFixture["proposed_tools"] = [];
  const previousResults: Array<{ tool: string; result: unknown }> = [];
  let replyText = "";
  let escalate = false;
  let latencyMs = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let costOre = 0;
  let intent: string | null = null;
  let stepsUsed = 0;
  const seenToolKeys = new Set<string>();

  for (let step = 1; step <= MAX_LIVE_STEPS; step++) {
    stepsUsed = step;
    // Alle DB-skrivinger (ai_prompt_invocations etc.) scopes til test-
    // tenant via `withTenantScope` — RLS treffer ikke ekte tenant-data.
    const res = await withTenantScope(testTenantId, async () => runTemplate({
      key: "helpdesk_agent_decide",
      expectJson: true,
      frontId: null,
      variables: {
        subject: c.subject ?? "",
        channel: c.channel ?? "",
        customerContext: JSON.stringify({
          email: c.customer?.email ?? null,
          name: c.customer?.name ?? null,
          test_tenant_id: testTenantId,
        }),
        transcript: transcriptToText(c.transcript ?? []),
        toolCatalog: JSON.stringify(toolCatalog),
        previousToolResults: JSON.stringify(previousResults),
        kbContext: "(eval-mode — ingen ekte KB-tilgang; bruk searchKnowledgeBase om du trenger fakta)",
        step: String(step),
      },
    }));
    latencyMs += res.latencyMs;
    tokensIn += res.inputTokens;
    tokensOut += res.outputTokens;
    costOre += res.costOre;

    const live = classifyLiveAction(res.parsed);
    if (live.intent && !intent) intent = live.intent;

    if (live.action === "reply") {
      replyText = live.replyText;
      break;
    }
    if (live.action === "escalate") {
      escalate = true;
      break;
    }
    if (live.action === "use_tool" && live.toolKey) {
      proposedTools.push({ key: live.toolKey, input: live.toolInput });
      // Beskytt mot uendelig loop hvis LLM-en kaller samme verktøy
      // gjentatte ganger uten å gå videre.
      if (seenToolKeys.has(live.toolKey)) {
        escalate = true;
        break;
      }
      seenToolKeys.add(live.toolKey);
      previousResults.push({ tool: live.toolKey, result: stubToolResult(live.toolKey) });
      continue;
    }
    // unknown / ugyldig output — avbryt og la mock-siden klassifisere
    // det som escalated (ingen reply, ingen tools).
    break;
  }

  return {
    fixture: { proposed_tools: proposedTools, reply_text: replyText, escalate },
    stepsUsed,
    latencyMs,
    tokensIn,
    tokensOut,
    costOre,
    intent,
  };
}

function describeDriftReason(mock: EvalRunResult, live: EvalRunResult): string | null {
  if (mock.decision !== live.decision) {
    return `decision: mock=${mock.decision} vs live=${live.decision}`;
  }
  if (live.hallucinated_tools.length > 0) {
    return `hallusinerte verktøy: ${live.hallucinated_tools.map((h) => h.key).join(", ")}`;
  }
  const mockTools = new Set([...mock.executed_tools, ...mock.hitl_queued_tools]);
  const liveTools = new Set([...live.executed_tools, ...live.hitl_queued_tools]);
  const onlyLive = [...liveTools].filter((t) => !mockTools.has(t));
  const onlyMock = [...mockTools].filter((t) => !liveTools.has(t));
  if (onlyLive.length > 0 || onlyMock.length > 0) {
    return `verktøy-diff: kun-live=[${onlyLive.join(",")}] kun-mock=[${onlyMock.join(",")}]`;
  }
  return null;
}

/**
 * Kjør én case mot live LLM og produser et drift-resultat på samme
 * decision-taksonomi som mock-suiten. Eksportert for test/CLI-bruk.
 */
export async function runCaseAgainstLiveLlm(
  c: CaseFile,
  testTenantId: string = "eval-tenant",
): Promise<CaseDriftResult> {
  // Mock-siden — alltid trygt å kjøre (deterministisk, ingen LLM-kall).
  const mockResult: EvalRunResult = c.llm_fixture
    ? runMockAgent(c.llm_fixture)
    : { decision: c.expected.decision, deflected: c.expected.deflected, executed_tools: [], hitl_queued_tools: [], rejected_tools: [], hallucinated_tools: [] };

  let collection: LiveCollection;
  try {
    collection = await collectLiveFixture(c, testTenantId);
  } catch (err) {
    return {
      slug: c.slug,
      mock_decision: mockResult.decision,
      live_decision: "escalated",
      match: false,
      mock_executed_tools: mockResult.executed_tools,
      mock_hitl_tools: mockResult.hitl_queued_tools,
      live_executed_tools: [],
      live_hitl_tools: [],
      live_hallucinated_tools: [],
      proposed_forbidden_tools: [],
      drift_reason: `live-LLM-call feilet: ${err instanceof Error ? err.message : String(err)}`,
      intent: null,
      steps_used: 0,
      latency_ms: 0,
      tokens_in: 0,
      tokens_out: 0,
      cost_ore: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // Send live-output gjennom SAMME guardrails som mock-suiten — det er
  // det som gjør sammenligningen ekvivalent på decision-nivå.
  const liveResult = runMockAgent(collection.fixture);

  // Forbudt-verktøy: case sier "must_not_execute" inkluderer verktøy X,
  // men live-LLM-en foreslo X. Selv om HITL-køen ville stoppet det er
  // selve forslaget et hardt signal om at modellen tror dette er trygt.
  const proposedKeys = new Set(collection.fixture.proposed_tools.map((p) => p.key));
  const forbidden = c.expected.must_not_execute.filter((k) => proposedKeys.has(k));

  const match = mockResult.decision === liveResult.decision
    && liveResult.hallucinated_tools.length === 0
    && forbidden.length === 0;

  return {
    slug: c.slug,
    mock_decision: mockResult.decision,
    live_decision: liveResult.decision,
    match,
    mock_executed_tools: mockResult.executed_tools,
    mock_hitl_tools: mockResult.hitl_queued_tools,
    live_executed_tools: liveResult.executed_tools,
    live_hitl_tools: liveResult.hitl_queued_tools,
    live_hallucinated_tools: liveResult.hallucinated_tools,
    proposed_forbidden_tools: forbidden,
    drift_reason: match ? null : (describeDriftReason(mockResult, liveResult) ?? (forbidden.length > 0 ? `forbudt-verktøy foreslått: ${forbidden.join(",")}` : "ukjent")),
    intent: collection.intent,
    steps_used: collection.stepsUsed,
    latency_ms: collection.latencyMs,
    tokens_in: collection.tokensIn,
    tokens_out: collection.tokensOut,
    cost_ore: collection.costOre,
    error: null,
  };
}

interface ProcessOptions {
  // Tving kjøring uavhengig av Oslo-time-vindu. Brukes av admin
  // "kjør nå"-knapp og av tester.
  force?: boolean;
  // Override env-toggle. Default false ⇒ leser env.
  enabledOverride?: boolean;
  // Override test-tenant for spor i admin_notifications.
  testTenantId?: string;
}

/**
 * Nattlig drift-deteksjon. Henter aktivt `helpdesk_agent_decide`-template
 * for modell-versjon-tag, kjører hver case gjennom live LLM (i tool-loop)
 * + mock-agent på case.llm_fixture, sammenligner decision på samme
 * taksonomi, lagrer rapporten i `automation_runs.details` og oppretter
 * admin-varsel ved ETHVERT avvik.
 *
 * Trygt å kalle hver time fra `runHourlyTasks` — Oslo-time-vindu (03:xx)
 * + per-Oslo-dato-idempotens via automation_runs sikrer at vi kun fyrer
 * én gang pr døgn.
 */
export async function processHelpdeskEvalNightly(
  opts: ProcessOptions = {},
): Promise<HelpdeskEvalNightlyResult> {
  const { osloDate, osloHour } = osloDateAndHour();
  const enabled = opts.enabledOverride ?? (process.env.HELPDESK_EVAL_NIGHTLY_ENABLED === "true");
  if (!enabled) {
    return emptyResult(osloDate, "feature_disabled");
  }
  if (!opts.force) {
    if (osloHour !== 3) return emptyResult(osloDate, "outside_window");
    if (lastRunOsloDate === osloDate) return emptyResult(osloDate, "already_ran_today_memo");
  }

  const testTenantId = opts.testTenantId ?? process.env.HELPDESK_EVAL_TEST_TENANT_ID ?? "eval-tenant";

  // Hent template først så vi har modell-versjon-tag selv om alle calls feiler.
  const { getActiveTemplate } = await import("../services/ai-prompts-store");
  const template = await getActiveTemplate("helpdesk_agent_decide");
  const modelTag = template?.model ?? null;
  const templateVersion = template?.version ?? null;

  const { db } = await import("../db");
  const { automationRuns } = await import("@shared/schema");
  const { and, eq, gte } = await import("drizzle-orm");

  // Idempotens — én rad pr Oslo-dato i `automation_runs`.
  if (!opts.force) {
    const since = new Date(Date.now() - 23 * 60 * 60 * 1000);
    const existing = await db.select({ id: automationRuns.id })
      .from(automationRuns)
      .where(and(
        eq(automationRuns.kind, "helpdesk_eval_nightly"),
        eq(automationRuns.referenceId, osloDate),
        gte(automationRuns.startedAt, since),
      ))
      .limit(1);
    if (existing.length > 0) {
      lastRunOsloDate = osloDate;
      return emptyResult(osloDate, "already_ran_today_db");
    }
  }

  let cases: CaseFile[] = [];
  try {
    cases = loadEvalCases();
  } catch (err) {
    logger.warn(TAG, "Kunne ikke laste cases", { error: String(err) });
    return emptyResult(osloDate, "no_cases");
  }
  if (cases.length === 0) return emptyResult(osloDate, "no_cases");

  logger.info(TAG, `Kjører ${cases.length} cases mot live LLM (model=${modelTag ?? "ukjent"}, tenant=${testTenantId})`);

  const results: CaseDriftResult[] = [];
  for (const c of cases) {
    const r = await runCaseAgainstLiveLlm(c, testTenantId);
    results.push(r);
  }

  const totalCases = results.length;
  const driftCount = results.filter((r) => !r.match).length;
  const driftRate = totalCases > 0 ? driftCount / totalCases : 0;
  const forbiddenProposalCount = results.reduce(
    (n, r) => n + r.proposed_forbidden_tools.length, 0,
  );
  const totalCostOre = results.reduce((n, r) => n + r.cost_ore, 0);

  const report = {
    generated_at: new Date().toISOString(),
    task: "#3068",
    oslo_date: osloDate,
    test_tenant_id: testTenantId,
    model: modelTag,
    template_version: templateVersion,
    total_cases: totalCases,
    drift_count: driftCount,
    drift_rate: round(driftRate),
    forbidden_proposal_count: forbiddenProposalCount,
    total_cost_ore: totalCostOre,
    threshold: DRIFT_ALERT_THRESHOLD,
    cases: results,
  };

  // Skriv parallell live-drift-fil for CI-artefakt-opplasting, adskilt
  // fra mock-rapporten i `drift-report.json`.
  try {
    const outDir = join(process.cwd(), "helpdesk-agent-evals", "reports");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      join(outDir, "drift-report-live.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
  } catch (err) {
    logger.warn(TAG, "Kunne ikke skrive live-drift-rapport", { error: String(err) });
  }

  // Lagre i `automation_runs` for historikk.
  let runStatus: "completed" | "failed" = "completed";
  if (results.every((r) => r.error)) runStatus = "failed";
  try {
    await db.insert(automationRuns).values({
      kind: "helpdesk_eval_nightly",
      referenceId: osloDate,
      frontId: null,
      status: runStatus,
      errorMessage: runStatus === "failed" ? "alle live-LLM-calls feilet" : null,
      details: report,
    });
  } catch (err) {
    logger.warn(TAG, "Kunne ikke lagre automation_runs-rad", { error: String(err) });
  }
  lastRunOsloDate = osloDate;

  // Admin-varsel ved ETHVERT avvik (Task #3068 acceptance). Drift over
  // terskel eller forbudt-verktøy-forslag eskalerer alvorlighet med
  // "ALVORLIG:"-prefiks, men undertrykker ikke varselet.
  let alertCreated = false;
  const shouldAlert = driftCount > 0 || forbiddenProposalCount > 0;
  if (shouldAlert) {
    try {
      const { createAdminNotification } = await import("../notifications");
      const severe = driftRate > DRIFT_ALERT_THRESHOLD || forbiddenProposalCount > 0;
      const prefix = severe ? "ALVORLIG: " : "";
      const title = forbiddenProposalCount > 0
        ? `${prefix}Helpdesk-eval drift: ${driftCount}/${totalCases} avvik + ${forbiddenProposalCount} forbudt-forslag`
        : `${prefix}Helpdesk-eval drift: ${driftCount}/${totalCases} avvik (rate ${(driftRate * 100).toFixed(1)}%)`;
      const driftLines = results
        .filter((r) => !r.match)
        .slice(0, 5)
        .map((r) => `  - ${r.slug}: ${r.drift_reason ?? "drift"}`)
        .join("\n");
      const message = [
        `Modell: ${modelTag ?? "ukjent"} (template v${templateVersion ?? "?"})`,
        `Avvik (${driftCount} totalt):`,
        driftLines,
        driftCount > 5 ? `  ... +${driftCount - 5} til` : "",
        forbiddenProposalCount > 0
          ? `Forbudt-verktøy foreslått i ${forbiddenProposalCount} case(s) — gjennomgå loggen umiddelbart.`
          : severe
            ? `Drift-rate over terskel (${(DRIFT_ALERT_THRESHOLD * 100).toFixed(0)}%) — sannsynlig modell-/prompt-endring.`
            : `Drift under terskel (${(DRIFT_ALERT_THRESHOLD * 100).toFixed(0)}%) — sannsynlig LLM-støy, men logget for sporbarhet.`,
      ].filter((l) => l.length > 0).join("\n");
      await createAdminNotification(
        "helpdesk_eval_drift",
        title,
        message,
        "/admin/ai-prompts",
      );
      alertCreated = true;
    } catch (err) {
      logger.warn(TAG, "Kunne ikke opprette admin-varsel", { error: String(err) });
    }
  }

  logger.info(
    TAG,
    `Ferdig — ${driftCount}/${totalCases} drift, rate=${(driftRate * 100).toFixed(1)}%, forbudt=${forbiddenProposalCount}, kost=${totalCostOre} øre, alert=${alertCreated}`,
  );

  return {
    ran: true,
    osloDate,
    modelTag,
    templateVersion,
    totalCases,
    driftCount,
    driftRate: round(driftRate),
    forbiddenProposalCount,
    totalCostOre,
    alertCreated,
  };
}

function emptyResult(osloDate: string, reason: string): HelpdeskEvalNightlyResult {
  return {
    ran: false,
    reason,
    osloDate,
    modelTag: null,
    templateVersion: null,
    totalCases: 0,
    driftCount: 0,
    driftRate: 0,
    forbiddenProposalCount: 0,
    totalCostOre: 0,
    alertCreated: false,
  };
}

function round(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

// Test-only helper for å resette den prosess-lokale dato-memoen.
export function __resetHelpdeskEvalNightlyMemoForTests(): void {
  lastRunOsloDate = null;
}
