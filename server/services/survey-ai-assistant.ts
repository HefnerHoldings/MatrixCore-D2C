// Task #843 — AI-assistent for undersøkelse-byggeren.
//
// Tre operasjoner mot OpenAI via redigérbare prompt-templates:
//   - suggestQuestions   — 5–8 spørsmåls-forslag for en produkt-kategori
//   - suggestFlow        — komplett node-graf fra mål-beskrivelse
//   - improveFlow        — tekst-tilbakemelding + valgbare endringer
//
// Hver funksjon henter aktiv prompt fra `ai_prompt_templates`, kjører
// OpenAI med templatens model/temperature, logger en invokasjons-rad og
// returnerer parsed JSON. Ved feil eller ugyldig JSON kaster vi —
// kallere (admin-routes) returnerer 502/500 til klienten med beskrivelse.

import { runTemplate } from "./ai-prompts-store";
import type { SurveyGraph } from "@shared/schema";

export interface SuggestedQuestion {
  text: string;
  type: "star" | "single_choice" | "multi_choice" | "free_text";
  reason: string;
  options?: string[];
}

export interface SuggestQuestionsResult {
  questions: SuggestedQuestion[];
  invocationId?: string;
  costOre: number;
  latencyMs: number;
}

const VALID_QUESTION_TYPES = new Set(["star", "single_choice", "multi_choice", "free_text"]);

function coerceQuestions(value: unknown): SuggestedQuestion[] {
  if (!value || typeof value !== "object") return [];
  const arr = (value as { questions?: unknown }).questions;
  if (!Array.isArray(arr)) return [];
  return arr
    .map((row): SuggestedQuestion | null => {
      if (!row || typeof row !== "object") return null;
      const r = row as Record<string, unknown>;
      const text = typeof r.text === "string" ? r.text.trim() : "";
      const type = typeof r.type === "string" && VALID_QUESTION_TYPES.has(r.type)
        ? (r.type as SuggestedQuestion["type"])
        : "free_text";
      const reason = typeof r.reason === "string" ? r.reason.trim() : "";
      if (!text) return null;
      const options = Array.isArray(r.options)
        ? r.options
            .filter((o): o is string => typeof o === "string" && o.trim().length > 0)
            .map((o) => o.trim())
            .slice(0, 12)
        : undefined;
      return { text: text.slice(0, 500), type, reason: reason.slice(0, 280), options };
    })
    .filter((q): q is SuggestedQuestion => q !== null)
    .slice(0, 8);
}

export async function suggestQuestions(
  productCategory: string,
  extraPrompt: string | null | undefined,
  frontId: string | null,
): Promise<SuggestQuestionsResult> {
  const result = await runTemplate({
    key: "survey_suggest_questions",
    variables: {
      productCategory: productCategory || "ukjent",
      extraPrompt: extraPrompt ?? "",
    },
    expectJson: true,
    frontId,
  });
  const questions = coerceQuestions(result.parsed);
  return { questions, costOre: result.costOre, latencyMs: result.latencyMs };
}

export interface SuggestedNode {
  id: string;
  kind: "trigger" | "filter" | "question" | "logic" | "action";
  label?: string;
  position: { x: number; y: number };
  triggerKind?: "post_purchase" | "subscription_renewal" | "manual_segment";
  questionType?: "star" | "single_choice" | "multi_choice" | "free_text";
  questionText?: string;
  questionOptions?: string[];
  actionKind?: "thank_you" | "discount_code" | "redirect";
  filterKey?: string;
  filterValue?: string;
}

export interface SuggestedEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle: string | null;
}

export interface SuggestFlowResult {
  graph: { nodes: SuggestedNode[]; edges: SuggestedEdge[] };
  rationale: string;
  costOre: number;
  latencyMs: number;
}

const VALID_NODE_KINDS = new Set(["trigger", "filter", "question", "logic", "action"]);

