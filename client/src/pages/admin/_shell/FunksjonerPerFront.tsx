// Task #487 — "Funksjoner per front".
//
// La drift skru hver storefront-feature av/på per front. Featuren stammer
// fra `STOREFRONT_FEATURE_CATALOG` på serverside og styrer om
// `/api/storefront/v1/*`-rutene returnerer 404 (`feature_disabled`) eller
// faktisk svar. En "default" rad bruker katalog-defaulten — overrides
// vises som `OVERRIDE`-pille.
//
// Task #702 — "Aktiver-veiviser" på samme side.
//
// Funksjonene er ferdig kodet på fronten, men ligger ofte ubrukt fordi
// admin må skru dem på én og én via API uten å vite hva de gjør eller
// hva som må konfigureres først. Veiviser-panelet over rad-listen, og
// `FEATURE_GUIDE`-tabellen under, gir admin:
//   - kort intro som forklarer hva siden gjør,
//   - tydelig "krever for å skru på"-tekst per funksjon med direkte lenke
//     til relevant innstillingsside (CMP-editor, plan-editor, osv.),
//   - en "se på fronten"-lenke som åpner riktig flate på selve butikken
//     (frontens `domain` brukes når den finnes),
//   - en bekreftelse + testlenke når featuren er på (eller akkurat satt
//     til på, men ikke lagret ennå).
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "./_shell";
import { LoadingPanel, ErrorBanner, describeError, AdminEmptyState } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;

interface FrontLite {
  id: string;
  slug: string;
  name: string;
  // `domain` er tom på fronter som ikke har koblet eget domene ennå —
  // da bygger vi testlenker uten host-prefiks (relativ URL fungerer fint
  // i mockup, og fall-back til /front/<slug>/... hvis vi trenger det).
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
}

// Task #702 — Veiviser-metadata per feature. Holdes som ren statisk tabell
// her i UI-laget fordi katalog-API-et bare kjenner key/label/description
// (det er bevisst — krav-/lenke-info er en admin-UI-affordance, ikke en
// del av storefront-kontrakten).
interface FeatureGuide {
  // Forklaring som dukker opp under raden — hva må være på plass før det
  // gir mening å skru på? Vises også når featuren allerede er på, slik at
  // admin vet hvor hen kan endre konfig-en etterpå.
  requires: string;
  // Intern lenke til admin-flaten der konfig-en faktisk gjøres. Bruker
  // wouter-router så vi får SPA-navigasjon. `null` = ingen ekstra konfig
  // kreves utover å skru på flagget.
  adminPath: string | null;
  // Etikett på konfig-lenken (kort — vises inline i raden).
  adminLabel: string | null;
  // Path på selve fronten der admin kan se effekten av å skru på featuren.
  // Kombineres med `front.domain` til en absolutt URL hvis fronten har
  // koblet et domene; ellers vises den som relativ path.
  frontPath: string;
  // Etikett på "Se på fronten"-lenken (forteller admin hva hen ser etter).
  frontLabel: string;
}

