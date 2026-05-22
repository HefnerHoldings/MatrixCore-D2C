// Task #3016 — HITL-kø: destruktive AI-handlinger som venter på godkjenning.
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;

interface HitlItem {
  id: string;
  ticketId: string;
  tool: string;
  reason: string | null;
  preview: string | null;
  input: Record<string, unknown>;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export default function HelpdeskAgentHitl() {
  const qc = useQueryClient();
  const [comments, setComments] = useState<Record<string, string>>({});
  const { data } = useQuery<{ items: HitlItem[] }>({
    queryKey: ["/api/admin/helpdesk-agent/hitl"],
    queryFn: () => fetchJson<{ items: HitlItem[] }>("/api/admin/helpdesk-agent/hitl?status=pending"),
    refetchInterval: 15_000,
  });

  const review = useMutation({
    mutationFn: async (args: { id: string; decision: "approve" | "reject" }) => {
      const res = await apiRequest("POST", `/api/admin/helpdesk-agent/hitl/${args.id}/${args.decision}`, {
        comment: comments[args.id] ?? "",
      });
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk-agent/hitl"] }),
  });

  const items = data?.items ?? [];

  return (
    <NerveShell accent={accent} nav={nettbutikkNav} title="HITL-kø" subtitle="AI-forslag som venter på godkjenning">
      <div className="space-y-3">
        {items.length === 0 && (
          <Card><div className="p-4 text-sm text-zinc-400" data-testid="text-empty">Ingen forslag venter.</div></Card>
        )}
        {items.map((it) => (
          <Card key={it.id}>
            <div className="p-4 space-y-2" data-testid={`row-hitl-${it.id}`}>
              <div className="flex justify-between text-xs text-zinc-400">
                <span>Verktøy: <strong className="text-zinc-200">{it.tool}</strong></span>
                <span>Utløper: {new Date(it.expiresAt).toLocaleString("nb-NO")}</span>
              </div>
              <div className="text-sm text-zinc-100">{it.preview ?? "(ingen preview)"}</div>
              {it.reason && <div className="text-xs text-zinc-400">Begrunnelse: {it.reason}</div>}
              <details className="text-xs text-zinc-500">
                <summary className="cursor-pointer">Input</summary>
                <pre className="mt-1 bg-zinc-900 p-2 rounded overflow-x-auto">{JSON.stringify(it.input, null, 2)}</pre>
              </details>
              <textarea
                value={comments[it.id] ?? ""}
                onChange={(e) => setComments((c) => ({ ...c, [it.id]: e.target.value }))}
                placeholder="Kommentar (valgfri)"
                className="w-full text-sm bg-zinc-900 border border-zinc-700 rounded p-2"
                data-testid={`input-comment-${it.id}`}
              />
              <div className="flex gap-2">
                <button
                  className="px-3 py-1 text-sm bg-emerald-600 hover:bg-emerald-500 text-white rounded"
                  onClick={() => review.mutate({ id: it.id, decision: "approve" })}
                  disabled={review.isPending}
                  data-testid={`button-approve-${it.id}`}
                >Godkjenn</button>
                <button
                  className="px-3 py-1 text-sm bg-zinc-700 hover:bg-zinc-600 text-white rounded"
                  onClick={() => review.mutate({ id: it.id, decision: "reject" })}
                  disabled={review.isPending}
                  data-testid={`button-reject-${it.id}`}
                >Avvis</button>
                <a href={`/admin/nettbutikk/helpdesk-innboks?ticket=${it.ticketId}`}
                   className="ml-auto text-xs text-zinc-400 hover:text-zinc-200 underline"
                   data-testid={`link-ticket-${it.id}`}>Åpne sak</a>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </NerveShell>
  );
}
