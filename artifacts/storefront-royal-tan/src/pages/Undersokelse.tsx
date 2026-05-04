// Storefront-renderer for undersøkelser.
//
// Bruker ren `fetch` mot /api/storefront/v1/survey/:token (ikke i SDK-en
// fordi dette er sjelden brukt + ingen behov for Zod-validering på
// klient-siden). Cross-device-state lagres på serveren via /state.

import { useEffect, useMemo, useState } from "react";
import { useRoute } from "wouter";

interface GraphNode {
  id: string;
  kind: "trigger" | "filter" | "question" | "logic" | "action";
  label?: string;
  questionType?: "star" | "single_choice" | "multi_choice" | "free_text";
  questionText?: string;
  questionOptions?: string[];
  actionKind?: "thank_you" | "discount_code" | "redirect";
  logicQuestionId?: string;
  logicOperator?: "eq" | "neq" | "lt" | "lte" | "gt" | "gte" | "contains";
  logicValue?: string;
}

interface GraphEdge { id: string; source: string; target: string; sourceHandle?: string | null }
interface SurveyData {
  survey: { id: string; title: string; description: string | null };
  graph: { nodes: GraphNode[]; edges: GraphEdge[] };
  state: Record<string, unknown>;
  expiresAt: string;
}

const baseUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MATRIXCORE_BASE_URL ?? "";

function compare(left: unknown, op: string, right: string): boolean {
  const ln = Number(left); const rn = Number(right);
  switch (op) {
    case "eq": return String(left) === right;
    case "neq": return String(left) !== right;
    case "lt": return Number.isFinite(ln) && Number.isFinite(rn) && ln < rn;
    case "lte": return Number.isFinite(ln) && Number.isFinite(rn) && ln <= rn;
    case "gt": return Number.isFinite(ln) && Number.isFinite(rn) && ln > rn;
    case "gte": return Number.isFinite(ln) && Number.isFinite(rn) && ln >= rn;
    case "contains":
      if (Array.isArray(left)) return left.map(String).includes(right);
      return String(left ?? "").includes(right);
    default: return false;
  }
}

function nextNode(graph: SurveyData["graph"], currentId: string, answers: Record<string, unknown>): string | null {
  const node = graph.nodes.find((n) => n.id === currentId);
  if (!node) return null;
  const out = graph.edges.filter((e) => e.source === currentId);
  if (out.length === 0) return null;
  if (node.kind === "logic" && node.logicQuestionId && node.logicOperator) {
    const v = answers[node.logicQuestionId];
    const ok = compare(v, node.logicOperator, String(node.logicValue ?? ""));
    const hit = out.find((e) => e.sourceHandle === (ok ? "true" : "false"));
    return hit?.target ?? out[0].target;
  }
  if (node.kind === "question" && node.questionType === "single_choice") {
    const v = answers[node.id];
    if (typeof v === "string") {
      const hit = out.find((e) => e.sourceHandle === v);
      if (hit) return hit.target;
    }
  }
  return out[0].target;
}

function firstQuestion(graph: SurveyData["graph"]): string | null {
  const trigger = graph.nodes.find((n) => n.kind === "trigger");
  if (!trigger) return null;
  let cur: string | null = trigger.id;
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur)) return null;
    seen.add(cur);
    const node = graph.nodes.find((n) => n.id === cur);
    if (!node) return null;
    if (node.kind === "question" || node.kind === "action") return node.id;
    cur = nextNode(graph, cur, {});
  }
  return null;
}