function coerceFlow(value: unknown): { nodes: SuggestedNode[]; edges: SuggestedEdge[]; rationale: string } {
  if (!value || typeof value !== "object") return { nodes: [], edges: [], rationale: "" };
  const v = value as Record<string, unknown>;
  const nodesIn = Array.isArray(v.nodes) ? v.nodes : [];
  const edgesIn = Array.isArray(v.edges) ? v.edges : [];
  const rationale = typeof v.rationale === "string" ? v.rationale.slice(0, 800) : "";
  const nodes: SuggestedNode[] = [];
  const seenIds = new Set<string>();
  let xCursor = 80;
  for (const raw of nodesIn) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === "string" && r.id ? r.id : `n-${nodes.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const kind = typeof r.kind === "string" && VALID_NODE_KINDS.has(r.kind)
      ? (r.kind as SuggestedNode["kind"])
      : "question";
    const pos = (r.position && typeof r.position === "object")
      ? r.position as { x?: unknown; y?: unknown }
      : {};
    const x = typeof pos.x === "number" ? pos.x : xCursor;
    const y = typeof pos.y === "number" ? pos.y : 120;
    xCursor += 220;
    const node: SuggestedNode = {
      id: id.slice(0, 80),
      kind,
      position: { x, y },
      label: typeof r.label === "string" ? r.label.slice(0, 200) : kind,
    };
    if (kind === "trigger" && typeof r.triggerKind === "string") {
      node.triggerKind = r.triggerKind as SuggestedNode["triggerKind"];
    }
    if (kind === "question") {
      if (typeof r.questionType === "string" && VALID_QUESTION_TYPES.has(r.questionType)) {
        node.questionType = r.questionType as SuggestedNode["questionType"];
      } else {
        node.questionType = "free_text";
      }
      if (typeof r.questionText === "string") node.questionText = r.questionText.slice(0, 500);
      if (Array.isArray(r.questionOptions)) {
        node.questionOptions = r.questionOptions
          .filter((o): o is string => typeof o === "string" && o.length > 0)
          .map((o) => o.slice(0, 200))
          .slice(0, 12);
      }
    }
    if (kind === "action" && typeof r.actionKind === "string") {
      node.actionKind = r.actionKind as SuggestedNode["actionKind"];
    }
    if (kind === "filter") {
      if (typeof r.filterKey === "string") node.filterKey = r.filterKey.slice(0, 80);
      if (typeof r.filterValue === "string") node.filterValue = r.filterValue.slice(0, 200);
    }
    nodes.push(node);
    if (nodes.length >= 12) break;
  }
  const edges: SuggestedEdge[] = [];
  for (const raw of edgesIn) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Record<string, unknown>;
    const source = typeof e.source === "string" ? e.source : "";
    const target = typeof e.target === "string" ? e.target : "";
    if (!source || !target) continue;
    if (!seenIds.has(source) || !seenIds.has(target)) continue;
    const id = typeof e.id === "string" && e.id ? e.id : `e-${edges.length + 1}`;
    const sourceHandle = typeof e.sourceHandle === "string" ? e.sourceHandle : null;
    edges.push({ id: id.slice(0, 120), source, target, sourceHandle });
    if (edges.length >= 30) break;
  }
  return { nodes, edges, rationale };
}

export async function suggestFlow(
  goalDescription: string,
  frontName: string,
  frontId: string | null,
): Promise<SuggestFlowResult> {
  const result = await runTemplate({
    key: "survey_suggest_flow",
    variables: { goalDescription: goalDescription || "", frontName: frontName || "" },
    expectJson: true,
    frontId,
  });
  const flow = coerceFlow(result.parsed);
  return {
    graph: { nodes: flow.nodes, edges: flow.edges },
    rationale: flow.rationale,
    costOre: result.costOre,
    latencyMs: result.latencyMs,
  };
}

export interface ImprovementSuggestion {
  title: string;
  description: string;
  severity: "info" | "warn" | "important";
}

export interface ImproveFlowResult {
  feedback: string;
  suggestions: ImprovementSuggestion[];
  costOre: number;
  latencyMs: number;
}

const VALID_SEVERITIES = new Set(["info", "warn", "important"]);

function coerceImprovement(value: unknown): { feedback: string; suggestions: ImprovementSuggestion[] } {
  if (!value || typeof value !== "object") return { feedback: "", suggestions: [] };
  const v = value as Record<string, unknown>;
  const feedback = typeof v.feedback === "string" ? v.feedback.slice(0, 1000) : "";
  const arr = Array.isArray(v.suggestions) ? v.suggestions : [];
  const suggestions: ImprovementSuggestion[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const title = typeof r.title === "string" ? r.title.trim() : "";
    const description = typeof r.description === "string" ? r.description.trim() : "";
    if (!title || !description) continue;
    const sev = typeof r.severity === "string" && VALID_SEVERITIES.has(r.severity)
      ? (r.severity as ImprovementSuggestion["severity"])
      : "info";
    suggestions.push({
      title: title.slice(0, 200),
      description: description.slice(0, 600),
      severity: sev,
    });
    if (suggestions.length >= 8) break;
  }
  return { feedback, suggestions };
}

export async function improveFlow(
  graph: SurveyGraph | unknown,
  focusArea: string | null | undefined,
  frontId: string | null,
): Promise<ImproveFlowResult> {
  const compact = JSON.stringify(graph).slice(0, 6000);
  const result = await runTemplate({
    key: "survey_improve_flow",
    variables: { graphJson: compact, focusArea: focusArea ?? "" },
    expectJson: true,
    frontId,
  });
  const parsed = coerceImprovement(result.parsed);
  return {
    feedback: parsed.feedback,
    suggestions: parsed.suggestions,
    costOre: result.costOre,
    latencyMs: result.latencyMs,
  };
}
