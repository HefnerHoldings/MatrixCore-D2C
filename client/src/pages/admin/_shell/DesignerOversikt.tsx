// Task #774 — Designer-Oversikt.
//
// Admin-side som viser per front (butikk) hvor langt design-arbeidet
// har kommet, med direkte lenker til mockup-sandbox-preview for hver
// mangel. Front-scoped admin ser kun sine fronter; superadmin ser alt.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, matrixcoreNav } from "./_shell";
import { LoadingPanel, ErrorBanner, describeError } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

interface FrontSummary {
  frontId: string;
  slug: string;
  name: string;
  domain: string | null;
  isActive: boolean;
  total: number;
  configured: number;
  placeholder: number;
  percent: number;
  pill: "ready" | "needs-work" | "empty-skin";
}

interface OverviewResponse {
  overallPercent: number;
  totalFronts: number;
  fronts: FrontSummary[];
}

interface SurfaceItem {
  slotId: string;
  status: "placeholder" | "configured";
  updatedAt: string;
  designerUrl: string;
}

interface SurfaceGroup {
  surface: string;
  kind: "page" | "block" | "landing";
  items: SurfaceItem[];
}

interface DetailResponse {
  front: { id: string; slug: string; name: string; domain: string | null; isActive: boolean };
  summary: FrontSummary;
  surfaces: SurfaceGroup[];
}