export default function Undersokelse(): JSX.Element {
  const [, params] = useRoute("/undersokelse/:token");
  const token = params?.token ?? "";
  const [data, setData] = useState<SurveyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`${baseUrl}/api/storefront/v1/survey/${encodeURIComponent(token)}`)
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? `HTTP ${r.status}`);
        }
        return r.json() as Promise<SurveyData>;
      })
      .then((d) => {
        if (cancelled) return;
        setData(d);
        const initialAnswers = (d.state?.answers as Record<string, unknown>) ?? {};
        const startAt = (d.state?.currentId as string) ?? firstQuestion(d.graph);
        setAnswers(initialAnswers);
        setCurrentId(startAt);
      })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token]);

  // Persistér state ved hver svar-endring (debounce-fritt — undersøkelser er korte).
  useEffect(() => {
    if (!data || !currentId) return;
    const id = window.setTimeout(() => {
      fetch(`${baseUrl}/api/storefront/v1/survey/${encodeURIComponent(token)}/state`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: { answers, currentId } }),
      }).catch(() => { /* noop */ });
    }, 400);
    return () => window.clearTimeout(id);
  }, [answers, currentId, data, token]);

  const currentNode = useMemo(() => data?.graph.nodes.find((n) => n.id === currentId) ?? null, [data, currentId]);

  function setAnswer(qId: string, value: unknown) {
    setAnswers((a) => ({ ...a, [qId]: value }));
  }

  function goNext() {
    if (!data || !currentNode) return;
    let cursor: string | null = currentNode.id;
    let nxt: string | null = nextNode(data.graph, cursor, answers);
    // Hopp gjennom logic/filter/trigger til neste spørsmål eller action.
    while (nxt) {
      const n = data.graph.nodes.find((x) => x.id === nxt);
      if (!n) break;
      if (n.kind === "question" || n.kind === "action") { cursor = nxt; break; }
      nxt = nextNode(data.graph, nxt, answers);
    }
    setCurrentId(nxt);
  }

  async function submitAll() {
    if (!data) return;
    const starScores: Record<string, number> = {};
    const freeText: Record<string, string> = {};
    const choices: Record<string, string | string[]> = {};
    for (const n of data.graph.nodes) {
      if (n.kind !== "question") continue;
      const v = answers[n.id];
      if (n.questionType === "star" && typeof v === "number") starScores[n.id] = v;
      else if (n.questionType === "free_text" && typeof v === "string") freeText[n.id] = v;
      else if (n.questionType === "single_choice" && typeof v === "string") choices[n.id] = v;
      else if (n.questionType === "multi_choice" && Array.isArray(v)) choices[n.id] = v.map(String);
    }
    const r = await fetch(`${baseUrl}/api/storefront/v1/survey/${encodeURIComponent(token)}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starScores, freeText, choices }),
    });
    if (r.ok) setDone(true);
    else {
      const j = await r.json().catch(() => ({}));
      setError(j.error ?? `HTTP ${r.status}`);
    }
  }

  if (loading) return <div data-testid="text-survey-loading">Laster undersøkelse…</div>;
  if (error) return <div data-testid="text-survey-error" style={{ color: "#b91c1c" }}>Kan ikke åpne undersøkelsen: {error}</div>;
  if (done) return <div data-testid="text-survey-done"><h1>Tusen takk!</h1><p>Svaret ditt er registrert.</p></div>;
  if (!data) return <div>Ingen data</div>;

  return (
    <section data-testid="section-survey">
      <h1>{data.survey.title}</h1>
      {data.survey.description ? <p style={{ color: "#555" }}>{data.survey.description}</p> : null}
      {currentNode && currentNode.kind === "question" ? (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontWeight: 600 }}>{currentNode.questionText}</div>
          {currentNode.questionType === "star" ? (
            <div style={{ marginTop: 8 }}>
              {[1, 2, 3, 4, 5].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setAnswer(currentNode.id, s)}
                  style={{ marginRight: 8, padding: "6px 10px", border: answers[currentNode.id] === s ? "2px solid #111" : "1px solid #ccc", background: "#fff", cursor: "pointer" }}
                  data-testid={`btn-star-${s}`}
                >{s}</button>
              ))}
            </div>
          ) : null}
          {currentNode.questionType === "single_choice" ? (
            <div style={{ marginTop: 8 }}>
              {(currentNode.questionOptions ?? []).map((opt) => (
                <label key={opt} style={{ display: "block", padding: 4 }}>
                  <input type="radio" name={currentNode.id} checked={answers[currentNode.id] === opt} onChange={() => setAnswer(currentNode.id, opt)} data-testid={`radio-${opt}`} />
                  <span style={{ marginLeft: 8 }}>{opt}</span>
                </label>
              ))}
            </div>
          ) : null}
          {currentNode.questionType === "multi_choice" ? (
            <div style={{ marginTop: 8 }}>
              {(currentNode.questionOptions ?? []).map((opt) => {
                const cur = (answers[currentNode.id] as string[] | undefined) ?? [];
                const checked = cur.includes(opt);
                return (
                  <label key={opt} style={{ display: "block", padding: 4 }}>
                    <input type="checkbox" checked={checked} onChange={() => setAnswer(currentNode.id, checked ? cur.filter((c) => c !== opt) : [...cur, opt])} data-testid={`check-${opt}`} />
                    <span style={{ marginLeft: 8 }}>{opt}</span>
                  </label>
                );
              })}
            </div>
          ) : null}
          {currentNode.questionType === "free_text" ? (
            <textarea
              value={(answers[currentNode.id] as string) ?? ""}
              onChange={(e) => setAnswer(currentNode.id, e.target.value)}
              style={{ marginTop: 8, width: "100%", minHeight: 80, padding: 8 }}
              data-testid="input-freetext"
            />
          ) : null}
          <div style={{ marginTop: 16 }}>
            <button type="button" onClick={goNext} style={{ padding: "8px 16px", background: "#111", color: "#fff", border: "none", cursor: "pointer" }} data-testid="btn-next">
              Neste
            </button>
          </div>
        </div>
      ) : null}
      {currentNode && currentNode.kind === "action" ? (
        <div style={{ marginTop: 16 }}>
          <button type="button" onClick={submitAll} style={{ padding: "10px 20px", background: "#111", color: "#fff", border: "none", cursor: "pointer" }} data-testid="btn-submit">
            Send inn svar
          </button>
        </div>
      ) : null}
      {!currentNode ? (
        <div style={{ marginTop: 16 }}>
          <button type="button" onClick={submitAll} style={{ padding: "10px 20px", background: "#111", color: "#fff", border: "none", cursor: "pointer" }} data-testid="btn-submit">
            Send inn svar
          </button>
        </div>
      ) : null}
    </section>
  );
}
