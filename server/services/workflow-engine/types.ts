// Task #484 — Visuell workflow-builder. Type-definisjoner for graf,
// noder og kjøre-kontekst. Holdt frittstående så både engine, routes
// og evt. bridge fra trigger-events kan importere dem uten sirkulær
// avhengighet.

export type WorkflowNodeType =
  | "trigger"
  | "action"
  | "condition"
  | "split"
  | "filter"
  | "transform_map"
  | "transform_enrich"
  | "transform_aggregate";

export interface WorkflowGraphNode {
  id: string;
  type: WorkflowNodeType;
  position: { x: number; y: number };
  data: Record<string, unknown> & {
    label?: string;
  };
}

export interface WorkflowGraphEdge {
  id: string;
  source: string;
  target: string;
  /**
   * For condition-noder: 'true' / 'false'.
   * For split-noder: 'a' / 'b' (vektet etter percent-A i node-data).
   * For øvrige noder: udefinert (default-ut).
   */
  sourceHandle?: string | null;
  label?: string | null;
}

export interface WorkflowGraph {
  nodes: WorkflowGraphNode[];
  edges: WorkflowGraphEdge[];
}

export interface NodeRunRecord {
  nodeId: string;
  nodeType: WorkflowNodeType;
  nodeLabel: string | null;
  status: "succeeded" | "failed" | "skipped";
  input: unknown;
  output: unknown;
  durationMs: number;
  error: string | null;
  startedAt: Date;
}

export interface RunOutcome {
  status: "succeeded" | "failed";
  durationMs: number;
  errorMessage: string | null;
  nodeRuns: NodeRunRecord[];
}

export interface RunOptions {
  /** I dry-run kalles ikke action.run() — vi returnerer sampleOutput. */
  dryRun: boolean;
  /** Brukes som start-payload til trigger-noden. */
  triggerPayload: unknown;
  /** Frontend-kontekst for connector-actions. */
  frontId: string | null;
}