const PILL_LABELS: Record<FrontSummary["pill"], { label: string; cls: string }> = {
  ready:        { label: "Klar for produksjon", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  "needs-work": { label: "Trenger arbeid",      cls: "bg-amber-50 text-amber-800 border-amber-200" },
  "empty-skin": { label: "Tom-skinn",            cls: "bg-rose-50 text-rose-800 border-rose-200" },
};

function StatusPill({ pill }: { pill: FrontSummary["pill"] }) {
  const cfg = PILL_LABELS[pill];
  return (
    <span
      className={`text-[10px] uppercase tracking-wider border px-2 py-0.5 ${cfg.cls}`}
      data-testid={`pill-status-${pill}`}
    >
      {cfg.label}
    </span>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="w-32 h-1.5 bg-stone-100 border border-stone-200" data-testid={`bar-progress-${percent}`}>
      <div
        className="h-full bg-stone-700"
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  );
}

export default function DesignerOversiktPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [openFrontId, setOpenFrontId] = useState<string | null>(null);

  const overview = useQuery<OverviewResponse>({
    queryKey: ["/api/admin/design-progress"],
    queryFn: () => fetchJson<OverviewResponse>("/api/admin/design-progress"),
  });

  const detail = useQuery<DetailResponse>({
    queryKey: ["/api/admin/design-progress", openFrontId],
    queryFn: () => fetchJson<DetailResponse>(`/api/admin/design-progress/${openFrontId}`),
    enabled: !!openFrontId,
  });

  const scan = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/admin/design-progress/scan", {}),
    onSuccess: async () => {
      toast({ title: t("designerOversikt:skannFullfoert"), description: "Design-fremdrift er oppdatert." });
      // Invalider både oversikten og en evt. åpen detalj-drawer slik at
      // sjekklisten ikke viser stale data etter "Skann nå".
      await qc.invalidateQueries({ queryKey: ["/api/admin/design-progress"] });
      if (openFrontId) {
        await qc.invalidateQueries({
          queryKey: ["/api/admin/design-progress", openFrontId],
          refetchType: "active",
        });
      }
    },
    onError: (err) =>
      toast({ title: "Skann feilet", description: describeError(err), variant: "destructive" }),
  });

  const data = overview.data;
  const fronts = data?.fronts ?? [];
  const isEmpty = !overview.isLoading && !overview.isError && fronts.length === 0;

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Designer-Oversikt"]}
      pageTitle={t("designerOversikt:designerOversikt")}
      pageSubtitle="Hvor langt har design-arbeidet kommet — per front, per blokk."
      accent={accent}
      nav={matrixcoreNav("designer-oversikt")}
    >
      {overview.isLoading ? <LoadingPanel label={t("designerOversikt:lasterFremdrift")} /> : null}
      {overview.isError ? <ErrorBanner detail={describeError(overview.error)} /> : null}

      {!overview.isLoading && !overview.isError ? (
        <div className="space-y-4">
          {/* Topp-kort: total ferdig-andel på tvers av alle fronter */}
          <div className="border border-stone-200 bg-white p-5 flex items-center justify-between" data-testid="card-overall">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500">
                Total fremdrift
              </div>
              <div className="text-2xl font-light text-stone-900 mt-1" data-testid="text-overall-percent">
                {data?.overallPercent ?? 0} % designet
              </div>
              <div className="text-[12px] text-stone-500 mt-0.5">
                {data?.totalFronts ?? 0} {data?.totalFronts === 1 ? "front" : "fronter"} i oversikten.
              </div>
            </div>
            <button
              type="button"
              onClick={() => scan.mutate()}
              disabled={scan.isPending}
              className="border border-stone-300 bg-white text-stone-800 text-[12px] px-3 py-1.5 hover:bg-stone-50 disabled:opacity-50"
              data-testid="button-scan-now"
            >
              {scan.isPending ? "Skanner..." : t("designerOversikt:skannNaa")}
            </button>
          </div>

          {isEmpty ? (
            <div className="border border-stone-200 bg-white p-6 text-center" data-testid="empty-fronts">
              <div className="text-sm text-stone-700 font-medium">{t("designerOversikt:ingenFronterAaVise")}</div>
              <div className="text-[12px] text-stone-500 mt-1">
                {t("designerOversikt:naarEnFrontErProvisjonert")}
                sjekkliste.
              </div>
            </div>
          ) : (
            <div className="border border-stone-200 bg-white" data-testid="list-fronts">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500 border-b border-stone-100">
                    <th className="px-5 py-2">Front</th>
                    <th className="px-3 py-2">Domene</th>
                    <th className="px-3 py-2">Fremdrift</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Detalj</th>
                  </tr>
                </thead>
                <tbody>
                  {fronts.map((f) => (
                    <tr
                      key={f.frontId}
                      className="border-b border-stone-50 align-middle"
                      data-testid={`row-front-${f.slug}`}
                    >
                      <td className="px-5 py-3">
                        <div className="font-mono text-[12px] text-stone-800">{f.slug}</div>
                        <div className="text-stone-600 text-[12px]">{f.name}</div>
                      </td>
                      <td className="px-3 py-3 text-stone-600">{f.domain ?? "—"}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <ProgressBar percent={f.percent} />
                          <span
                            className="text-[12px] tabular-nums text-stone-700"
                            data-testid={`text-progress-${f.slug}`}
                          >
                            {f.configured}/{f.total} ({f.percent}%)
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3"><StatusPill pill={f.pill} /></td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setOpenFrontId(f.frontId)}
                          className="border border-stone-300 bg-white text-stone-800 text-[12px] px-3 py-1 hover:bg-stone-50"
                          data-testid={`button-open-detail-${f.slug}`}
                        >
                          {t("designerOversikt:aapne")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {openFrontId ? (
        <DetailDrawer
          frontId={openFrontId}
          onClose={() => setOpenFrontId(null)}
          state={detail}
        />
      ) : null}
    </NerveShell>
  );
}

function DetailDrawer({
  frontId: _frontId,
  onClose,
  state,
}: {
  frontId: string;
  onClose: () => void;
  state: ReturnType<typeof useQuery<DetailResponse>>;
}) {
  return (
    <div
      className="fixed inset-0 bg-black/30 z-50 flex justify-end"
      onClick={onClose}
      data-testid="drawer-detail"
    >
      <div
        className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-stone-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500">
              Sjekkliste
            </div>
            <div className="text-sm font-medium text-stone-900" data-testid="text-detail-front-name">
              {state.data?.front.name ?? "Laster..."}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-500 hover:text-stone-800 text-sm"
            data-testid="button-close-drawer"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          {state.isLoading ? <LoadingPanel label={t("designerOversikt:lasterSjekkliste")} /> : null}
          {state.isError ? <ErrorBanner detail={describeError(state.error)} /> : null}

          {state.data && state.data.surfaces.length === 0 ? (
            <div className="text-[12px] text-stone-500" data-testid="text-detail-empty">
              {t("designerOversikt:ingenDesignSlotsRegistrertEnnaa")}
              {t("designerOversikt:forAaPublisereFoersteBlokk")}
            </div>
          ) : null}

          {state.data?.surfaces.map((group) => (
            <div key={group.surface} className="border border-stone-200" data-testid={`group-surface-${group.surface}`}>
              <div className="px-3 py-2 border-b border-stone-100 bg-stone-50 flex items-center justify-between">
                <div className="font-mono text-[11px] text-stone-700">{group.surface}</div>
                <div className="text-[10px] uppercase tracking-wider text-stone-500">{group.kind}</div>
              </div>
              <ul>
                {group.items.map((it) => {
                  const ok = it.status === "configured";
                  return (
                    <li
                      key={`${group.surface}::${it.slotId}`}
                      className="px-3 py-2 border-b border-stone-50 flex items-center gap-3"
                      data-testid={`row-slot-${group.surface}-${it.slotId}`}
                    >
                      <span
                        className={`inline-block w-4 text-center ${ok ? "text-emerald-700" : "text-rose-700"}`}
                        aria-hidden
                      >
                        {ok ? "✓" : "✗"}
                      </span>
                      <span className="font-mono text-[12px] text-stone-800 flex-1">{it.slotId}</span>
                      {!ok ? (
                        <a
                          href={it.designerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="border border-stone-300 bg-white text-stone-800 text-[11px] px-2 py-1 hover:bg-stone-50"
                          data-testid={`link-designer-${group.surface}-${it.slotId}`}
                        >
                          {t("designerOversikt:aapneIDesigner")}
                        </a>
                      ) : (
                        <span className="text-[10px] uppercase tracking-wider text-stone-500">
                          {new Date(it.updatedAt).toLocaleDateString("no-NO")}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
