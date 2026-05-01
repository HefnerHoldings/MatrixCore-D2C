// Task #485 — Action-katalog. Hver connector som vil eksponere actions
// til workflow-builder registrerer dem her. Workflow-builder leser
// katalogen via `listActions()` og viser dem som node-typer som kan
// dras inn på en workflow-canvas.
//
// Vi lager IKKE selve workflow-builder-en i denne tasken — den er en
// egen bolk. Men ved å etablere katalogen nå sikrer vi at alle
// connectors registrerer actions samme sted, slik at builder-en bare
// trenger å lese fra ett kontrakt-API når den lander.

import type { ConnectorContext, ConnectorKind } from "./base-connector";

export interface ActionInputField {
  key: string;
  label: string;
  type: "text" | "textarea" | "number" | "boolean" | "select" | "json" | "datetime";
  required: boolean;
  helpText?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
}

export interface ActionOutputField {
  key: string;
  type: "string" | "number" | "boolean" | "json";
  description: string;
}

export interface ConnectorAction {
  /** Stable id, prefiks med provider for unikhet, f.eks. 'shopify.update_order_status'. */
  id: string;
  connectorKind: ConnectorKind;
  connectorProvider: string;
  displayName: string;
  description: string;
  /** UI-grupperende kategori — typisk "Sync", "Send melding", "Opprett dokument". */
  category: string;
  inputs: ActionInputField[];
  outputs?: ActionOutputField[];
  /** Workflow-builder bruker dette til å gruppere "trigger" vs "step" vs
   *  "branch". Vi støtter bare "step" i denne bolken (synkron action med
   *  inputs → outputs). Triggers (webhook-events) håndteres via
   *  webhook_inbox-mapping. */
  kind: "step";
}

/** Resultat fra en handling. ok=false stopper en workflow-step-kjede. */
export interface ActionResult {
  ok: boolean;
  /** Output-felter (matcher action.outputs[].key). Tilgjengelig som
   *  variabler for senere step-er i workflow-byggeren. */
  output?: Record<string, unknown>;
  errorMessage?: string;
}

/** Runtime-handler — én per action.id. Kalles av executeAction (og av
 *  kommende workflow-runtime). Inputs valideres mot action.inputs av
 *  caller; handler-en kan stole på at required-felter finnes. */
export type ActionHandler = (
  ctx: ConnectorContext,
  inputs: Record<string, unknown>,
) => Promise<ActionResult>;

const REGISTRY = new Map<string, ConnectorAction>();
const HANDLERS = new Map<string, ActionHandler>();

export function registerAction(action: ConnectorAction, handler?: ActionHandler): void {
  REGISTRY.set(action.id, action);
  if (handler) HANDLERS.set(action.id, handler);
}

export function registerActions(actions: ConnectorAction[]): void {
  for (const action of actions) registerAction(action);
}

/** Registrer runtime-handler for en action.id. Brukes av providere for å
 *  binde sin sync-funksjon til action-metadata-en. Idempotent. */
export function registerActionHandler(actionId: string, handler: ActionHandler): void {
  HANDLERS.set(actionId, handler);
}

export function getAction(id: string): ConnectorAction | null {
  return REGISTRY.get(id) ?? null;
}

export function getActionHandler(id: string): ActionHandler | null {
  return HANDLERS.get(id) ?? null;
}

export function listActions(filter?: { kind?: ConnectorKind; provider?: string }): ConnectorAction[] {
  const all = Array.from(REGISTRY.values());
  return all.filter((a) => {
    if (filter?.kind && a.connectorKind !== filter.kind) return false;
    if (filter?.provider && a.connectorProvider !== filter.provider) return false;
    return true;
  });
}

/** Kjør en handling. Validerer at action og handler finnes, at alle
 *  required inputs er satt, og kaller handler-en. Returnerer ActionResult. */
export async function executeAction(
  actionId: string,
  ctx: ConnectorContext,
  inputs: Record<string, unknown>,
): Promise<ActionResult> {
  const action = REGISTRY.get(actionId);
  if (!action) return { ok: false, errorMessage: `Ukjent handling: ${actionId}` };
  const handler = HANDLERS.get(actionId);
  if (!handler) return { ok: false, errorMessage: `Handling mangler runtime-handler: ${actionId}` };
  const missing = action.inputs.filter((f) => f.required && (inputs[f.key] === undefined || inputs[f.key] === null || inputs[f.key] === ""));
  if (missing.length > 0) {
    return { ok: false, errorMessage: `Mangler påkrevde input-felt: ${missing.map((m) => m.key).join(", ")}` };
  }
  try {
    return await handler(ctx, inputs);
  } catch (err: unknown) {
    return { ok: false, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export function clearActionCatalogForTests(): void {
  REGISTRY.clear();
  HANDLERS.clear();
}
