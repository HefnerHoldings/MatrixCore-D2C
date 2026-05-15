// Task #2305 — CDP V2: Prediksjoner.
//
// Admin-UI for å se modell-helse (siste runs, scoring-volum, drift)
// og kjøre manuell scoring (alle modeller eller én av gangen).
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

const MODELS = ["churn", "clv", "next_purchase", "best_channel", "best_send_time"] as const;
type Model = typeof MODELS[number];

const MODEL_LABEL: Record<Model, string> = {
  churn: "Churn (sannsynlighet for tap)",
  clv: "CLV (forventet 12m-verdi)",
  next_purchase: "Neste kjøp (30d)",
  best_channel: "Beste kanal",
  best_send_time: "Beste sende-tid",
};

interface ModelRun {
  id: string;
  model: Model;
  modelVersion: string;
  scoredCount: number;
  accuracyBp: number | null;
  driftBp: number | null;
  durationMs: number;
  startedAt: string;
  finishedAt: string | null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json() as Promise<T>;
}

export default function CdpPrediksjoner() {
  const qc = useQueryClient();
  const [selectedModel, setSelectedModel] = useState<Model | "">("");
  const runs = useQuery({
    queryKey: ["cdp-model-runs", selectedModel],
    queryFn: () => fetchJson<{ runs: ModelRun[] }>(`/api/admin/cdp/predictions/runs${selectedModel ? `?model=${selectedModel}` : ""}`),
  });

  const score = useMutation({
    mutationFn: async (model: Model | null) => {
      const res = await apiRequest("POST", "/api/admin/cdp/predictions/score", model ? { model } : {});
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cdp-model-runs"] }),
  });

  const latestPerModel = new Map<Model, ModelRun>();
  for (const r of runs.data?.runs ?? []) {
    if (!latestPerModel.has(r.model)) latestPerModel.set(r.model, r);
  }

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 16, gap: 12 }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>CDP — Prediksjoner</h1>
        <button
          data-testid="button-score-all"
          onClick={() => score.mutate(null)}
          disabled={score.isPending}
          style={{ padding: "6px 12px", background: "#d4af37", color: "#111", border: "none", borderRadius: 4, cursor: "pointer" }}
        >
          {score.isPending ? "Skårer…" : "Skår alle modeller nå"}
        </button>
      </div>

      <p style={{ color: "#888", fontSize: 13, marginBottom: 16 }}>
        Daglig batch-scoring kjører automatisk i schedulerens daglige vindu. Drift overvåkes per modell-versjon
        (PSI mot forrige run — verdier over 0,25 = 2500 bp regnes som drift). Cache-treff hentes direkte fra
        <code style={{ color: "#d4af37" }}> /api/v1/customers/:id/predict</code>.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12, marginBottom: 24 }}>
        {MODELS.map((m) => {
          const last = latestPerModel.get(m);
          const driftPct = last?.driftBp != null ? (last.driftBp / 100).toFixed(2) : null;
          const isDrifting = last?.driftBp != null && Math.abs(last.driftBp) > 2500;
          return (
            <div key={m} data-testid={`card-model-${m}`}
              style={{ padding: 14, background: "#0e0e0e", border: "1px solid #2a2a2a", borderRadius: 6 }}>
              <div style={{ fontSize: 12, color: "#888", marginBottom: 4 }}>{MODEL_LABEL[m]}</div>
              <div style={{ fontSize: 18, fontWeight: 600 }}>{last?.scoredCount?.toLocaleString("nb-NO") ?? "—"}</div>
              <div style={{ fontSize: 11, color: "#666", marginTop: 4 }}>
                Sist: {last?.startedAt ? new Date(last.startedAt).toLocaleString("nb-NO") : "aldri"}
              </div>
              {driftPct && (
                <div style={{ fontSize: 11, color: isDrifting ? "#a01a3a" : "#3fb05a", marginTop: 2 }}>
                  Drift: {driftPct}%{isDrifting ? " (høy)" : ""}
                </div>
              )}
              <button
                data-testid={`button-score-${m}`}
                onClick={() => score.mutate(m)}
                disabled={score.isPending}
                style={{ marginTop: 8, padding: "4px 8px", background: "#222", color: "#eee", border: "1px solid #444", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
              >
                Skår nå
              </button>
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", marginBottom: 12, gap: 8 }}>
        <h2 style={{ fontSize: 16, flex: 1 }}>Modell-runs</h2>
        <select
          data-testid="select-model-filter"
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value as Model | "")}
          style={{ padding: 6, background: "#1a1a1a", border: "1px solid #333", color: "#eee" }}
        >
          <option value="">Alle modeller</option>
          {MODELS.map((m) => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}
        </select>
      </div>

      {runs.isLoading && <div>Laster…</div>}
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ borderBottom: "1px solid #333", textAlign: "left" }}>
            <th style={{ padding: 8 }}>Tidspunkt</th>
            <th style={{ padding: 8 }}>Modell</th>
            <th style={{ padding: 8 }}>Versjon</th>
            <th style={{ padding: 8 }}>Skåret</th>
            <th style={{ padding: 8 }}>Drift (PSI)</th>
            <th style={{ padding: 8 }}>Varighet</th>
          </tr>
        </thead>
        <tbody>
          {runs.data?.runs.map((r) => {
            const driftPct = r.driftBp != null ? (r.driftBp / 100).toFixed(2) : null;
            const isDrifting = r.driftBp != null && Math.abs(r.driftBp) > 2500;
            return (
              <tr key={r.id} data-testid={`row-run-${r.id}`} style={{ borderBottom: "1px solid #222" }}>
                <td style={{ padding: 8, fontSize: 12 }}>{new Date(r.startedAt).toLocaleString("nb-NO")}</td>
                <td style={{ padding: 8 }}>{MODEL_LABEL[r.model] ?? r.model}</td>
                <td style={{ padding: 8, color: "#888" }}>{r.modelVersion}</td>
                <td style={{ padding: 8 }}>{r.scoredCount.toLocaleString("nb-NO")}</td>
                <td style={{ padding: 8, color: isDrifting ? "#a01a3a" : "#888" }}>{driftPct ? `${driftPct}%` : "—"}</td>
                <td style={{ padding: 8, color: "#888" }}>{(r.durationMs / 1000).toFixed(1)} s</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
