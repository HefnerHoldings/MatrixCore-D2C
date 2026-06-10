// Task #449 — CMP-redaktør (Cookie-banner-konfigurator).
// Innhold → Cookie-banner. Lar redaktør definere kategorier, scripts og
// banner-tekst per front. Hver lagring bumper version slik at consent_log
// kan referere til hvilken banner-versjon kunden faktisk så.

import { useState, useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { NerveShell, innholdNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { queryClient } from "@/lib/queryClient";
import { fetchJson, useFronts } from "@/hooks/useAdminApi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { ConversionConfigEditor } from "../marked/ConversionConfigEditor";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.emerald;
const nav = innholdNav("cmp");

interface PurposeSpec {
  key: string;
  name: string;
  description: string;
  required: boolean;
  defaultOn: boolean;
  scriptTags: string[];
}

interface BannerConfig {
  id: string;
  frontId: string | null;
  version: number;
  isActive: boolean;
  title: string;
  bodyMd: string;
  acceptAllLabel: string;
  rejectAllLabel: string;
  savePreferencesLabel: string;
  preferencesLabel: string;
  placement: "bottom" | "modal" | "corner";
  privacyPolicyUrl: string | null;
  purposes: PurposeSpec[];
  updatedAt: string;
  updatedBy: string | null;
}

interface ConsentRow {
  id: string;
  customerId: string | null;
  visitorHash: string | null;
  frontId: string | null;
  purposes: Record<string, boolean>;
  bannerVersion: number | null;
  source: string;
  isCurrent: boolean;
  createdAt: string;
}

const DEFAULT_PURPOSES: PurposeSpec[] = [
  { key: "necessary", name: "Nødvendige", description: "Disse må være på for at nettstedet skal fungere.", required: true, defaultOn: true, scriptTags: [] },
  { key: "functional", name: "Funksjonelle", description: "Husker valgene dine.", required: false, defaultOn: false, scriptTags: [] },
  { key: "analytics", name: "Analyse", description: "Lar oss måle hvordan nettstedet brukes.", required: false, defaultOn: false, scriptTags: [] },
  { key: "marketing", name: "Markedsføring", description: "Brukes for å vise relevante annonser.", required: false, defaultOn: false, scriptTags: [] },
];

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

function emptyConfig(frontId: string | null): BannerConfig {
  return {
    id: "",
    frontId,
    version: 0,
    isActive: true,
    title: "Vi bruker informasjonskapsler",
    bodyMd: "Vi bruker cookies for å forbedre opplevelsen din. Du kan endre valgene dine når som helst.",
    acceptAllLabel: "Godta alle",
    rejectAllLabel: "Avvis alle",
    savePreferencesLabel: "Lagre valg",
    preferencesLabel: "Innstillinger",
    placement: "bottom",
    privacyPolicyUrl: "/integritetspolicy",
    purposes: DEFAULT_PURPOSES,
    updatedAt: new Date().toISOString(),
    updatedBy: null,
  };
}

export default function CookieBannerEditor() {
  const { toast } = useToast();
  const frontsQ = useFronts();
  const [, setLocation] = useLocation();
  const search = useSearch();
  // Task #596 — kunde-detalj-skjermen lenker hit med `?customerId=…` slik
  // at samtykke-historikken filtreres for én bestemt kunde direkte ved
  // åpning. Filteret kan ryddes via "Vis alle"-knappen.
  const initialCustomerId = useMemo(() => {
    const params = new URLSearchParams(search);
    return params.get("customerId") ?? "";
  }, [search]);
  const [customerFilter, setCustomerFilter] = useState<string>(initialCustomerId);
  useEffect(() => {
    setCustomerFilter(initialCustomerId);
  }, [initialCustomerId]);

  const [selectedFrontId, setSelectedFrontId] = useState<string | "">("");
  // Task #588 — defaulter til "kun gjeldende" så rapport-bruk får et
  // dedupert bilde direkte. Toggles mellom isCurrent=true (default) og hele
  // audit-loggen.
  const [currentOnly, setCurrentOnly] = useState(true);

  const listQ = useQuery<{ configs: BannerConfig[] }>({
    queryKey: ["/api/admin/cookie-banner"],
    queryFn: () => fetchJson<{ configs: BannerConfig[] }>("/api/admin/cookie-banner"),
  });

  // Task #588 — server-side filter på `is_current` + valgt front. URL-en er
  // del av query-key så filter-bytte invaliderer cachen riktig.
  // Task #596 — `customerId` legges på når kunde-detalj-skjermen åpner
  // dette panelet via deeplink.
  const consentsUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("currentOnly", currentOnly ? "true" : "false");
    if (selectedFrontId) params.set("frontId", selectedFrontId);
    if (customerFilter) params.set("customerId", customerFilter);
    params.set("limit", "200");
    return `/api/admin/cookie-banner/_/consents?${params.toString()}`;
  }, [currentOnly, selectedFrontId, customerFilter]);

  function clearCustomerFilter() {
    setCustomerFilter("");
    // Fjern også query-paramen i URL slik at refresh ikke setter filteret tilbake.
    const params = new URLSearchParams(search);
    params.delete("customerId");
    const qs = params.toString();
    setLocation(qs ? `/admin/innhold/cmp?${qs}` : "/admin/innhold/cmp");
  }

  // Task #595 — CSV-eksport bruker samme filter som tabellen, men ber om
  // høyere limit fordi revisor typisk vil ha hele utvalget. Tar med
  // `format=csv` slik at endepunktet returnerer text/csv med filnavn som
  // beskriver dato + filter-state.
  const consentsCsvUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("currentOnly", currentOnly ? "true" : "false");
    if (selectedFrontId) params.set("frontId", selectedFrontId);
    params.set("limit", "5000");
    params.set("format", "csv");
    return `/api/admin/cookie-banner/_/consents?${params.toString()}`;
  }, [currentOnly, selectedFrontId]);

  const consentsQ = useQuery<{ consents: ConsentRow[] }>({
    queryKey: [consentsUrl],
    queryFn: () => fetchJson<{ consents: ConsentRow[] }>(consentsUrl),
  });

  const configs = listQ.data?.configs ?? [];
  const currentConfig = useMemo(() => {
    const targetFrontId = selectedFrontId || null;
    return configs.find((c) => c.frontId === targetFrontId) ?? null;
  }, [configs, selectedFrontId]);

  const [draft, setDraft] = useState<BannerConfig>(() => emptyConfig(null));
  useEffect(() => {
    setDraft(currentConfig ?? emptyConfig(selectedFrontId || null));
  }, [currentConfig, selectedFrontId]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload = {
        frontId: draft.frontId ?? null,
        title: draft.title,
        bodyMd: draft.bodyMd,
        acceptAllLabel: draft.acceptAllLabel,
        rejectAllLabel: draft.rejectAllLabel,
        savePreferencesLabel: draft.savePreferencesLabel,
        preferencesLabel: draft.preferencesLabel,
        placement: draft.placement,
        privacyPolicyUrl: draft.privacyPolicyUrl ?? null,
        isActive: draft.isActive,
        // Task #2779 — trim + drop tomme rader før save så server-Zod
        // (https-only refine) ikke avviser pga. trailing whitespace eller
        // ubrukte "+ Legg til"-rader redaktøren ikke fylte ut.
        purposes: draft.purposes.map((p) => ({
          ...p,
          scriptTags: p.scriptTags.map((s) => s.trim()).filter((s) => s.length > 0),
        })),
        updatedBy: "admin",
      };
      const isExisting = currentConfig?.id;
      const res = await fetch(
        isExisting ? `/api/admin/cookie-banner/${currentConfig!.id}` : "/api/admin/cookie-banner",
        {
          method: isExisting ? "PUT" : "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/cookie-banner"] });
      toast({ title: "Lagret" });
    },
    onError: (err: Error) => toast({ title: "Feilet", description: err.message, variant: "destructive" }),
  });

  function updatePurpose(index: number, patch: Partial<PurposeSpec>) {
    setDraft((d) => ({
      ...d,
      purposes: d.purposes.map((p, i) => i === index ? { ...p, ...patch } : p),
    }));
  }
  function addPurpose() {
    setDraft((d) => ({
      ...d,
      purposes: [...d.purposes, { key: `kategori_${d.purposes.length + 1}`, name: "Ny kategori", description: "", required: false, defaultOn: false, scriptTags: [] }],
    }));
  }
  function removePurpose(index: number) {
    setDraft((d) => ({
      ...d,
      purposes: d.purposes.filter((_, i) => i !== index),
    }));
  }
  // Task #2779 — script-URL-er pr. kategori redigeres som en liste med
  // én input pr. URL + eksplisitte "legg til"/"fjern"-knapper. Vi
  // validerer https:// både i UI-en (inline-rød markering) og på server
  // (Zod refine i upsert-skjemaet) slik at fronten aldri ser plaintext-
  // tags som ville blitt blokkert av mixed-content.
  function isHttpsScriptUrl(s: string): boolean {
    if (!s) return false;
    try {
      return new URL(s).protocol === "https:";
    } catch {
      return false;
    }
  }
  function updateScriptTagAt(purposeIndex: number, tagIndex: number, value: string) {
    setDraft((d) => ({
      ...d,
      purposes: d.purposes.map((p, i) =>
        i === purposeIndex
          ? { ...p, scriptTags: p.scriptTags.map((t, ti) => (ti === tagIndex ? value : t)) }
          : p,
      ),
    }));
  }
  function addScriptTag(purposeIndex: number) {
    setDraft((d) => ({
      ...d,
      purposes: d.purposes.map((p, i) =>
        i === purposeIndex ? { ...p, scriptTags: [...p.scriptTags, ""] } : p,
      ),
    }));
  }
  function removeScriptTag(purposeIndex: number, tagIndex: number) {
    setDraft((d) => ({
      ...d,
      purposes: d.purposes.map((p, i) =>
        i === purposeIndex
          ? { ...p, scriptTags: p.scriptTags.filter((_, ti) => ti !== tagIndex) }
          : p,
      ),
    }));
  }

  const hasInvalidScriptUrl = draft.purposes.some((p) =>
    p.scriptTags.some((t) => t.trim().length > 0 && !isHttpsScriptUrl(t.trim())),
  );

  const consents = consentsQ.data?.consents ?? [];

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold", "Cookie-banner"]}
      pageTitle="Cookie-banner"
      pageSubtitle={"CMP-redaktør — kategorier, script-tagger og banner-tekst per front"}
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="KONFIGURASJONER" value={String(configs.length)} sub="globalt + per front" delta={`v${draft.version}`} deltaTone="neutral" icon="◧" />
        <KpiCard accent={accent} label="KATEGORIER" value={String(draft.purposes.length)} sub={"i nåværende config"} delta={String(draft.purposes.filter((p) => p.required).length) + " påkrevd"} deltaTone="neutral" icon="≡" />
        <KpiCard accent={accent} label="SAMTYKKER" value={String(consents.length)} sub={currentOnly ? "kun gjeldende vises" : "hele audit-loggen"} delta={consents.filter((c) => c.purposes?.marketing).length + " ja-marked"} deltaTone="neutral" icon="✓" />
        <KpiCard accent={accent} label="STATUS" value={draft.isActive ? "Aktiv" : "Pause"} sub={"vises på fronten"} delta={draft.placement} deltaTone="neutral" icon="◔" />
      </div>

      <Card title={"Velg front"} subtitle="Tom = global default-config som arves av alle fronter">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSelectedFrontId("")}
            className={`px-3 py-1.5 rounded text-[12px] border ${selectedFrontId === "" ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
            data-testid="btn-select-front-default"
          >
            Global default
          </button>
          {(frontsQ.data ?? []).map((f) => (
            <button
              key={f.id}
              onClick={() => setSelectedFrontId(f.id)}
              className={`px-3 py-1.5 rounded text-[12px] border ${selectedFrontId === f.id ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
              data-testid={`btn-select-front-${f.slug}`}
            >
              {f.name}
            </button>
          ))}
        </div>
        <div className="mt-2 text-[12px] text-slate-500">
          {currentConfig
            ? <>Eksisterende config (v{currentConfig.version}) — sist oppdatert {new Date(currentConfig.updatedAt).toLocaleString("nb-NO")} av {currentConfig.updatedBy ?? "ukjent"}.</>
            : <>{"Ingen config for valgt front — å lagre vil opprette ny."}</>}
        </div>
      </Card>

      <Card title="Banner-tekst" subtitle="Vises i banneret som fronten serverer">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label htmlFor="cmp-title" className="text-xs">Tittel</Label>
            <Input id="cmp-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="mt-1" data-testid="input-cmp-title" />
          </div>
          <div className="col-span-2">
            <Label htmlFor="cmp-body" className="text-xs">{"Brødtekst (Markdown)"}</Label>
            <Textarea id="cmp-body" rows={4} value={draft.bodyMd} onChange={(e) => setDraft({ ...draft, bodyMd: e.target.value })} className="mt-1" data-testid="input-cmp-body" />
          </div>
          <div>
            <Label htmlFor="cmp-accept" className="text-xs">"Godta alle"-tekst</Label>
            <Input id="cmp-accept" value={draft.acceptAllLabel} onChange={(e) => setDraft({ ...draft, acceptAllLabel: e.target.value })} className="mt-1" data-testid="input-cmp-accept" />
          </div>
          <div>
            <Label htmlFor="cmp-reject" className="text-xs">"Avvis alle"-tekst</Label>
            <Input id="cmp-reject" value={draft.rejectAllLabel} onChange={(e) => setDraft({ ...draft, rejectAllLabel: e.target.value })} className="mt-1" data-testid="input-cmp-reject" />
          </div>
          <div>
            <Label htmlFor="cmp-prefs" className="text-xs">{"\"Innstillinger\"-tekst"}</Label>
            <Input id="cmp-prefs" value={draft.preferencesLabel} onChange={(e) => setDraft({ ...draft, preferencesLabel: e.target.value })} className="mt-1" data-testid="input-cmp-prefs" />
          </div>
          <div>
            <Label htmlFor="cmp-save" className="text-xs">{"\"Lagre valg\"-tekst"}</Label>
            <Input id="cmp-save" value={draft.savePreferencesLabel} onChange={(e) => setDraft({ ...draft, savePreferencesLabel: e.target.value })} className="mt-1" data-testid="input-cmp-save" />
          </div>
          <div>
            <Label htmlFor="cmp-placement" className="text-xs">Plassering</Label>
            <select id="cmp-placement" value={draft.placement} onChange={(e) => setDraft({ ...draft, placement: e.target.value as BannerConfig["placement"] })} className="mt-1 w-full border border-stone-200 rounded px-2 py-1.5 text-sm" data-testid="select-cmp-placement">
              <option value="bottom">Nederst (sticky)</option>
              <option value="modal">Modal (sentrert)</option>
              <option value="corner">{"Hjørne (corner-toast)"}</option>
            </select>
          </div>
          <div>
            <Label htmlFor="cmp-privacy" className="text-xs">{"Lenke til personvernerklæring"}</Label>
            <Input id="cmp-privacy" value={draft.privacyPolicyUrl ?? ""} onChange={(e) => setDraft({ ...draft, privacyPolicyUrl: e.target.value })} className="mt-1" data-testid="input-cmp-privacy" />
          </div>
          <div className="col-span-2 flex items-center gap-2">
            <input id="cmp-active" type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} data-testid="checkbox-cmp-active" />
            <Label htmlFor="cmp-active" className="text-sm">{"Aktiv (vis på fronten)"}</Label>
          </div>
        </div>
      </Card>

      <Card title="Kategorier" subtitle="Hver kategori har egen tilstand i samtykke-modalen og kan ha tilknyttede script-tagger">
        <div className="space-y-3">
          {draft.purposes.map((p, i) => (
            <div key={i} className="border border-slate-200 rounded p-3 space-y-2" data-testid={`row-purpose-${p.key}`}>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">{"Nøkkel"}</Label>
                  <Input value={p.key} onChange={(e) => updatePurpose(i, { key: e.target.value })} className="mt-1 font-mono text-xs" data-testid={`input-purpose-key-${i}`} />
                </div>
                <div>
                  <Label className="text-xs">Visningsnavn</Label>
                  <Input value={p.name} onChange={(e) => updatePurpose(i, { name: e.target.value })} className="mt-1" data-testid={`input-purpose-name-${i}`} />
                </div>
              </div>
              <div>
                <Label className="text-xs">Beskrivelse</Label>
                <Textarea rows={2} value={p.description} onChange={(e) => updatePurpose(i, { description: e.target.value })} className="mt-1" data-testid={`input-purpose-desc-${i}`} />
              </div>
              <div>
                <Label className="text-xs">{"Script-URL-er (lastes når kategori er på — kun https://)"}</Label>
                <div className="mt-1 space-y-1.5" data-testid={`list-purpose-scripts-${i}`}>
                  {p.scriptTags.length === 0 && (
                    <div className="text-[11px] text-slate-400 italic" data-testid={`text-purpose-scripts-empty-${i}`}>
                      Ingen skript-URL-er — klikk "+ Legg til" for å koble en tag til denne kategorien.
                    </div>
                  )}
                  {p.scriptTags.map((tag, ti) => {
                    const trimmed = tag.trim();
                    const invalid = trimmed.length > 0 && !isHttpsScriptUrl(trimmed);
                    return (
                      <div key={ti} className="flex items-start gap-2" data-testid={`row-purpose-script-${i}-${ti}`}>
                        <div className="flex-1">
                          <Input
                            value={tag}
                            onChange={(e) => updateScriptTagAt(i, ti, e.target.value)}
                            placeholder="https://www.googletagmanager.com/gtag/js?id=G-XXXXX"
                            className={`font-mono text-[11px] ${invalid ? "border-red-400 focus-visible:ring-red-200" : ""}`}
                            data-testid={`input-purpose-script-${i}-${ti}`}
                            aria-invalid={invalid || undefined}
                          />
                          {invalid && (
                            <div
                              className="text-[10px] text-red-600 mt-0.5"
                              data-testid={`text-purpose-script-error-${i}-${ti}`}
                            >
                              Må starte med https://
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeScriptTag(i, ti)}
                          className="text-[11px] text-red-600 hover:underline mt-2"
                          data-testid={`btn-remove-purpose-script-${i}-${ti}`}
                        >
                          Fjern
                        </button>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => addScriptTag(i)}
                    className="text-[11px] text-slate-600 hover:text-slate-900 hover:underline"
                    data-testid={`btn-add-purpose-script-${i}`}
                  >
                    + Legg til skript-URL
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={p.required} onChange={(e) => updatePurpose(i, { required: e.target.checked, defaultOn: e.target.checked || p.defaultOn })} data-testid={`checkbox-purpose-required-${i}`} />
                  <span>{"Påkrevd (kan ikke skrus av)"}</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={p.defaultOn} onChange={(e) => updatePurpose(i, { defaultOn: e.target.checked })} disabled={p.required} data-testid={`checkbox-purpose-default-${i}`} />
                  <span>{"På som standard"}</span>
                </label>
                {!p.required && (
                  <button onClick={() => removePurpose(i)} className="ml-auto text-[11px] text-red-600 hover:underline" data-testid={`btn-remove-purpose-${i}`}>Fjern kategori</button>
                )}
              </div>
            </div>
          ))}
          <Button variant="outline" onClick={addPurpose} data-testid="btn-add-purpose">+ Legg til kategori</Button>
        </div>
      </Card>

      <div className="flex items-center gap-2">
        <Button
          onClick={() => saveMut.mutate()}
          disabled={saveMut.isPending || hasInvalidScriptUrl}
          className={`${accent.bg} text-white hover:opacity-90`}
          data-testid="btn-save-cmp"
          title={hasInvalidScriptUrl ? "Rett opp ugyldige skript-URL-er først (kun https:// godtas)" : undefined}
        >
          {saveMut.isPending ? "Lagrer…" : currentConfig ? `Oppdater (v${currentConfig.version + 1})` : "Opprett config"}
        </Button>
        {hasInvalidScriptUrl && (
          <span className="text-[12px] text-red-600" data-testid="text-cmp-invalid-scripts">
            Én eller flere skript-URL-er er ugyldige — kun https:// aksepteres.
          </span>
        )}
        {!hasInvalidScriptUrl && currentConfig && (
          <span className="text-[12px] text-slate-500">Endringer bumper version-nummer slik at consent_log kan referere riktig variant.</span>
        )}
      </div>

      <Card
        title="Samtykke-historikk"
        subtitle={
          currentOnly
            ? "Viser kun gjeldende samtykke per besøkende/kunde — ett klikk for full audit-historikk"
            : "Hele audit-loggen — bytt tilbake til 'kun gjeldende' for et dedupert rapport-bilde"
        }
      >
        {/* Task #588 — "Vis kun gjeldende"-toggle. Default på, slik at
            rapport-brukere ser én rad per besøker/front uten å skylle
            gjennom audit-rader. Filteret gjelder også valgt front via
            "Velg front"-bryterne over. */}
        <div className="flex flex-wrap items-center gap-3 pb-3 mb-3 border-b border-slate-100">
          <label className="flex items-center gap-2 text-[12px] text-slate-700" data-testid="label-toggle-current-only">
            <input
              type="checkbox"
              checked={currentOnly}
              onChange={(e) => setCurrentOnly(e.target.checked)}
              data-testid="checkbox-consents-current-only"
            />
            <span className="font-medium">Vis kun gjeldende samtykker</span>
            <span className="text-slate-500">{"(siste rad per besøker/front)"}</span>
          </label>
          <span className="text-[11px] text-slate-500" data-testid="text-consents-front-filter">
            {selectedFrontId
              ? `Front: ${(frontsQ.data ?? []).find((f) => f.id === selectedFrontId)?.name ?? selectedFrontId}`
              : "Front: alle (ingen filter)"}
          </span>
          {customerFilter && (
            <span
              className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5 flex items-center gap-1.5"
              data-testid="text-consents-customer-filter"
            >
              Kunde: <span className="font-mono">{customerFilter.slice(0, 8)}</span>
              <button
                onClick={clearCustomerFilter}
                className="text-emerald-700 hover:text-emerald-900 underline"
                data-testid="btn-clear-customer-filter"
              >
                vis alle
              </button>
            </span>
          )}
          <span className="ml-auto text-[11px] text-slate-500" data-testid="text-consents-count">
            {consents.length} rad{consents.length === 1 ? "" : "er"} vist
          </span>
          {/* Task #595 — last ned hele utvalget (med samme filter) som CSV
              for revisor. Vi bruker en vanlig <a download> slik at nettleseren
              håndterer Content-Disposition-filnavnet fra serveren. */}
          <a
            href={consentsCsvUrl}
            download
            className={`px-3 py-1.5 rounded text-[12px] border ${accent.bg} text-white border-transparent hover:opacity-90`}
            data-testid="link-download-consents-csv"
            title={
              currentOnly
                ? "Eksporterer kun gjeldende samtykker (matcher filter over)"
                : "Eksporterer hele audit-historikken (matcher filter over)"
            }
          >
            Last ned CSV
          </a>
        </div>
        {consentsQ.isLoading && <StateNote testId="state-consents-loading">Henter samtykker…</StateNote>}
        {consentsQ.isSuccess && consents.length === 0 && (
          <StateNote testId="state-consents-empty">
            {customerFilter
              ? "Ingen samtykker registrert for denne kunden ennå."
              : currentOnly
                ? "Ingen gjeldende samtykker for valgt filter."
                : "Ingen samtykker logget ennå."}
          </StateNote>
        )}
        {consents.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tidspunkt</th>
                <th className="text-left">Bruker</th>
                <th className="text-left">Kilde</th>
                <th className="text-left">Banner-versjon</th>
                <th className="text-left">Status</th>
                <th className="text-left">Valgte kategorier</th>
              </tr>
            </thead>
            <tbody>
              {consents.slice(0, 200).map((c) => {
                const enabled = Object.entries(c.purposes ?? {}).filter(([, v]) => v).map(([k]) => k);
                return (
                  <tr key={c.id} className="border-b border-slate-50 last:border-0" data-testid={`row-consent-${c.id}`}>
                    <td className="py-2 text-[11px] text-slate-500">{new Date(c.createdAt).toLocaleString("nb-NO")}</td>
                    <td className="text-[12px] text-slate-700 font-mono">{c.customerId ? c.customerId.slice(0, 8) : (c.visitorHash ? `anon-${c.visitorHash.slice(0, 8)}` : "—")}</td>
                    <td><StatusPill tone="info">{c.source}</StatusPill></td>
                    <td className="text-[12px] text-slate-600">v{c.bannerVersion ?? 0}</td>
                    <td>
                      <span data-testid={`pill-consent-status-${c.id}`}>
                        {c.isCurrent
                          ? <StatusPill tone="ok">Gjeldende</StatusPill>
                          : <StatusPill tone="neutral">Historisk</StatusPill>}
                      </span>
                    </td>
                    <td className="text-[12px] text-slate-700">{enabled.length > 0 ? enabled.join(", ") : <span className="text-slate-400">avvist alle</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {/* Task #750 — Konverterings-redaktør (exit-intent + segment-hero). */}
      <ConversionConfigEditor />
    </NerveShell>
  );
}
