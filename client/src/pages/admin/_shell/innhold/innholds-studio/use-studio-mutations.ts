import { useEffect, useState } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import type { AiActivityItem, ContentUpcomingResponse } from "@/hooks/useAdminApi";

export type RescheduleTarget =
  | { kind: "article"; articleId: string }
  | { kind: "plan-item"; planItemId: string };

export function useStudioMutations() {
  const queryClient = useQueryClient();

  const [pendingRevertId, setPendingRevertId] = useState<string | null>(null);
  const [revertError, setRevertError] = useState<string | null>(null);
  const [pendingUpcomingAction, setPendingUpcomingAction] = useState<string | null>(null);
  const [upcomingError, setUpcomingError] = useState<string | null>(null);
  const [upcomingAutoFillPending, setUpcomingAutoFillPending] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<
    | { articleId: string; previousScheduledAt: string; newScheduledAt: string }
    | null
  >(null);

  const upcomingRescheduleMut = useMutation({
    mutationFn: async ({
      target,
      scheduledAt,
    }: {
      target: RescheduleTarget;
      scheduledAt: string;
      isUndo?: boolean;
    }) => {
      const url =
        target.kind === "article"
          ? `/api/admin/content/upcoming/${target.articleId}/reschedule`
          : `/api/admin/content/upcoming/plan-item/${target.planItemId}/reschedule`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ scheduledAt }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json() as Promise<{ success: true; scheduledAt: string }>;
    },
    onMutate: async ({ target, scheduledAt }) => {
      setRescheduleError(null);
      const queryKey = ["/api/admin/content/upcoming?hours=24"];
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ContentUpcomingResponse>(queryKey);
      const previousScheduledItem =
        target.kind === "article"
          ? previous?.items.find(
              (it) => it.articleId === target.articleId && it.type === "scheduled",
            )
          : undefined;
      const previousScheduledAt = previousScheduledItem?.eta ?? null;
      if (previous) {
        const next: ContentUpcomingResponse = {
          ...previous,
          items: previous.items
            .map((it) => {
              if (target.kind === "article" && it.articleId === target.articleId) {
                return { ...it, eta: scheduledAt };
              }
              if (target.kind === "plan-item" && it.planItemId === target.planItemId) {
                return { ...it, eta: scheduledAt };
              }
              return it;
            })
            .sort((a, b) => new Date(a.eta).getTime() - new Date(b.eta).getTime()),
        };
        queryClient.setQueryData(queryKey, next);
      }
      return { previous, previousScheduledAt };
    },
    onSuccess: (_data, vars, ctx) => {
      if (vars.isUndo) {
        setUndoToast(null);
        return;
      }
      if (
        vars.target.kind === "article" &&
        ctx?.previousScheduledAt &&
        ctx.previousScheduledAt !== vars.scheduledAt
      ) {
        setUndoToast({
          articleId: vars.target.articleId,
          previousScheduledAt: ctx.previousScheduledAt,
          newScheduledAt: vars.scheduledAt,
        });
      }
    },
    onError: (e, _vars, ctx) => {
      const queryKey = ["/api/admin/content/upcoming?hours=24"];
      if (ctx?.previous) queryClient.setQueryData(queryKey, ctx.previous);
      setRescheduleError(e instanceof Error ? e.message : String(e));
      setUndoToast(null);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
    },
  });

  useEffect(() => {
    if (!undoToast) return;
    const t = window.setTimeout(() => setUndoToast(null), 8000);
    return () => window.clearTimeout(t);
  }, [undoToast]);

  const upcomingActionMut = useMutation({
    mutationFn: async ({ articleId, action }: { articleId: string; action: "image" | "source" | "postpone" }) => {
      const url =
        action === "image"
          ? `/api/articles/${articleId}/generate-images?force=true`
          : action === "source"
            ? `/api/admin/content/upcoming/${articleId}/assign-source-research`
            : `/api/admin/content/upcoming/${articleId}/postpone`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: action === "postpone" ? JSON.stringify({ hours: 2 }) : undefined,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onMutate: ({ articleId, action }) => {
      setPendingUpcomingAction(`${articleId}:${action}`);
      setUpcomingError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
    },
    onError: (e) => {
      setUpcomingError(e instanceof Error ? e.message : String(e));
    },
    onSettled: () => {
      setPendingUpcomingAction(null);
    },
  });

  const upcomingAutoFillMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/content/autofill/run-now", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onMutate: () => {
      setUpcomingAutoFillPending(true);
      setUpcomingError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/autofill/today"] });
    },
    onError: (e) => {
      setUpcomingError(e instanceof Error ? e.message : String(e));
    },
    onSettled: () => {
      setUpcomingAutoFillPending(false);
    },
  });

  const revertMut = useMutation({
    mutationFn: async (item: AiActivityItem) => {
      if (!item.reversalToken) {
        throw new Error("Mangler reverseringstoken — kan ikke rulle tilbake.");
      }
      const res = await fetch(`/api/admin/ai-copilot/${item.id}/revert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reversalToken: item.reversalToken }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onMutate: (item) => {
      setPendingRevertId(item.id);
      setRevertError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/ai-activity"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/stats"] });
    },
    onError: (e) => {
      setRevertError(e instanceof Error ? e.message : String(e));
    },
    onSettled: () => {
      setPendingRevertId(null);
    },
  });

  return {
    upcomingRescheduleMut,
    upcomingActionMut,
    upcomingAutoFillMut,
    revertMut,
    pendingRevertId,
    revertError,
    pendingUpcomingAction,
    upcomingError,
    upcomingAutoFillPending,
    rescheduleError,
    undoToast,
    setUndoToast,
  };
}
