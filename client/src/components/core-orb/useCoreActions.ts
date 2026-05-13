import { useCallback } from "react";
import { useLocation } from "wouter";

export interface CoreAction {
  action: string;
  path?: string;
  description?: string;
  severity?: string;
  state?: string;
  query?: string;
  target?: string;
  targets?: string[];
  skillType?: "document" | "email" | "task" | "content";
  title?: string;
  content?: string;
  docType?: string;
  summary?: string;
  to?: string;
  subject?: string;
  body?: string;
  taskDescription?: string;
  assignee?: string;
  dueDate?: string;
  priority?: string;
  contentType?: string;
  channel?: string;
  publishDate?: string;
  skillId?: string;
  params?: Record<string, unknown>;
}

export const SKILL_ACTIONS = ["create_document", "create_email_draft", "create_task", "create_content", "invoke_skill"];

export function isSkillAction(action: CoreAction): boolean {
  return SKILL_ACTIONS.includes(action.action);
}

export function getSkillLabel(action: CoreAction): string {
  switch (action.action) {
    case "create_document":
      return "Dokument";
    case "create_email_draft":
      return "E-postutkast";
    case "create_task":
      return "Oppgave";
    case "create_content":
      return "Innhold";
    case "invoke_skill":
      return action.skillId ? `Handling: ${action.skillId}` : "Handling";
    default:
      return "Handling";
  }
}

export function getSkillIcon(action: CoreAction): string {
  switch (action.action) {
    case "create_document":
      return "file-text";
    case "create_email_draft":
      return "mail";
    case "create_task":
      return "check-square";
    case "create_content":
      return "calendar";
    default:
      return "zap";
  }
}

interface UseCoreActionsReturn {
  executeAction: (action: CoreAction) => void;
}

export function useCoreActions(): UseCoreActionsReturn {
  const [, setLocation] = useLocation();

  const executeAction = useCallback(
    (action: CoreAction) => {
      switch (action.action) {
        case "navigate":
          if (action.path) {
            setLocation(action.path);
          }
          break;

        case "approve":
          break;

        case "create_document":
        case "create_email_draft":
        case "create_task":
        case "create_content":
          break;

        case "mood":
          break;

        case "search":
          if (action.query) {
            const searchEvent = new CustomEvent("matrixcore-global-search", {
              detail: { query: action.query },
            });
            window.dispatchEvent(searchEvent);
          }
          break;

        case "highlight":
          if (action.target || action.targets) {
            const highlightEvent = new CustomEvent("core-highlight", {
              detail: {
                targets: action.targets || (action.target ? [action.target] : []),
              },
            });
            window.dispatchEvent(highlightEvent);
          }
          break;

        case "flyTo":
          if (action.target) {
            const flyEvent = new CustomEvent("core-flyto", {
              detail: { target: action.target },
            });
            window.dispatchEvent(flyEvent);
          }
          break;

        default:
          break;
      }
    },
    [setLocation]
  );

  return { executeAction };
}
