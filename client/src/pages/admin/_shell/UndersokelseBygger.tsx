// Undersøkelse-bygger.
//
// To-modus-side under marked-huben:
//   1. Liste over undersøkelser når ?id ikke er satt (med "ny" og publish-status)
//   2. Bygger med React Flow når ?id=… er satt:
//        [ Node-bibliotek ]  [ Reactflow-canvas ]  [ Inspektør / Checklist / Invitasjoner ]
//
// Bevisst kompakt — det viktige er at flyten kjører ende-til-ende:
// admin lager graf → publish (med pre-publish-checklist) → invitasjoner.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
  type Node as RFNode,
  type Edge as RFEdge,
  type Connection,
  type NodeChange,
  type EdgeChange,
} from "@xyflow/react";
import { useTranslation } from "react-i18next";
import "@xyflow/react/dist/style.css";

import { NerveShell, ACCENTS, markedNav, StatusPill } from "./_shell";
import { HubTabs, UNDERSOKELSER_HUB_TABS } from "./HubTabs";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.violet ?? ACCENTS.cyan;

// ---- Typer (speiler shared/schema/surveys.ts uten å pakke inn drizzle-typer) ----

type NodeKind = "trigger" | "filter" | "question" | "logic" | "action";
type QuestionType = "star" | "single_choice" | "multi_choice" | "free_text";
type TriggerKind = "post_purchase" | "subscription_renewal" | "manual_segment";
type ActionKind = "thank_you" | "discount_code" | "redirect";

interface SurveyNodeData {
  kind: NodeKind;
  label?: string;
  triggerKind?: TriggerKind;
  delayHours?: number;
  filterKey?: string;
  filterValue?: string;
  questionType?: QuestionType;
  questionText?: string;
  questionOptions?: string[];
  required?: boolean;
  logicQuestionId?: string;
  logicOperator?: "eq" | "neq" | "lt" | "lte" | "gt" | "gte" | "contains";
  logicValue?: string;
  actionKind?: ActionKind;
  [k: string]: unknown;
}

interface SurveyRow {
  id: string;
  slug: string;
  title: string;
  status: string;
  currentVersionId: string | null;
  updatedAt: string;
}

interface SurveyVersionRow {
  id: string;
  version: number;
  graphJson: { nodes: Array<{ id: string; kind: NodeKind; position: { x: number; y: number }; [k: string]: unknown }>; edges: Array<{ id: string; source: string; target: string; sourceHandle?: string | null }> };
  checklistJson: Record<string, boolean>;
  publishedAt: string | null;
}

interface SurveyDetailResponse { survey: SurveyRow & { description: string | null }; versions: SurveyVersionRow[] }

const NODE_LIBRARY: Array<{ kind: NodeKind; label: string; defaults: Partial<SurveyNodeData> }> = [
  { kind: "trigger",  label: "Trigger",       defaults: { triggerKind: "post_purchase", delayHours: 24, label: t("undersokelseBygger:etterKjoep") } },
  { kind: "filter",   label: t("undersokelseBygger:maalgruppeFilter"), defaults: { filterKey: "is_subscriber", filterValue: "true", label: "Filter" } },
  { kind: "question", label: t("undersokelseBygger:stjerneSpoersmaal"), defaults: { questionType: "star", questionText: t("undersokelseBygger:hvorFornoeydErDu"), required: true, label: "Stjerne" } },
  { kind: "question", label: "Enkeltvalg",       defaults: { questionType: "single_choice", questionText: t("undersokelseBygger:velgEtAlternativ"), questionOptions: ["A", "B"], required: true, label: "Enkeltvalg" } },
  { kind: "question", label: "Fritekst",         defaults: { questionType: "free_text", questionText: "Si noe mer…", label: "Fritekst" } },
  { kind: "logic",    label: "Forgrening (true/false)", defaults: { logicOperator: "gte", logicValue: "4", label: "Logikk" } },
  { kind: "action",   label: "Takk-side",        defaults: { actionKind: "thank_you", label: "Takk" } },
  { kind: "action",   label: "Rabattkode",       defaults: { actionKind: "discount_code", label: "Rabattkode" } },
];

function nodeBg(kind: NodeKind): string {
  switch (kind) {
    case "trigger":  return "border-emerald-400 bg-emerald-50";
    case "filter":   return "border-sky-400 bg-sky-50";
    case "question": return "border-stone-400 bg-white";
    case "logic":    return "border-amber-400 bg-amber-50";
    case "action":   return "border-violet-400 bg-violet-50";
  }
}

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function toRfNode(n: { id: string; kind: NodeKind; position: { x: number; y: number }; [k: string]: unknown }): RFNode {
  const data = { ...n } as SurveyNodeData;
  return {
    id: n.id,
    position: n.position,
    data: { ...data, label: (data.label as string) ?? n.kind },
    type: "default",
    className: `border ${nodeBg(n.kind)} text-[12px] !rounded-none`,
    sourcePosition: "right" as const,
    targetPosition: "left" as const,
  };
}

