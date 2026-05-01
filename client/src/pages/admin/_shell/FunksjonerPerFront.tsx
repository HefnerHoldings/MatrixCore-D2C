// Task #487 — "Funksjoner per front".
//
// La drift skru hver storefront-feature av/på per front. Featuren stammer
// fra `STOREFRONT_FEATURE_CATALOG` på serverside og styrer om
// `/api/storefront/v1/*`-rutene returnerer 404 (`feature_disabled`) eller
// faktisk svar. En "default" rad bruker katalog-defaulten — overrides
// vises som `OVERRIDE`-pille.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { LoadingPanel, ErrorBanner, describeError } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;

interface FrontLite {
  id: string;
  slug: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
}

interface FeatureRow {
  key: string;
  label: string;
  description: string;
  isEnabled: boolean;
  source: "override" | "default";
  defaultEnabled: boolean;
  // Task #537 — butikk-spesifikk tekst som vises på fronten når featuren
  // er av. Null = bruk default-banner.
  disabledMessage: string | null;
}

interface FeaturesResponse {
  front: { id: string; slug: string; name: string };
  rows: FeatureRow[];
}

type Choice = "default" | "on" | "off";

function rowToChoice(r: FeatureRow): Choice {
  if (r.source === "default") return "default";
  return r.isEnabled ? "on" : "off";
}

