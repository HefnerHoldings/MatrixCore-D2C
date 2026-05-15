// Task #2305 / #2326 — CDP V2: Prediksjoner.
//
// Admin-UI for å se modell-helse (siste runs, scoring-volum, drift)
// og kjøre manuell scoring (alle modeller eller én av gangen). Viser
// også modell-type (ML-trent vs. statistisk fallback) pr. kort.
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
  notes?: string | null;
}

interface ArtifactSummary {
  model: Model;
  tenantId: string | null;
  version: string;
  algorithm: string;
  trainedOn: number;
  metricBp: number | null;
  trainedAt: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json() as Promise<T>;
}

function metricLabel(model: Model, metricBp: number | null): string {
  if (metricBp == null) return "—";
  const v = metricBp / 100;
  if (model === "churn" || model === "next_purchase") return `Brier ${v.toFixed(2)}%`;
  if (model === "clv") return `MAPE ${v.toFixed(1)}%`;
  if (model === "best_channel" || model === "best_send_time") return `Treff ${v.toFixed(1)}%`;
  return `${v.toFixed(2)}%`;
}

export default function CdpPrediksjoner() {
  const qc = useQueryClient();
  const [selectedModel, setSelectedModel] = useState<Model | "">("");
  const runs = useQuery({
    queryKey: ["cdp-model-runs", selectedModel],
    queryFn: () => fetchJson<{ runs: ModelRun[] }>(`/api/admin/cdp/predictions/runs${selectedModel ? `?model=${selectedModel}` : ""}`),
  });
  const artifacts = useQuery({
    queryKey: ["cdp-model-artifacts"],
    queryFn: () => fetchJson<{ artifacts: ArtifactSummary[] }>("/api/admin/cdp/predictions/artifacts"),
  });

  const score = useMutation({
    mutationFn: async (model: Model | null) => {
      const res = await apiRequest("POST", "/api/admin/cdp/predictions/score", model ? { model } : {});
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cdp-model-runs"] }),
  });

  const train = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/cdp/predictions/train", {});
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cdp-model-artifacts"] });
      qc.invalidateQueries({ queryKey: ["cdp-model-runs"] });
    },
  });

  const artifactByModel = new Map<Model, ArtifactSummary>();
  for (const a of artifacts.data?.artifacts ?? []) {
    if (!artifactByModel.has(a.model)) artifactByModel.set(a.model, a);
  }

  const latestPerModel = new Map<Model, ModelRun>();
  for (const r of runs.data?.runs ?? []) {
    if (!latestPerModel.has(r.model)) latestPerModel.set(r.model, r);
  }

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 16, gap: 12 }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>CDP — Prediksjoner</h1>
        <button
          data-testid="button-train-models"
          onClick={() => train.mutate()}
          disabled={train.isPending}
          style={{ padding: "6px 12px", background: "#1a1a1a", color: "#d4af37", border: "1px solid #d4af37", borderRadius: 4, cursor: "pointer" }}
        >
          {train.isPending ? "Trener…" : "Tren ML-modeller nå"}
        </button>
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
        Daglig batch-scoring kjører automatisk i schedulerens daglige vindu. ML-modeller (logreg, linreg,
        softmax, k-means) trenes nattlig på siste 90 d historikk; modeller uten artefakt faller tilbake på
        statistisk heuristikk. Drift overvåkes per modell-versjon (PSI mot forrige run — verdier over 0,25
        = 2500 bp regnes som drift). Treffsikkerhet sammenlignes mot faktiske utfall ≥30 d etter scoring.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12, marginBottom: 24 }}>
        {MODELS.map((m) => {
          const last = latestPerModel.get(m);
          const artifact = artifactByModel.get(m);
          const isMl = !!artifact;
          const driftPct = last?.driftBp != null ? (last.driftBp / 100).toFixed(2) : null;
          const isDrifting = last?.driftBp != null && Math.abs(last.driftBp) > 2500;
          return (
            <div key={m} data-testid={`card-model-${m}`}
              style={{ padding: 14, background: "#0e0e0e", border: "1px solid #2a2a2a", borderRadius: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                <div style={{ fontSize: 12, color: "#888", flex: 1 }}>{MODEL_LABEL[m]}</div>
                <span
                  data-testid={`badge-model-type-${m}`}
                  title={isMl ? `${artifact!.algorithm}, trent ${new Date(artifact!.trainedAt).toLocaleDateString("nb-NO")} på ${artifact!.trainedOn} rader` : "Ingen ML-artefakt — bruker statistisk fallback"}
                  style={{
                    fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 3,
                    background: isMl ? "#1f3b1f" : "#3a2a1a",
                    color: isMl ? "#7fdc7f" : "#d4af37",
                    border: `1px solid ${isMl ? "#2f5a2f" : "#6a4a2a"}`,
                  }}
                >
                  {isMl ? `ML ${artifact!.version}` : "Statistisk"}
                </span>
              </div>
              <div style={{ fontSize: 18, fontWeight: 600 }}>{last?.scoredCount?.toLocaleString("nb-NO") ?? "—"}</div>
              <div style={{ fontSize: 11, color: "#666", marginTop: 4 }}>
                Sist skåret: {last?.startedAt ? new Date(last.startedAt).toLocaleString("nb-NO") : "aldri"}
              </div>
              {isMl && (
                <div data-testid={`text-model-metric-${m}`} style={{ fontSize: 11, color: "#999", marginTop: 2 }}>
                  Treff: {metricLabel(m, artifact!.metricBp)} · {artifact!.algorithm}
                </div>
              )}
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
