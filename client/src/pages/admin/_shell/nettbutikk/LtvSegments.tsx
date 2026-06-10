// Task #2374 — LTV-segmenter (Lønnsomhetsmotor Fase 3).
//
// Viser observerte LTV-segmenter pr. tenant, lar admin trigge nattlig
// recompute manuelt, og gir en enkel oversikt over kohort-størrelse +
// konfidens. Brukes som referanse for kampanje-CAC-tak og abo-pris-
// validering.
import { useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatOreAsKr } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;

interface LtvSegment {
  id: string;
  segmentKey: string;
  cohortSize: number;
  avgOrdersPerLifetime: string | number;
  avgOrderValueOre: number;
  observedRetentionMonths: string | number;
  churnRate: string | number;
  confidence: string | number;
  computedAt: string;
}

interface SegmentsResponse {
  segments: LtvSegment[];
  defaults: string[];
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return (await res.json()) as T;
}

async function postJSON<T>(url: string, body?: unknown): Promise<T> {
  const res = await apiRequest("POST", url, body);
  return (await res.json()) as T;
}

export default function LtvSegments() {
  const { toast } = useToast();
  const nav = useMemo(() => nettbutikkNav("ltv-segmenter"), []);

  const segmentsQ = useQuery({
    queryKey: ["pe", "ltv-segments"],
    queryFn: () => getJSON<SegmentsResponse>("/api/admin/profit-engine/ltv-segments"),
  });

  const recomputeMut = useMutation({
    mutationFn: () => postJSON<{ upserted: number }>("/api/admin/profit-engine/ltv-segments/recompute"),
    onSuccess: (data) => {
      toast({ title: "Recompute fullført", description: `${data.upserted} segmenter oppdatert` });
      queryClient.invalidateQueries({ queryKey: ["pe", "ltv-segments"] });
    },
    onError: (e: Error) => toast({ title: "Recompute feilet", description: e.message, variant: "destructive" }),
  });

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "LTV-segmenter"]}
      pageTitle="LTV-segmenter"
      pageSubtitle="Observert livssyklus-verdi pr. kunde-segment. Brukes til kampanje-CAC-tak og abo-pris-validering."
      nav={nav}
      accent={accent}
    >
      <div className="flex justify-end mb-3">
        <button
          type="button"
          data-testid="button-recompute-ltv"
          className="px-3 py-1.5 rounded bg-amber-700 text-white text-sm disabled:opacity-50"
          disabled={recomputeMut.isPending}
          onClick={() => recomputeMut.mutate()}
        >
          {recomputeMut.isPending ? "Beregner…" : "Kjør recompute nå"}
        </button>
      </div>

      <Card title="Segmenter">
        {segmentsQ.isLoading ? (
          <div className="text-sm text-slate-500 py-6">Laster…</div>
        ) : (
          <table className="w-full text-sm" data-testid="table-ltv-segments">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="text-left px-2 py-2">Segment</th>
                <th className="text-right px-2 py-2">Kohort-størrelse</th>
                <th className="text-right px-2 py-2">Snitt ordre/livsløp</th>
                <th className="text-right px-2 py-2">Snitt ordre-verdi</th>
                <th className="text-right px-2 py-2">Retention (mnd)</th>
                <th className="text-right px-2 py-2">Churn</th>
                <th className="text-right px-2 py-2">Konfidens</th>
                <th className="text-left px-2 py-2">Sist beregnet</th>
              </tr>
            </thead>
            <tbody>
              {(segmentsQ.data?.segments ?? []).map((s) => (
                <tr key={s.id} className="border-t border-slate-100" data-testid={`row-segment-${s.segmentKey}`}>
                  <td className="px-2 py-2 font-mono">{s.segmentKey}</td>
                  <td className="px-2 py-2 text-right">{s.cohortSize}</td>
                  <td className="px-2 py-2 text-right">{Number(s.avgOrdersPerLifetime).toFixed(2)}</td>
                  <td className="px-2 py-2 text-right">{formatOreAsKr(s.avgOrderValueOre)}</td>
                  <td className="px-2 py-2 text-right">{Number(s.observedRetentionMonths).toFixed(1)}</td>
                  <td className="px-2 py-2 text-right">{(Number(s.churnRate) * 100).toFixed(1)} %</td>
                  <td className="px-2 py-2 text-right">{(Number(s.confidence) * 100).toFixed(0)} %</td>
                  <td className="px-2 py-2 text-slate-500 text-xs">{new Date(s.computedAt).toLocaleString("nb-NO")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
  );
}