export default function FunksjonerPerFront() {
  const qc = useQueryClient();
  const frontsQ = useQuery({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });

  const [selectedFrontId, setSelectedFrontId] = useState<string | null>(null);

  // Sett standard-front første gang fronts lastes.
  useEffect(() => {
    if (!selectedFrontId && frontsQ.data && frontsQ.data.length > 0) {
      const def = frontsQ.data.find((f) => f.isDefault) ?? frontsQ.data[0];
      setSelectedFrontId(def.id);
    }
  }, [frontsQ.data, selectedFrontId]);

  const featuresQ = useQuery({
    queryKey: ["/api/admin/front-features", selectedFrontId],
    queryFn: () => fetchJson<FeaturesResponse>(`/api/admin/front-features/${selectedFrontId}`),
    enabled: !!selectedFrontId,
  });

  // Lokal state per feature-key → valg. Reset når data lastes på nytt.
  const [draft, setDraft] = useState<Record<string, Choice>>({});
  // Task #537 — egen draft for butikk-meldingen per feature.
  const [messageDraft, setMessageDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    if (featuresQ.data) {
      const next: Record<string, Choice> = {};
      const nextMsg: Record<string, string> = {};
      for (const r of featuresQ.data.rows) {
        next[r.key] = rowToChoice(r);
        nextMsg[r.key] = r.disabledMessage ?? "";
      }
      setDraft(next);
      setMessageDraft(nextMsg);
    }
  }, [featuresQ.data]);

  const dirtyKeys = useMemo(() => {
    if (!featuresQ.data) return [] as string[];
    const originalChoice = new Map(featuresQ.data.rows.map((r) => [r.key, rowToChoice(r)] as const));
    const originalMsg = new Map(featuresQ.data.rows.map((r) => [r.key, r.disabledMessage ?? ""] as const));
    const keys = new Set<string>();
    for (const [k, v] of Object.entries(draft)) {
      if (originalChoice.get(k) !== v) keys.add(k);
    }
    for (const [k, v] of Object.entries(messageDraft)) {
      // Bare regn meldings-endringer som "dirty" når featuren er overstyrt
      // (dvs. ikke "default"); for default-rader skriver vi ikke meldingen.
      if (draft[k] !== "default" && (originalMsg.get(k) ?? "") !== v) keys.add(k);
    }
    return Array.from(keys);
  }, [draft, messageDraft, featuresQ.data]);

  const enabledCount = useMemo(() => {
    return Object.entries(draft).filter(([k, v]) => {
      if (v === "on") return true;
      if (v === "off") return false;
      const r = featuresQ.data?.rows.find((row) => row.key === k);
      return r?.defaultEnabled ?? false;
    }).length;
  }, [draft, featuresQ.data]);

  const overrideCount = useMemo(() => {
    return Object.values(draft).filter((v) => v !== "default").length;
  }, [draft]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFrontId) throw new Error("Ingen front valgt");
      const updates = dirtyKeys.map((k) => {
        const v = draft[k];
        // Task #537: send butikk-meldingen sammen med toggle. Når featuren
        // settes tilbake til "default" sendes ingen melding (raden slettes).
        const trimmed = (messageDraft[k] ?? "").trim();
        return {
          key: k,
          isEnabled: v === "default" ? null : v === "on",
          disabledMessage: v === "default" ? null : (trimmed.length === 0 ? null : trimmed),
        };
      });
      const res = await apiRequest("PATCH", `/api/admin/front-features/${selectedFrontId}`, {
        updates,
      });
      return res.json() as Promise<FeaturesResponse>;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/front-features", selectedFrontId] });
    },
  });

  const fronts = frontsQ.data ?? [];
  const rows = featuresQ.data?.rows ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Multi-front"
      pageCrumbs={["matrixCORE", "Multi-front", "Funksjoner per front"]}
      pageTitle="Funksjoner per front"
      pageSubtitle="Skru storefront-funksjoner av/på for hver front. AV gjør at /api/storefront/v1/* returnerer 404 i stedet for å eksponere funksjonen."
      nav={matrixcoreNav("funksjoner-per-front")}
      accent={accent}
      activeHub="matrixcore"
      headerActions={
        <button
          disabled={dirtyKeys.length === 0 || saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
          className="text-sm bg-slate-900 text-white px-3 py-1.5 rounded-md hover:bg-slate-700 disabled:opacity-40"
          data-testid="button-save-features"
        >
          {saveMutation.isPending ? "Lagrer …" : `Lagre endringer (${dirtyKeys.length})`}
        </button>
      }
    >
      <div className="grid grid-cols-12 gap-4">
        <Card title="Velg front" className="col-span-6">
          {frontsQ.isLoading && <LoadingPanel label="Henter fronter …" />}
          {frontsQ.isError && <ErrorBanner message={describeError(frontsQ.error)} />}
          {fronts.length === 0 && !frontsQ.isLoading && (
            <div className="text-sm text-slate-500" data-testid="text-no-fronts">
              Ingen fronter er opprettet ennå. Gå til Multi-front → Fronter for å lage en.
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {fronts.map((f) => (
              <button
                key={f.id}
                onClick={() => setSelectedFrontId(f.id)}
                className={[
                  "text-left rounded-md border px-3 py-2 transition",
                  selectedFrontId === f.id
                    ? "border-cyan-500 bg-cyan-50 text-cyan-900"
                    : "border-slate-200 hover:border-slate-300 bg-white",
                ].join(" ")}
                data-testid={`button-pick-front-${f.slug}`}
              >
                <div className="text-sm font-semibold">{f.name}</div>
                <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                  <span>{f.slug}</span>
                  {f.isDefault && <StatusPill tone="ok">DEFAULT</StatusPill>}
                  {!f.isActive && <StatusPill tone="warn">INAKTIV</StatusPill>}
                </div>
              </button>
            ))}
          </div>
        </Card>
        <Card title="Aktive funksjoner" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-enabled">{enabledCount}</div>
          <div className="text-[12px] text-slate-500 mt-1">av {rows.length} totalt</div>
        </Card>
        <Card title="Overrides" className="col-span-3">
          <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-overrides">{overrideCount}</div>
          <div className="text-[12px] text-slate-500 mt-1">avviker fra default</div>
        </Card>
      </div>

      <div className="mt-5">
        <Card
          title="Funksjoner"
          subtitle="«Default» betyr arve katalog-defaulten. «På» og «Av» er per-front overrides."
        >
          {featuresQ.isLoading && <LoadingPanel label="Henter funksjoner …" />}
          {featuresQ.isError && <ErrorBanner message={describeError(featuresQ.error)} />}
          {!selectedFrontId && (
            <div className="text-sm text-slate-500" data-testid="text-no-selection">Velg en front for å se funksjonene.</div>
          )}
          {selectedFrontId && rows.length > 0 && (
            <table className="w-full text-sm" data-testid="table-features">
              <thead className="border-b border-slate-200 text-[11px] text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="text-left py-2">Funksjon</th>
                  <th className="text-left py-2">Beskrivelse</th>
                  <th className="text-left py-2 w-32">Default</th>
                  <th className="text-left py-2 w-72">Per-front</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const cur = draft[r.key] ?? rowToChoice(r);
                  const isDirty = dirtyKeys.includes(r.key);
                  // Task #537 — meldings-feltet er bare relevant når featuren
                  // faktisk kan være av (overstyrt). For "default" skjuler vi
                  // det så admin ikke skriver tekst som aldri vil vises.
                  const showMessageInput = cur !== "default";
                  return (
                    <tr key={r.key} className={`border-b border-slate-100 ${isDirty ? "bg-amber-50" : ""}`} data-testid={`row-feature-${r.key}`}>
                      <td className="py-2 align-top">
                        <div className="font-mono text-[12px]" data-testid={`text-feature-key-${r.key}`}>{r.key}</div>
                        <div className="text-sm font-semibold text-slate-900">{r.label}</div>
                      </td>
                      <td className="py-2 align-top text-[12px] text-slate-600 max-w-md">
                        <div>{r.description}</div>
                        {showMessageInput && (
                          <div className="mt-2">
                            <label
                              htmlFor={`input-disabled-message-${r.key}`}
                              className="block text-[11px] text-slate-500 uppercase tracking-wider mb-1"
                            >
                              Melding når funksjonen er av (valgfri)
                            </label>
                            <input
                              id={`input-disabled-message-${r.key}`}
                              type="text"
                              maxLength={500}
                              value={messageDraft[r.key] ?? ""}
                              onChange={(e) =>
                                setMessageDraft((m) => ({ ...m, [r.key]: e.target.value }))
                              }
                              placeholder="F.eks. «Vi samler ikke anmeldelser ennå — kom snart!»"
                              className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                              data-testid={`input-disabled-message-${r.key}`}
                            />
                            <div className="text-[11px] text-slate-400 mt-1">
                              Vises i fronten i stedet for default-banner. Tom = bruk standardteksten.
                            </div>
                            <DisabledMessagePreview
                              featureKey={r.key}
                              featureLabel={r.label}
                              message={messageDraft[r.key] ?? ""}
                            />
                          </div>
                        )}
                      </td>
                      <td className="py-2 align-top">
                        <StatusPill tone={r.defaultEnabled ? "ok" : "neutral"}>
                          {r.defaultEnabled ? "PÅ" : "AV"}
                        </StatusPill>
                      </td>
                      <td className="py-2 align-top">
                        <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
                          {(["default", "on", "off"] as Choice[]).map((c) => (
                            <button
                              key={c}
                              onClick={() => setDraft((d) => ({ ...d, [r.key]: c }))}
                              className={[
                                "px-3 py-1 text-[12px]",
                                cur === c
                                  ? c === "on"
                                    ? "bg-emerald-600 text-white"
                                    : c === "off"
                                      ? "bg-rose-600 text-white"
                                      : "bg-slate-700 text-white"
                                  : "bg-white text-slate-600 hover:bg-slate-50",
                              ].join(" ")}
                              data-testid={`choice-${r.key}-${c}`}
                            >
                              {c === "default" ? "Default" : c === "on" ? "På" : "Av"}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      {saveMutation.isError && (
        <div className="mt-4">
          <ErrorBanner message={describeError(saveMutation.error)} />
        </div>
      )}
      {saveMutation.isSuccess && dirtyKeys.length === 0 && (
        <div className="mt-4 text-[12px] text-emerald-700" data-testid="text-save-ok">
          Endringene er lagret. Storefront-API-et bruker nye verdier umiddelbart.
        </div>
      )}
    </NerveShell>
  );
}

// Live forhåndsvisning av butikk-banneret som vises på fronten når
// featuren er av. Etterligner stilingen til
// `artifacts/storefront-template/src/components/FeatureOffBanner.tsx` slik
// at admin ser tilnærmet samme pixel-resultat før de lagrer. Tom input
// = vis default-fallback (samme tekst som customer faktisk ville sett).
interface DisabledMessagePreviewProps {
  featureKey: string;
  featureLabel: string;
  message: string;
}

function DisabledMessagePreview({ featureKey, featureLabel, message }: DisabledMessagePreviewProps) {
  const trimmed = message.trim();
  const isUsingDefault = trimmed.length === 0;
  const title = isUsingDefault
    ? `${featureLabel} er ikke tilgjengelig på denne butikken.`
    : trimmed;
  return (
    <div className="mt-2" data-testid={`preview-disabled-message-${featureKey}`}>
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400 mb-1">
        <span>Forhåndsvisning på fronten</span>
        {isUsingDefault && (
          <span
            className="text-[10px] normal-case tracking-normal text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded"
            data-testid={`preview-fallback-tag-${featureKey}`}
          >
            standardtekst
          </span>
        )}
      </div>
      <aside
        role="status"
        data-testid={`preview-banner-${featureKey}`}
        style={{
          border: "1px solid #d9d9d9",
          background: "#f7f7f5",
          color: "#444",
          padding: "0.75rem 1rem",
          borderRadius: 6,
          margin: "0.5rem 0",
        }}
      >
        <strong data-testid={`preview-banner-title-${featureKey}`}>{title}</strong>
        <div style={{ fontSize: "0.9em", opacity: 0.8, marginTop: "0.25rem" }}>
          Butikken har slått av denne funksjonen.
        </div>
      </aside>
    </div>
  );
}