// ---- Liste-modus ----------------------------------------------------------

function SurveysList(): JSX.Element {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const list = useQuery<{ surveys: SurveyRow[] }>({
    queryKey: ["/api/admin/surveys"],
  });
  const create = useMutation({
    mutationFn: async (input: { slug: string; title: string }) => {
      const r = await apiRequest("POST", "/api/admin/surveys", input);
      return (await r.json()) as { survey: SurveyRow };
    },
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/surveys"] });
      setLocation(`/admin/marked/undersokelse-bygger?id=${d.survey.id}`);
    },
  });
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");

  return (
    <NerveShell hub="marked" title={t("undersokelseBygger:undersoekelserBygger")} subtitle="Visuell node-graf-bygger med signerte engangs-lenker." accent={accent} navSections={markedNav("undersokelser")} activePageId="undersokelser">
      <HubTabs activeId="undersokelser" tabs={UNDERSOKELSER_HUB_TABS} />
      <div className="border border-stone-200 bg-white p-4 mb-4">
        <div className="text-[13px] font-medium mb-2">{t("adminPages.undersokelseBygger.newSurveyTitle")}</div>
        <div className="flex items-end gap-2">
          <label className="text-[12px] flex-1">
            <div className="text-stone-600 mb-1">{t("adminPages.undersokelseBygger.slugLabel")}</div>
            <input value={slug} onChange={(e) => setSlug(e.target.value)} className="border border-stone-300 px-2 py-1 w-full" placeholder="csat-juni" data-testid="input-survey-slug" />
          </label>
          <label className="text-[12px] flex-1">
            <div className="text-stone-600 mb-1">{t("adminPages.undersokelseBygger.titleLabel")}</div>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="border border-stone-300 px-2 py-1 w-full" placeholder="CSAT juni" data-testid="input-survey-title" />
          </label>
          <button
            type="button"
            disabled={!slug || !title || create.isPending}
            onClick={() => create.mutate({ slug, title })}
            className="text-[12px] bg-stone-900 text-white px-3 py-2 hover:bg-stone-800 disabled:opacity-50"
            data-testid="btn-create-survey"
          >
            {t("adminPages.undersokelseBygger.createBtn")}
          </button>
        </div>
        {create.error ? <div className="text-[12px] text-red-700 mt-2">{describeError(create.error)}</div> : null}
      </div>

      {list.isLoading ? <LoadingPanel label={t("adminPages.undersokelseBygger.loadingSurveys")} /> : null}
      {list.error ? <ErrorBanner detail={describeError(list.error)} onRetry={() => list.refetch()} /> : null}
      {list.data ? (
        <div className="border border-stone-200 bg-white">
          <table className="w-full text-[12px]">
            <thead className="bg-stone-50 text-stone-600">
              <tr>
                <th className="px-3 py-2 text-left">{t("adminPages.undersokelseBygger.colTitle")}</th>
                <th className="px-3 py-2 text-left">{t("adminPages.undersokelseBygger.colSlug")}</th>
                <th className="px-3 py-2 text-left">{t("adminPages.undersokelseBygger.colStatus")}</th>
                <th className="px-3 py-2 text-right">{t("adminPages.undersokelseBygger.colUpdated")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.surveys.length === 0 ? (
                <tr><td colSpan={4} className="px-3 py-4 text-stone-500 italic" data-testid="text-empty-surveys">{t("adminPages.undersokelseBygger.noSurveys")}</td></tr>
              ) : list.data.surveys.map((s) => (
                <tr
                  key={s.id}
                  className="border-t border-stone-200 cursor-pointer hover:bg-stone-50"
                  onClick={() => setLocation(`/admin/marked/undersokelse-bygger?id=${s.id}`)}
                  data-testid={`row-survey-${s.id}`}
                >
                  <td className="px-3 py-2">{s.title}</td>
                  <td className="px-3 py-2 text-stone-600">{s.slug}</td>
                  <td className="px-3 py-2">
                    <StatusPill tone={s.status === "published" ? "ok" : "neutral"}>{s.status}</StatusPill>
                  </td>
                  <td className="px-3 py-2 text-right text-stone-500">{new Date(s.updatedAt).toLocaleString("nb-NO")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </NerveShell>
  );
}

// ---- Editor-modus ---------------------------------------------------------

function EditorInner({ surveyId }: { surveyId: string }): JSX.Element {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const detail = useQuery<SurveyDetailResponse>({
    queryKey: [`/api/admin/surveys/${surveyId}`],
  });

  const [nodes, setNodes] = useState<RFNode[]>([]);
  const [edges, setEdges] = useState<RFEdge[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<Record<string, boolean>>({
    consentText: false,
    rewardUnder1000: false,
    ageGate18: false,
    termsPage: false,
  });
  const [recipients, setRecipients] = useState("");
  // Task #843 — hvilken AI-modal er åpen, om noen.
  const [aiModal, setAiModal] = useState<"questions" | "flow" | "improve" | null>(null);

  // Last graf fra siste versjon (helst draft-versjon=0, ellers nyeste).
  useEffect(() => {
    if (!detail.data) return;
    const versions = detail.data.versions;
    const draft = versions.find((v) => v.version === 0);
    const target = draft ?? versions[versions.length - 1];
    if (target) {
      setNodes(target.graphJson.nodes.map((n) => toRfNode(n as never)));
      setEdges(target.graphJson.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? undefined })));
      setChecklist({ consentText: false, rewardUnder1000: false, ageGate18: false, termsPage: false, ...(target.checklistJson ?? {}) });
    } else {
      // Initial trigger-node midt i canvas.
      const id = newId("trigger");
      setNodes([toRfNode({ id, kind: "trigger", position: { x: 80, y: 80 }, triggerKind: "post_purchase", label: t("undersokelseBygger:etterKjoep") })]);
    }
  }, [detail.data?.survey.id]);

  const addNode = useCallback((entry: typeof NODE_LIBRARY[number]) => {
    const id = newId(entry.kind);
    const node = toRfNode({
      id,
      kind: entry.kind,
      position: { x: 200 + Math.random() * 200, y: 120 + Math.random() * 200 },
      ...entry.defaults,
    });
    setNodes((cur) => [...cur, node]);
  }, []);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((nds) => applyNodeChanges(changes, nds));
  }, []);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setEdges((eds) => applyEdgeChanges(changes, eds));
  }, []);
  const onConnect = useCallback((c: Connection) => {
    setEdges((eds) => addEdge({ ...c, id: newId("e") }, eds));
  }, []);
  const onSelectionChange = useCallback(({ nodes: sel }: { nodes: RFNode[] }) => {
    setSelectedId(sel[0]?.id ?? null);
  }, []);

  const buildGraph = useCallback(() => ({
    nodes: nodes.map((n) => {
      const d = n.data as SurveyNodeData;
      return {
        id: n.id,
        kind: d.kind,
        position: { x: n.position.x, y: n.position.y },
        label: d.label,
        triggerKind: d.triggerKind,
        delayHours: d.delayHours,
        filterKey: d.filterKey,
        filterValue: d.filterValue,
        questionType: d.questionType,
        questionText: d.questionText,
        questionOptions: d.questionOptions,
        required: d.required,
        logicQuestionId: d.logicQuestionId,
        logicOperator: d.logicOperator,
        logicValue: d.logicValue,
        actionKind: d.actionKind,
      };
    }),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null })),
  }), [nodes, edges]);

  const saveDraft = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("PUT", `/api/admin/surveys/${surveyId}`, {
        draftGraph: buildGraph(),
        draftChecklist: checklist,
      });
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/surveys/${surveyId}`] }),
  });

  const publish = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", `/api/admin/surveys/${surveyId}/publish`, {
        graph: buildGraph(),
        checklist,
      });
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/admin/surveys/${surveyId}`] }),
  });

  const sendInvitations = useMutation({
    mutationFn: async () => {
      const list = recipients
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => line.includes("@") ? { email: line } : { phone: line });
      if (list.length === 0) throw new Error("Ingen mottakere");
      const r = await apiRequest("POST", `/api/admin/surveys/${surveyId}/invitations`, {
        recipients: list,
      });
      return r.json();
    },
    onSuccess: () => setRecipients(""),
  });

  if (detail.isLoading) {
    return (
      <NerveShell hub="marked" title={t("undersokelseBygger:undersoekelserBygger")} accent={accent} navSections={markedNav("undersokelse-bygger")} activePageId="undersokelse-bygger">
        <HubTabs activeId="undersokelser" tabs={UNDERSOKELSER_HUB_TABS} />
        <LoadingPanel label={t("undersokelseBygger:laster")} />
      </NerveShell>
    );
  }
  if (detail.error || !detail.data) {
    return (
      <NerveShell hub="marked" title={t("undersokelseBygger:undersoekelserBygger")} accent={accent} navSections={markedNav("undersokelse-bygger")} activePageId="undersokelse-bygger">
        <HubTabs activeId="undersokelser" tabs={UNDERSOKELSER_HUB_TABS} />
        <ErrorBanner detail={describeError(detail.error)} onRetry={() => detail.refetch()} />
      </NerveShell>
    );
  }
  const survey = detail.data.survey;
  const selected = nodes.find((n) => n.id === selectedId);
  const checklistComplete = checklist.consentText && checklist.rewardUnder1000 && checklist.ageGate18 && checklist.termsPage;

  return (
    <NerveShell
      hub="marked"
      title={t("undersokelseBygger:undersoekelse", { surveytitle: survey.title })}
      subtitle={`${survey.status} · slug ${survey.slug}`}
      accent={accent}
      navSections={markedNav("undersokelse-bygger")}
      activePageId="undersokelse-bygger"
    >
      <HubTabs activeId="undersokelser" tabs={UNDERSOKELSER_HUB_TABS} />
      <div className="flex items-center justify-between border border-stone-200 bg-white px-3 py-2 mb-3">
        <div className="text-[13px]">{survey.title}</div>
        <div className="flex items-center gap-2">
          {/* Task #843 — AI-assistent (3 knapper). Skjult automatisk bak
              `survey_ai_assistant`-feature; vi laster knappene alltid og
              lar serveren returnere 403 hvis featuren er av. */}
          <button type="button" onClick={() => setAiModal("questions")} className="text-[12px] border border-violet-400 text-violet-700 px-3 py-1.5 hover:bg-violet-50" data-testid="btn-ai-suggest-questions">
            {t("adminPages.undersokelseBygger.aiSuggestQuestions")}
          </button>
          <button type="button" onClick={() => setAiModal("flow")} className="text-[12px] border border-violet-400 text-violet-700 px-3 py-1.5 hover:bg-violet-50" data-testid="btn-ai-suggest-flow">
            {t("adminPages.undersokelseBygger.aiSuggestFlow")}
          </button>
          <button type="button" onClick={() => setAiModal("improve")} className="text-[12px] border border-violet-400 text-violet-700 px-3 py-1.5 hover:bg-violet-50" data-testid="btn-ai-improve-flow">
            {t("adminPages.undersokelseBygger.aiImproveFlow")}
          </button>
          <span className="w-px h-4 bg-stone-200" />
          <button type="button" onClick={() => saveDraft.mutate()} disabled={saveDraft.isPending} className="text-[12px] border border-stone-300 px-3 py-1.5 hover:bg-stone-50" data-testid="btn-save-draft">
            {saveDraft.isPending ? t("adminPages.undersokelseBygger.savingDraft") : t("adminPages.undersokelseBygger.saveDraft")}
          </button>
          <button type="button" onClick={() => publish.mutate()} disabled={!checklistComplete || publish.isPending} className="text-[12px] bg-stone-900 text-white px-3 py-1.5 hover:bg-stone-800 disabled:opacity-50" data-testid="btn-publish">
            {publish.isPending ? t("adminPages.undersokelseBygger.publishing") : t("adminPages.undersokelseBygger.publishNew")}
          </button>
        </div>
      </div>
      {aiModal === "questions" ? (
        <AiSuggestQuestionsModal
          onClose={() => setAiModal(null)}
          onAccept={(picked) => {
            const startX = 200 + 220 * (nodes.length % 4);
            const startY = 120 + 140 * Math.floor(nodes.length / 4);
            const newNodes: RFNode[] = picked.map((q, idx) => {
              const id = newId("question");
              return toRfNode({
                id,
                kind: "question",
                position: { x: startX + idx * 30, y: startY + idx * 30 },
                questionType: q.type,
                questionText: q.text,
                questionOptions: q.options,
                required: false,
                label: q.text.slice(0, 24) || t("undersokelseBygger:spoersmaal"),
              } as never);
            });
            setNodes((cur) => [...cur, ...newNodes]);
            setAiModal(null);
          }}
        />
      ) : null}
      {aiModal === "flow" ? (
        <AiSuggestFlowModal
          frontName={survey.title}
          onClose={() => setAiModal(null)}
          onApply={(graph, mode) => {
            const newNodes = graph.nodes.map((n) => toRfNode({
              ...(n as Record<string, unknown>),
              id: mode === "merge" ? `${n.id}-${Math.random().toString(36).slice(2, 5)}` : n.id,
              kind: n.kind,
              position: n.position,
            } as never));
            const idMap = new Map<string, string>();
            graph.nodes.forEach((n, i) => idMap.set(n.id, newNodes[i]!.id));
            const newEdges: RFEdge[] = graph.edges.map((e) => ({
              id: newId("e"),
              source: idMap.get(e.source) ?? e.source,
              target: idMap.get(e.target) ?? e.target,
              sourceHandle: e.sourceHandle ?? undefined,
            }));
            if (mode === "replace") {
              setNodes(newNodes);
              setEdges(newEdges);
            } else {
              setNodes((cur) => [...cur, ...newNodes]);
              setEdges((cur) => [...cur, ...newEdges]);
            }
            setAiModal(null);
          }}
        />
      ) : null}
      {aiModal === "improve" ? (
        <AiImproveFlowModal
          graph={buildGraph()}
          onClose={() => setAiModal(null)}
        />
      ) : null}
      {publish.error ? <div className="text-[12px] text-red-700 mb-2" data-testid="text-publish-error">{describeError(publish.error)}</div> : null}

      <div className="grid grid-cols-[220px_1fr_320px] gap-3" style={{ height: "calc(100vh - 280px)" }}>
        <div className="border border-stone-200 bg-white overflow-y-auto">
          <div className="px-3 py-2 text-[11px] font-medium text-stone-600 uppercase tracking-wide">{t("adminPages.undersokelseBygger.nodeLibrary")}</div>
          <div className="px-3 pb-3 space-y-1">
            {NODE_LIBRARY.map((entry, i) => (
              <button
                key={i}
                type="button"
                onClick={() => addNode(entry)}
                className={`w-full text-left text-[12px] px-2 py-1 border ${nodeBg(entry.kind)} hover:opacity-80`}
                data-testid={`btn-add-${entry.kind}-${i}`}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div className="border border-stone-200 bg-white" data-testid="canvas-survey">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onSelectionChange={onSelectionChange}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1} color="#e7e5e4" />
            <MiniMap pannable zoomable />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        <div className="border border-stone-200 bg-white overflow-y-auto p-3 space-y-4">
          {selected ? (
            <NodeInspector
              node={selected}
              onChange={(patch) => setNodes((cur) => cur.map((n) => n.id === selected.id ? { ...n, data: { ...n.data, ...patch } } : n))}
              onDelete={() => {
                setNodes((cur) => cur.filter((n) => n.id !== selected.id));
                setEdges((eds) => eds.filter((e) => e.source !== selected.id && e.target !== selected.id));
                setSelectedId(null);
              }}
            />
          ) : (
            <div className="text-[12px] text-stone-500 italic">{t("adminPages.undersokelseBygger.selectNodeHint")}</div>
          )}

          <div>
            <div className="text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adminPages.undersokelseBygger.checklistTitle")}</div>
            {[
              ["consentText",     t("adminPages.undersokelseBygger.checkConsent")],
              ["rewardUnder1000", t("adminPages.undersokelseBygger.checkRewardLimit")],
              ["ageGate18",       t("adminPages.undersokelseBygger.checkAgeGate")],
              ["termsPage",       t("adminPages.undersokelseBygger.checkTerms")],
            ].map(([k, label]) => (
              <label key={k as string} className="flex items-center gap-2 text-[12px] py-0.5">
                <input type="checkbox" checked={!!checklist[k as string]} onChange={(e) => setChecklist((c) => ({ ...c, [k as string]: e.target.checked }))} data-testid={`check-${k}`} />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div>
            <div className="text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">{t("adminPages.undersokelseBygger.sendInvitations")}</div>
            <textarea
              value={recipients}
              onChange={(e) => setRecipients(e.target.value)}
              className="w-full border border-stone-300 px-2 py-1 text-[12px] h-24"
              placeholder={t("adminPages.undersokelseBygger.recipientsPlaceholder")}
              data-testid="input-recipients"
            />
            <button
              type="button"
              onClick={() => sendInvitations.mutate()}
              disabled={!survey.currentVersionId || sendInvitations.isPending}
              className="text-[12px] mt-2 bg-stone-900 text-white px-3 py-1.5 hover:bg-stone-800 disabled:opacity-50"
              data-testid="btn-send-invitations"
            >
              {sendInvitations.isPending ? t("adminPages.undersokelseBygger.sending") : t("adminPages.undersokelseBygger.createInvitations")}
            </button>
            {!survey.currentVersionId ? <div className="text-[11px] text-stone-500 mt-1">{t("adminPages.undersokelseBygger.publishFirst")}</div> : null}
            {sendInvitations.error ? <div className="text-[11px] text-red-700 mt-1">{describeError(sendInvitations.error)}</div> : null}
          </div>
        </div>
      </div>
    </NerveShell>
  );
}

function NodeInspector({ node, onChange, onDelete }: { node: RFNode; onChange: (patch: Partial<SurveyNodeData>) => void; onDelete: () => void }): JSX.Element {
  const d = node.data as SurveyNodeData;
  return (
    <div className="space-y-2 text-[12px]">
      <div className="flex items-center justify-between">
        <div className="font-medium uppercase text-[10px] text-stone-500 tracking-wide">{d.kind}</div>
        <button type="button" onClick={onDelete} className="text-[11px] text-red-700 hover:underline" data-testid="btn-delete-node">{t("undersokelseBygger:slett")}<//button>
      </div>
      <label className="block">
        <div className="text-stone-600 mb-1">Etikett</div>
        <input value={d.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} className="w-full border border-stone-300 px-2 py-1" data-testid="input-node-label" />
      </label>
      {d.kind === "trigger" ? (
        <label className="block">
          <div className="text-stone-600 mb-1">Trigger-type</div>
          <select value={d.triggerKind ?? "post_purchase"} onChange={(e) => onChange({ triggerKind: e.target.value as TriggerKind })} className="w-full border border-stone-300 px-2 py-1">
            <option value="post_purchase">{t("undersokelseBygger:etterKjoep")}</option>
            <option value="subscription_renewal">Etter abo-fornyelse</option>
            <option value="manual_segment">Manuelt segment</option>
          </select>
        </label>
      ) : null}
      {d.kind === "filter" ? (
        <>
          <label className="block">
            <div className="text-stone-600 mb-1">{t("undersokelseBygger:filterNoekkel")}</div>
            <input value={d.filterKey ?? ""} onChange={(e) => onChange({ filterKey: e.target.value })} className="w-full border border-stone-300 px-2 py-1" />
          </label>
          <label className="block">
            <div className="text-stone-600 mb-1">Verdi</div>
            <input value={d.filterValue ?? ""} onChange={(e) => onChange({ filterValue: e.target.value })} className="w-full border border-stone-300 px-2 py-1" />
          </label>
        </>
      ) : null}
      {d.kind === "question" ? (
        <>
          <label className="block">
            <div className="text-stone-600 mb-1">{t("undersokelseBygger:spoersmaalType")}</div>
            <select value={d.questionType ?? "star"} onChange={(e) => onChange({ questionType: e.target.value as QuestionType })} className="w-full border border-stone-300 px-2 py-1">
              <option value="star">Stjerne 1–5</option>
              <option value="single_choice">Enkeltvalg</option>
              <option value="multi_choice">Flere valg</option>
              <option value="free_text">Fritekst</option>
            </select>
          </label>
          <label className="block">
            <div className="text-stone-600 mb-1">Tekst</div>
            <textarea value={d.questionText ?? ""} onChange={(e) => onChange({ questionText: e.target.value })} className="w-full border border-stone-300 px-2 py-1 h-16" data-testid="input-question-text" />
          </label>
          {(d.questionType === "single_choice" || d.questionType === "multi_choice") ? (
            <label className="block">
              <div className="text-stone-600 mb-1">Alternativer (én per linje)</div>
              <textarea
                value={(d.questionOptions ?? []).join("\n")}
                onChange={(e) => onChange({ questionOptions: e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) })}
                className="w-full border border-stone-300 px-2 py-1 h-20"
              />
            </label>
          ) : null}
        </>
      ) : null}
      {d.kind === "logic" ? (
        <>
          <label className="block">
            <div className="text-stone-600 mb-1">{t("undersokelseBygger:spoersmaalId")}</div>
            <input value={d.logicQuestionId ?? ""} onChange={(e) => onChange({ logicQuestionId: e.target.value })} className="w-full border border-stone-300 px-2 py-1" />
          </label>
          <label className="block">
            <div className="text-stone-600 mb-1">Operator</div>
            <select value={d.logicOperator ?? "eq"} onChange={(e) => onChange({ logicOperator: e.target.value as SurveyNodeData["logicOperator"] })} className="w-full border border-stone-300 px-2 py-1">
              {["eq","neq","lt","lte","gt","gte","contains"].map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
          <label className="block">
            <div className="text-stone-600 mb-1">Verdi</div>
            <input value={d.logicValue ?? ""} onChange={(e) => onChange({ logicValue: e.target.value })} className="w-full border border-stone-300 px-2 py-1" />
          </label>
          <div className="text-[11px] text-stone-500">Bruk handles "true"/"false" i sourceHandle for forgreningen.</div>
        </>
      ) : null}
      {d.kind === "action" ? (
        <label className="block">
          <div className="text-stone-600 mb-1">Handlings-type</div>
          <select value={d.actionKind ?? "thank_you"} onChange={(e) => onChange({ actionKind: e.target.value as ActionKind })} className="w-full border border-stone-300 px-2 py-1">
            <option value="thank_you">Takk-side</option>
            <option value="discount_code">Rabattkode</option>
            <option value="redirect">Redirect</option>
          </select>
        </label>
      ) : null}
    </div>
  );
}

// ---- Outer wrapper --------------------------------------------------------

function UndersokelseByggerInner(): JSX.Element {
  const [location] = useLocation();
  const id = useMemo(() => {
    const sp = new URLSearchParams(location.split("?")[1] ?? "");
    return sp.get("id");
  }, [location]);
  if (!id) return <SurveysList />;
  return <EditorInner surveyId={id} />;
}

export default function UndersokelseBygger(): JSX.Element {
  const { t } = useTranslation();
  return (
    <ReactFlowProvider>
      <UndersokelseByggerInner />
    </ReactFlowProvider>
  );
}

// ===== Task #843 — AI-modaler ============================================
// Tre lette modaler som kaller /api/admin/surveys/ai/* og lar admin
// akseptere/forkaste forslagene. Holder UI inline her for å ikke spre
// builder-spesifikk komponent-tre over flere filer.

interface AiSuggestedQuestion {
  text: string;
  type: QuestionType;
  reason: string;
  options?: string[];
}

function AiSuggestQuestionsModal({
  onClose,
  onAccept,
}: {
  onClose: () => void;
  onAccept: (picked: AiSuggestedQuestion[]) => void;
}): JSX.Element {
  const [productCategory, setProductCategory] = useState("");
  const [extraPrompt, setExtraPrompt] = useState("");
  const [picks, setPicks] = useState<Record<number, boolean>>({});
  const [results, setResults] = useState<AiSuggestedQuestion[] | null>(null);

  const run = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", "/api/admin/surveys/ai/suggest-questions", {
        productCategory: productCategory.trim(),
        extraPrompt: extraPrompt.trim() || null,
      });
      return r.json() as Promise<{ questions: AiSuggestedQuestion[] }>;
    },
    onSuccess: (data) => {
      setResults(data.questions);
      const init: Record<number, boolean> = {};
      data.questions.forEach((_, i) => { init[i] = true; });
      setPicks(init);
    },
  });

  return (
    <ModalShell onClose={onClose} title={t("undersokelseBygger:aIForeslaaSpoersmaal")} testId="modal-ai-suggest-questions">
      {!results ? (
        <div className="space-y-3">
          <label className="block text-[12px]">
            Produkt-kategori
            <input
              value={productCategory}
              onChange={(e) => setProductCategory(e.target.value)}
              placeholder="f.eks. Royal Tan – selvbruning"
              className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px]"
              data-testid="input-ai-product-category"
            />
          </label>
          <label className="block text-[12px]">
            Ekstra kontekst (valgfritt)
            <textarea
              value={extraPrompt}
              onChange={(e) => setExtraPrompt(e.target.value)}
              className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px] h-20"
              placeholder={t("undersokelseBygger:hvaVilDuForstaaBedre")}
              data-testid="input-ai-extra-prompt"
            />
          </label>
          {run.error ? <div className="text-[12px] text-red-700" data-testid="text-ai-error">{describeError(run.error)}</div> : null}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="text-[12px] border border-stone-300 px-3 py-1.5">{t("undersokelseBygger:avbryt")}<//button>
            <button
              type="button"
              onClick={() => run.mutate()}
              disabled={!productCategory.trim() || run.isPending}
              className="text-[12px] bg-violet-700 text-white px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-ai-run-suggest-questions"
            >
              {run.isPending ? t("undersokelseBygger:kjoerer") : t("undersokelseBygger:foreslaa")}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-[12px] text-stone-600">{t("undersokelseBygger:velgSpoersmaalDuVilLegge")}</div>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {results.length === 0 ? (
              <div className="text-[12px] italic text-stone-500" data-testid="text-ai-empty">{t("undersokelseBygger:aIReturnerteIngenSpoersmaal")}</div>
            ) : results.map((q, i) => (
              <label key={i} className="flex items-start gap-2 border border-stone-200 p-2" data-testid={`row-ai-question-${i}`}>
                <input
                  type="checkbox"
                  checked={!!picks[i]}
                  onChange={(e) => setPicks((p) => ({ ...p, [i]: e.target.checked }))}
                  className="mt-1"
                  data-testid={`check-ai-question-${i}`}
                />
                <div className="flex-1">
                  <div className="text-[12px] font-medium" data-testid={`text-ai-question-${i}`}>{q.text}</div>
                  <div className="text-[11px] text-stone-500">{q.type}{q.options ? ` · ${q.options.join(", ")}` : ""}</div>
                  {q.reason ? <div className="text-[11px] text-stone-500 italic mt-0.5">{q.reason}</div> : null}
                </div>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="text-[12px] border border-stone-300 px-3 py-1.5">Lukk</button>
            <button
              type="button"
              onClick={() => onAccept(results.filter((_, i) => picks[i]))}
              disabled={results.every((_, i) => !picks[i])}
              className="text-[12px] bg-violet-700 text-white px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-ai-add-selected"
            >
              Legg til valgte
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}

interface AiSuggestedFlow {
  graph: {
    nodes: Array<{ id: string; kind: NodeKind; position: { x: number; y: number }; [k: string]: unknown }>;
    edges: Array<{ id: string; source: string; target: string; sourceHandle: string | null }>;
  };
  rationale: string;
}

function AiSuggestFlowModal({
  frontName,
  onClose,
  onApply,
}: {
  frontName: string;
  onClose: () => void;
  onApply: (graph: AiSuggestedFlow["graph"], mode: "replace" | "merge") => void;
}): JSX.Element {
  const [goal, setGoal] = useState("");
  const [result, setResult] = useState<AiSuggestedFlow | null>(null);

  const run = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", "/api/admin/surveys/ai/suggest-flow", {
        goalDescription: goal.trim(),
        frontName,
      });
      return r.json() as Promise<AiSuggestedFlow>;
    },
    onSuccess: (data) => setResult(data),
  });

  return (
    <ModalShell onClose={onClose} title={t("undersokelseBygger:aIForeslaaHelFlyt")} testId="modal-ai-suggest-flow">
      {!result ? (
        <div className="space-y-3">
          <label className="block text-[12px]">
            {t("undersokelseBygger:maalForUndersoekelsen")}
            <textarea
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={t("undersokelseBygger:fEksForstaaHvorforFolk")}
              className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px] h-24"
              data-testid="input-ai-goal"
            />
          </label>
          {run.error ? <div className="text-[12px] text-red-700">{describeError(run.error)}</div> : null}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="text-[12px] border border-stone-300 px-3 py-1.5">{t("undersokelseBygger:avbryt")}<//button>
            <button
              type="button"
              onClick={() => run.mutate()}
              disabled={goal.trim().length < 4 || run.isPending}
              className="text-[12px] bg-violet-700 text-white px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-ai-run-suggest-flow"
            >
              {run.isPending ? "Genererer…" : t("undersokelseBygger:foreslaaFlyt")}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {result.rationale ? (
            <div className="text-[12px] bg-stone-50 border border-stone-200 p-2" data-testid="text-ai-rationale">{result.rationale}</div>
          ) : null}
          <div className="text-[12px]">
            <div className="font-medium mb-1">{t("undersokelseBygger:forhaandsvisning", { nodes: result.graph.nodes.length, edges: result.graph.edges.length })}</div>
            <ul className="list-disc pl-5 space-y-0.5 max-h-56 overflow-y-auto">
              {result.graph.nodes.map((n, i) => (
                <li key={i} className="text-[11px]" data-testid={`text-ai-flow-node-${i}`}>
                  <span className="uppercase text-stone-500 mr-1">{n.kind}</span>
                  {(n.label as string) ?? (n.questionText as string) ?? n.id}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="text-[12px] border border-stone-300 px-3 py-1.5">{t("undersokelseBygger:avbryt")}<//button>
            <button
              type="button"
              onClick={() => onApply(result.graph, "merge")}
              className="text-[12px] border border-violet-400 text-violet-700 px-3 py-1.5"
              data-testid="btn-ai-merge-flow"
            >
              {t("undersokelseBygger:slaaSammenMedEksisterende")}
            </button>
            <button
              type="button"
              onClick={() => onApply(result.graph, "replace")}
              className="text-[12px] bg-violet-700 text-white px-3 py-1.5"
              data-testid="btn-ai-replace-flow"
            >
              Erstatt eksisterende
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}

interface AiImprovement {
  feedback: string;
  suggestions: Array<{ title: string; description: string; severity: "info" | "warn" | "important" }>;
}

function AiImproveFlowModal({
  graph,
  onClose,
}: {
  graph: { nodes: unknown[]; edges: unknown[] };
  onClose: () => void;
}): JSX.Element {
  const [focusArea, setFocusArea] = useState("");
  const [result, setResult] = useState<AiImprovement | null>(null);

  const run = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", "/api/admin/surveys/ai/improve-flow", {
        graph,
        focusArea: focusArea.trim() || null,
      });
      return r.json() as Promise<AiImprovement>;
    },
    onSuccess: (data) => setResult(data),
  });

  return (
    <ModalShell onClose={onClose} title="AI: Forbedre eksisterende flyt" testId="modal-ai-improve-flow">
      {!result ? (
        <div className="space-y-3">
          <label className="block text-[12px]">
            {t("undersokelseBygger:fokusOmraadeValgfritt")}
            <input
              value={focusArea}
              onChange={(e) => setFocusArea(e.target.value)}
              placeholder={t("undersokelseBygger:fEksSpoersmaalRekkefoelgeTakk")}
              className="mt-1 w-full border border-stone-300 px-2 py-1 text-[12px]"
              data-testid="input-ai-focus-area"
            />
          </label>
          {run.error ? <div className="text-[12px] text-red-700">{describeError(run.error)}</div> : null}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="text-[12px] border border-stone-300 px-3 py-1.5">{t("undersokelseBygger:avbryt")}<//button>
            <button
              type="button"
              onClick={() => run.mutate()}
              disabled={run.isPending}
              className="text-[12px] bg-violet-700 text-white px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-ai-run-improve-flow"
            >
              {run.isPending ? "Analyserer…" : "Analyser"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {result.feedback ? (
            <div className="text-[12px] bg-stone-50 border border-stone-200 p-2" data-testid="text-ai-feedback">{result.feedback}</div>
          ) : null}
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {result.suggestions.length === 0 ? (
              <div className="text-[12px] italic text-stone-500">Ingen konkrete forslag returnert.</div>
            ) : result.suggestions.map((s, i) => {
              const sevColor = s.severity === "important" ? "border-red-400 bg-red-50"
                : s.severity === "warn" ? "border-amber-400 bg-amber-50"
                : "border-stone-300 bg-white";
              return (
                <div key={i} className={`border ${sevColor} p-2`} data-testid={`row-ai-suggestion-${i}`}>
                  <div className="text-[12px] font-medium">{s.title}</div>
                  <div className="text-[11px] text-stone-700 mt-0.5">{s.description}</div>
                  <div className="text-[10px] text-stone-500 uppercase mt-0.5">{s.severity}</div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="text-[12px] bg-stone-900 text-white px-3 py-1.5" data-testid="btn-ai-close-improve">Lukk</button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}

function ModalShell({
  title,
  testId,
  onClose,
  children,
}: {
  title: string;
  testId: string;
  onClose: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-start justify-center pt-16" data-testid={testId}>
      <div className="bg-white border border-stone-300 w-full max-w-xl shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2">
          <div className="text-[13px] font-medium">{title}</div>
          <button type="button" onClick={onClose} className="text-[12px] text-stone-500 hover:text-stone-900" data-testid="btn-modal-close">×</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