const FEATURE_GUIDE: Record<string, FeatureGuide> = {
  subscriptions: {
    requires: "Minst én abonnementsplan med pris og fornyelses-intervall.",
    adminPath: "/admin/nettbutikk/abo-planer",
    adminLabel: "Åpne plan-editor",
    frontPath: "/min-side/abonnement",
    frontLabel: "Se abonnement-fanen i kunde-portalen",
  },
  loyalty: {
    requires: "Lojalitetsregler (poeng-opptjening + innløsnings-stiger).",
    adminPath: "/admin/nettbutikk/loyal",
    adminLabel: "Konfigurer lojalitetsprogram",
    frontPath: "/min-side/poeng",
    frontLabel: "Se poeng-fanen i kunde-portalen",
  },
  reviews: {
    requires: "Moderasjonskø — du bør sette opp svar-mal for nye anmeldelser.",
    adminPath: "/admin/nettbutikk/anm",
    adminLabel: "Åpne anmeldelses-køen",
    frontPath: "/produkt",
    frontLabel: "Se anmeldelser på en produktside",
  },
  customer_portal: {
    requires: "Ingen ekstra konfig — krever bare at fronten har innlogging.",
    adminPath: null,
    adminLabel: null,
    frontPath: "/min-side",
    frontLabel: "Åpne /min-side på fronten",
  },
  partner_portal: {
    requires: "Minst én aktiv affiliate-avtale i Marked → Affiliates.",
    adminPath: "/admin/marked/affiliates",
    adminLabel: "Åpne affiliate-modulen",
    frontPath: "/partner",
    frontLabel: "Åpne /partner på fronten",
  },
  self_service_refunds: {
    requires: "Refusjonspolicy (vindu + tilstand) i Returer-modulen.",
    adminPath: "/admin/nettbutikk/rma",
    adminLabel: "Sett opp refusjonspolicy",
    frontPath: "/min-side/refusjon",
    frontLabel: "Se refusjons-skjema i kunde-portalen",
  },
  ai_recommendations: {
    requires: "Minimum 50 produkter i katalogen for at modellen skal lære.",
    adminPath: null,
    adminLabel: null,
    frontPath: "/produkt",
    frontLabel: "Se «Andre liker også» på en produktside",
  },
  exit_intent_chat: {
    requires: "Chat-bot må ha minst ett svar i kunnskapsbasen.",
    adminPath: "/admin/matrixcore/kunnskapsbase",
    adminLabel: "Åpne kunnskapsbasen",
    frontPath: "/checkout",
    frontLabel: "Test exit-intent på checkout",
  },
  csat: {
    requires: "Ingen ekstra konfig — bruker standard 1–5-stjerner-skjema.",
    adminPath: null,
    adminLabel: null,
    frontPath: "/takk",
    frontLabel: "Se takke-siden etter et test-kjøp",
  },
  return_portal: {
    requires: "Returårsaker + retur-adresse i Returer-modulen.",
    adminPath: "/admin/nettbutikk/rma",
    adminLabel: "Sett opp retur-flyt",
    frontPath: "/retur",
    frontLabel: "Åpne selvbetjent retur på fronten",
  },
  cookie_banner: {
    requires: "Samtykke-tekst og kategorier i CMP-editoren.",
    adminPath: "/admin/innhold/cmp",
    adminLabel: "Åpne CMP-editor",
    frontPath: "/",
    frontLabel: "Last forsiden og se banneret",
  },
  tracking_pixels: {
    requires: "Minst én aktiv tracking-snippet (GA4, Meta CAPI, osv.).",
    adminPath: "/admin/koblinger/tracking",
    adminLabel: "Åpne sporings-snippets",
    frontPath: "/",
    frontLabel: "Last forsiden og verifiser pikslene",
  },
};

// Bygg en absolutt URL til fronten hvis fronten har et eget domene. Ellers
// returner relativ path — den har lite verdi for "se på fronten" siden
// admin sitter på admin-domenet, så vi viser den som disablet i UI-en.
function buildFrontUrl(domain: string | null, path: string): string | null {
  if (!domain || domain.trim().length === 0) return null;
  const cleanDomain = domain.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `https://${cleanDomain}${cleanPath}`;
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
      {/* Task #702 — Veiviser-intro. Forklarer hva siden faktisk gjør så
          admin slipper å lese kommentarer i koden eller lete i wiki-en. */}
      <div className="mb-4">
        <Card title="Aktiver-veiviser" subtitle="Slå på storefront-funksjoner for én front om gangen — uten API-kall.">
          <div className="text-[13px] text-slate-700 leading-relaxed" data-testid="text-wizard-intro">
            Hver av de 12 funksjonene under er allerede kodet i fronten — de
            ligger bare og venter på at noen skal skru dem på. Velg en front
            øverst, les hva funksjonen gjør og hva den krever, og bruk
            «På»-bryteren for å aktivere den. Du får testlenke til selve
            butikken så du kan verifisere at den faktisk vises der den skal.
          </div>
          <ul className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2 text-[12px] text-slate-600">
            <li className="flex gap-2"><span className="text-cyan-600">①</span><span>Velg fronten du vil endre.</span></li>
            <li className="flex gap-2"><span className="text-cyan-600">②</span><span>Sjekk «Krever for å skru på»-teksten og åpne innstillingsflaten hvis noe mangler.</span></li>
            <li className="flex gap-2"><span className="text-cyan-600">③</span><span>Sett bryteren på «På» og lagre. Bruk testlenken for å se effekten på fronten.</span></li>
          </ul>
        </Card>
      </div>
      <div className="grid grid-cols-12 gap-4">
        <Card title="Velg front" className="col-span-6">
          {frontsQ.isLoading && <LoadingPanel label="Henter fronter …" />}
          {frontsQ.isError && <ErrorBanner message={describeError(frontsQ.error)} />}
          {fronts.length === 0 && !frontsQ.isLoading && (
            <AdminEmptyState />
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
                  // Task #702 — beregn effektiv på/av-status for valgte
                  // draft-tilstand. Brukes både for å vise bekreftelses-
                  // banneret og for å sjekke om vi nettopp skrudde på
                  // featuren (slik at admin får et visuelt nudge).
                  const effectiveOn =
                    cur === "on" || (cur === "default" && r.defaultEnabled);
                  const wasOriginallyOn = r.isEnabled;
                  const justTurnedOn = effectiveOn && !wasOriginallyOn;
                  const guide = FEATURE_GUIDE[r.key];
                  const selectedFront = fronts.find((f) => f.id === selectedFrontId);
                  const frontUrl = guide
                    ? buildFrontUrl(selectedFront?.domain ?? null, guide.frontPath)
                    : null;
                  return (
                    <tr key={r.key} className={`border-b border-slate-100 ${isDirty ? "bg-amber-50" : ""}`} data-testid={`row-feature-${r.key}`}>
                      <td className="py-2 align-top">
                        <div className="font-mono text-[12px]" data-testid={`text-feature-key-${r.key}`}>{r.key}</div>
                        <div className="text-sm font-semibold text-slate-900">{r.label}</div>
                      </td>
                      <td className="py-2 align-top text-[12px] text-slate-600 max-w-md">
                        <div>{r.description}</div>
                        {guide && (
                          <div
                            className="mt-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5"
                            data-testid={`guide-${r.key}`}
                          >
                            <div className="flex gap-1">
                              <span className="font-semibold text-slate-700 shrink-0">Krever for å skru på:</span>
                              <span data-testid={`guide-requires-${r.key}`}>{guide.requires}</span>
                            </div>
                            {guide.adminPath && guide.adminLabel && (
                              <Link
                                href={guide.adminPath}
                                className="inline-flex items-center gap-1 mt-1 text-cyan-700 hover:text-cyan-900 hover:underline"
                                data-testid={`link-config-${r.key}`}
                              >
                                <span aria-hidden>⚙</span>
                                {guide.adminLabel} →
                              </Link>
                            )}
                          </div>
                        )}
                        {effectiveOn && guide && (
                          <div
                            className={[
                              "mt-2 text-[11px] rounded-md px-2 py-1.5 border",
                              justTurnedOn
                                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                : "bg-white border-slate-200 text-slate-600",
                            ].join(" ")}
                            data-testid={`confirm-${r.key}`}
                          >
                            <div className="font-semibold">
                              {justTurnedOn
                                ? isDirty
                                  ? "Klar til å aktiveres ved lagring"
                                  : "Aktivert"
                                : "Aktiv på denne fronten"}
                            </div>
                            {frontUrl ? (
                              <a
                                href={frontUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 mt-1 text-cyan-700 hover:text-cyan-900 hover:underline"
                                data-testid={`link-front-${r.key}`}
                              >
                                <span aria-hidden>↗</span>
                                {guide.frontLabel}
                              </a>
                            ) : (
                              <div
                                className="mt-1 text-slate-500"
                                data-testid={`text-no-front-url-${r.key}`}
                              >
                                Fronten har ikke koblet et eget domene ennå —
                                test på {guide.frontPath} når domenet er satt
                                opp.
                              </div>
                            )}
                          </div>
                        )}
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
