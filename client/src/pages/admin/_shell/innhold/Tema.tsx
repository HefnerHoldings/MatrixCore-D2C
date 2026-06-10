// Tema-side — Task #482.
//
// Lar admin velge mellom built-in og custom tema-templater, finjustere
// dem per front, eksportere/importere, og se levende forhåndsvisning.
import { useEffect, useMemo, useRef, useState } from "react";
import { ACCENTS, Card, NerveShell, StatusPill, innholdNav } from "../shared/_shell";
import { AdminEmptyState } from "../shared/_states";
import {
  useThemes,
  useFronts,
  useFrontThemeOverride,
  useUpsertFrontThemeOverride,
  useDeleteTheme,
  useImportTheme,
  type ThemeRow,
  type ThemeDefinition,
} from "@/hooks/useAdminApi";
import { themeToCssVars } from "@/contexts/ThemeContext";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/components/admin/ConfirmDialog";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

function deepMerge<T>(base: T, ...patches: Array<Partial<T> | undefined>): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const p of patches) {
    if (!p) continue;
    for (const k of Object.keys(p)) {
      const bv = out[k];
      const pv = (p as Record<string, unknown>)[k];
      if (pv && typeof pv === "object" && !Array.isArray(pv) && bv && typeof bv === "object") {
        out[k] = deepMerge(bv as Record<string, unknown>, pv as Record<string, unknown>);
      } else if (pv !== undefined) {
        out[k] = pv;
      }
    }
  }
  return out as T;
}

function ThemePreview({ def, label }: { def: ThemeDefinition; label?: string }) {
  const vars = themeToCssVars(def);
  return (
    <div
      className="rounded-md p-4 text-[12px]"
      style={{
        ...(vars as React.CSSProperties),
        background: "var(--theme-color-background)",
        color: "var(--theme-color-text)",
        borderRadius: "var(--theme-radius-md)",
        boxShadow: "var(--theme-shadow-card)",
        fontFamily: "var(--theme-font-body)",
      }}
      data-testid="theme-preview"
    >
      <div
        style={{
          fontFamily: "var(--theme-font-heading)",
          fontWeight: 700,
          fontSize: `${1.4 * def.fonts.scale}rem`,
          marginBottom: 8,
          color: "var(--theme-color-primary)",
        }}
      >
        {label ?? "Forhåndsvisning"}
      </div>
      <div style={{ color: "var(--theme-color-muted)", fontSize: "0.85rem", marginBottom: 12 }}>
        {"Slik vil overskrifter, brødtekst og knapper se ut med dette temaet."}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          style={{
            background: "var(--theme-color-primary)",
            color: "var(--theme-color-background)",
            padding: "8px 16px",
            borderRadius:
              def.buttons.style === "pill" ? 999 :
              def.buttons.style === "square" ? 0 :
              "var(--theme-radius-md)",
            border: "none",
            fontWeight: def.buttons.weight === "bold" ? 700 : def.buttons.weight === "medium" ? 600 : 400,
            boxShadow: "var(--theme-shadow-button)",
            fontFamily: "var(--theme-font-body)",
            cursor: "pointer",
          }}
        >
          {"Primær handling"}
        </button>
        <button
          type="button"
          style={{
            background: "transparent",
            color: "var(--theme-color-text)",
            padding: "8px 16px",
            borderRadius:
              def.buttons.style === "pill" ? 999 :
              def.buttons.style === "square" ? 0 :
              "var(--theme-radius-md)",
            border: "1px solid var(--theme-color-border)",
            fontFamily: "var(--theme-font-body)",
            cursor: "pointer",
          }}
        >
          {"Sekundær"}
        </button>
      </div>
    </div>
  );
}

function ColorInput({ label, value, onChange, testId }: { label: string; value: string; onChange: (v: string) => void; testId: string }) {
  return (
    <label className="block">
      <span className="text-[11px] text-slate-600 block mb-1">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value.startsWith("#") ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          className="w-9 h-9 rounded border border-slate-200 shrink-0 cursor-pointer"
          aria-label={`${label} farge-velger`}
          data-testid={`${testId}-picker`}
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="flex-1 text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
          data-testid={`${testId}-text`}
        />
      </div>
    </label>
  );
}

/**
 * Task #2098 — Per-front theme overrides panel (uten NerveShell).
 * Brukes både av legacy default-export og av den unifiserte
 * `Temaer`-hubben som tab-innhold. Lagre/import/eksport-knappene
 * rendres inline øverst i panelet når `inlineToolbar` er true.
 */
export function TemaOverridesPanel({
  inlineToolbar = true,
  accentTone = ACCENTS.violet,
}: {
  inlineToolbar?: boolean;
  accentTone?: typeof ACCENTS[keyof typeof ACCENTS];
} = {}) {
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();
  const { toast } = useToast();
  const themesQ = useThemes();
  const frontsQ = useFronts();
  const themes = themesQ.data ?? [];
  const fronts = frontsQ.data ?? [];

  const [selectedFrontId, setSelectedFrontId] = useState<string | null>(null);
  useEffect(() => {
    if (selectedFrontId) return;
    const def = fronts.find((f) => f.isDefault) ?? fronts[0];
    if (def) setSelectedFrontId(def.id);
  }, [fronts, selectedFrontId]);

  const overrideQ = useFrontThemeOverride(selectedFrontId);
  const upsertOverride = useUpsertFrontThemeOverride();
  const deleteThemeM = useDeleteTheme();
  const importThemeM = useImportTheme();

  // Når front endres, sett aktivt tema fra override (eller første tema).
  const [activeThemeId, setActiveThemeId] = useState<string | null>(null);
  useEffect(() => {
    if (overrideQ.data?.themeId) {
      setActiveThemeId(overrideQ.data.themeId);
    } else if (!activeThemeId && themes.length) {
      setActiveThemeId(themes[0].id);
    }
  }, [overrideQ.data, themes, activeThemeId]);

  const activeTheme = useMemo(() => themes.find((t) => t.id === activeThemeId) ?? null, [themes, activeThemeId]);

  // Lokale (uncommitted) overrides for finjustering.
  const [draft, setDraft] = useState<Partial<ThemeDefinition>>({});
  useEffect(() => {
    setDraft((overrideQ.data?.overrides as Partial<ThemeDefinition>) ?? {});
  }, [overrideQ.data]);

  const merged = useMemo(() => {
    if (!activeTheme) return null;
    return deepMerge(activeTheme.definition, draft);
  }, [activeTheme, draft]);

  function patchColor(key: keyof ThemeDefinition["colors"], value: string) {
    setDraft((d) => ({ ...d, colors: { ...(d.colors ?? {}), [key]: value } as ThemeDefinition["colors"] }));
  }
  function patchRadius(key: keyof ThemeDefinition["radius"], value: number) {
    setDraft((d) => ({ ...d, radius: { ...(d.radius ?? {}), [key]: value } as ThemeDefinition["radius"] }));
  }
  function patchFonts(key: keyof ThemeDefinition["fonts"], value: string | number) {
    setDraft((d) => ({ ...d, fonts: { ...(d.fonts ?? {}), [key]: value } as ThemeDefinition["fonts"] }));
  }
  function patchButtons(key: keyof ThemeDefinition["buttons"], value: string) {
    setDraft((d) => ({ ...d, buttons: { ...(d.buttons ?? {}), [key]: value } as ThemeDefinition["buttons"] }));
  }
  function patchHero(key: keyof ThemeDefinition["hero"], value: string | number) {
    setDraft((d) => ({ ...d, hero: { ...(d.hero ?? {}), [key]: value } as ThemeDefinition["hero"] }));
  }

  async function handleSave() {
    if (!selectedFrontId || !activeThemeId) return;
    try {
      await upsertOverride.mutateAsync({
        frontId: selectedFrontId,
        themeId: activeThemeId,
        overrides: draft,
        blockOverrides: (overrideQ.data?.blockOverrides as Record<string, never>) ?? {},
      });
      toast({ title: "Tema lagret", description: "Endringene gjelder nå for valgt front." });
    } catch (e) {
      toast({ title: "Klarte ikke lagre", description: String(e), variant: "destructive" });
    }
  }

  function handleResetDraft() {
    setDraft((overrideQ.data?.overrides as Partial<ThemeDefinition>) ?? {});
  }

  async function handleExport() {
    if (!activeTheme) return;
    const url = `/api/admin/themes/${activeTheme.id}/export`;
    window.open(url, "_blank");
  }

  const importFileRef = useRef<HTMLInputElement | null>(null);
  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const data = JSON.parse(txt);
      const created = await importThemeM.mutateAsync({
        theme: data.theme ?? data,
        overwrite: false,
      });
      toast({ title: "Tema importert", description: `${created.name} er lagt til som custom tema.` });
      setActiveThemeId(created.id);
    } catch (err) {
      toast({ title: "Import feilet", description: String(err), variant: "destructive" });
    } finally {
      if (importFileRef.current) importFileRef.current.value = "";
    }
  }

  async function handleDeleteTheme(t: ThemeRow) {
    if (t.kind === "built_in") return;
    const ok = await askConfirm({
      title: `Slette temaet «${t.name}»?`,
      description: "Temaet fjernes permanent. Fronts som bruker det faller tilbake til standard.",
      confirmLabel: "Slett",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await deleteThemeM.mutateAsync(t.id);
      if (activeThemeId === t.id) setActiveThemeId(null);
      toast({ title: "Tema slettet" });
    } catch (e) {
      toast({ title: "Klarte ikke slette", description: String(e), variant: "destructive" });
    }
  }

  const headerActions = (
    <>
      <input
        ref={importFileRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={handleImport}
        data-testid="input-import-theme"
      />
      <button
        className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
        onClick={() => importFileRef.current?.click()}
        data-testid="btn-import-theme"
      >
        ↑ Importer
      </button>
      <button
        className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40"
        onClick={handleExport}
        disabled={!activeTheme}
        data-testid="btn-export-theme"
      >
        ↓ Eksporter
      </button>
      <button
        className={`text-sm ${accentTone.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-40`}
        onClick={handleSave}
        disabled={!selectedFrontId || !activeThemeId || upsertOverride.isPending}
        data-testid="btn-save-theme"
      >
        {"→ Lagre"}
      </button>
    </>
  );

  return (
    <>
      {inlineToolbar ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="tema-overrides-inline-toolbar">
          {headerActions}
        </div>
      ) : null}
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-tema-heading">Tema</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-tema-sub">
          {themesQ.isSuccess ? `${themes.length} temaer (${themes.filter((t) => t.kind === "built_in").length} innebygde, ${themes.filter((t) => t.kind === "custom").length} egendefinerte)` : "Henter temaer…"}
        </div>
      </div>

      <Card title={"Velg front"} subtitle="Hver front kan ha sitt eget aktive tema og overstyringer">
        <div className="flex flex-wrap gap-2">
          {fronts.map((f) => (
            <button
              key={f.id}
              onClick={() => setSelectedFrontId(f.id)}
              className={`px-3 py-1.5 text-[12px] rounded border transition ${
                selectedFrontId === f.id
                  ? `${accent.bg} text-white border-transparent`
                  : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
              }`}
              data-testid={`btn-select-front-${f.id}`}
            >
              {f.name}
              {f.isDefault && <span className="ml-1 text-[9px] opacity-70">★</span>}
            </button>
          ))}
          {fronts.length === 0 && (
            <span className="text-[12px] text-slate-500">Ingen fronter funnet.</span>
          )}
        </div>
      </Card>

      <Card title="Tema-galleri" subtitle={"Klikk en mal for å aktivere den på valgt front"}>
        {themesQ.isLoading && <div className="text-[12px] text-slate-500">Henter temaer…</div>}
        {themesQ.isError && <div className="text-[12px] text-rose-600">Klarte ikke hente temaer.</div>}
        {themesQ.isSuccess && themes.length === 0 && (
          <AdminEmptyState pageKey="Tema" testIdPrefix="empty-state-tema-galleri" />
        )}
        {themesQ.isSuccess && themes.length > 0 && (
          <div className="grid grid-cols-2 gap-3" data-testid="grid-themes">
            {themes.map((t) => {
              const isActive = activeThemeId === t.id;
              return (
                <div
                  key={t.id}
                  className={`rounded-lg border-2 transition ${isActive ? "border-violet-500 shadow-md" : "border-slate-200 hover:border-slate-300"}`}
                  data-testid={`card-theme-${t.slug}`}
                >
                  <div className="p-3">
                    <ThemePreview def={t.definition} label={t.name} />
                  </div>
                  <div className="px-4 py-3 border-t border-slate-100 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-800 truncate">{t.name}</div>
                      <div className="text-[10px] text-slate-500 truncate">{t.description}</div>
                    </div>
                    <StatusPill tone={t.kind === "built_in" ? "info" : "neutral"}>
                      {t.kind === "built_in" ? "Innebygd" : "Custom"}
                    </StatusPill>
                    <button
                      className={`text-[11px] px-3 py-1.5 rounded ${isActive ? "bg-violet-100 text-violet-700" : `${accent.bg} text-white`}`}
                      onClick={() => setActiveThemeId(t.id)}
                      data-testid={`btn-activate-${t.slug}`}
                    >
                      {isActive ? "Aktiv" : "Velg"}
                    </button>
                    {t.kind === "custom" && (
                      <button
                        className="text-[11px] px-2 py-1.5 rounded text-rose-600 hover:bg-rose-50"
                        onClick={() => handleDeleteTheme(t)}
                        data-testid={`btn-delete-theme-${t.slug}`}
                        aria-label={`Slett ${t.name}`}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Finjuster" subtitle={activeTheme ? `${activeTheme.name} → ${fronts.find((f) => f.id === selectedFrontId)?.name ?? "?"}` : "Velg et tema først"} className="col-span-7">
          {!activeTheme && (
            <div className="text-[12px] text-slate-500">{"Velg en tema-mal for å justere farger, fonter og knapper."}</div>
          )}
          {activeTheme && merged && (
            <div className="space-y-5 text-sm">
              <div>
                <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Farger</div>
                <div className="grid grid-cols-2 gap-3">
                  <ColorInput label={"Primær"} value={merged.colors.primary} onChange={(v) => patchColor("primary", v)} testId="color-primary" />
                  <ColorInput label={"Sekundær"} value={merged.colors.secondary} onChange={(v) => patchColor("secondary", v)} testId="color-secondary" />
                  <ColorInput label="Aksent" value={merged.colors.accent} onChange={(v) => patchColor("accent", v)} testId="color-accent" />
                  <ColorInput label="Bakgrunn" value={merged.colors.background} onChange={(v) => patchColor("background", v)} testId="color-background" />
                  <ColorInput label="Overflate" value={merged.colors.surface} onChange={(v) => patchColor("surface", v)} testId="color-surface" />
                  <ColorInput label="Tekst" value={merged.colors.text} onChange={(v) => patchColor("text", v)} testId="color-text" />
                  <ColorInput label="Dempet" value={merged.colors.muted} onChange={(v) => patchColor("muted", v)} testId="color-muted" />
                  <ColorInput label="Kant" value={merged.colors.border} onChange={(v) => patchColor("border", v)} testId="color-border" />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Typografi</div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[11px] text-slate-600 block mb-1">Overskrift-font</span>
                    <input
                      type="text"
                      value={merged.fonts.heading}
                      onChange={(e) => patchFonts("heading", e.target.value)}
                      className="w-full text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5"
                      data-testid="input-font-heading"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 block mb-1">{"Brødtekst-font"}</span>
                    <input
                      type="text"
                      value={merged.fonts.body}
                      onChange={(e) => patchFonts("body", e.target.value)}
                      className="w-full text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5"
                      data-testid="input-font-body"
                    />
                  </label>
                  <label className="block col-span-2">
                    <span className="text-[11px] text-slate-600 block mb-1">Font-skala ({merged.fonts.scale.toFixed(2)})</span>
                    <input
                      type="range"
                      min={0.875}
                      max={1.25}
                      step={0.025}
                      value={merged.fonts.scale}
                      onChange={(e) => patchFonts("scale", Number(e.target.value))}
                      className="w-full"
                      data-testid="input-font-scale"
                    />
                  </label>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">{"Hjørne-radius"}</div>
                <div className="grid grid-cols-3 gap-3">
                  {(["sm", "md", "lg"] as const).map((k) => (
                    <label key={k} className="block">
                      <span className="text-[11px] text-slate-600 block mb-1">{k.toUpperCase()} ({merged.radius[k]}px)</span>
                      <input
                        type="range"
                        min={0}
                        max={48}
                        step={1}
                        value={merged.radius[k]}
                        onChange={(e) => patchRadius(k, Number(e.target.value))}
                        className="w-full"
                        data-testid={`input-radius-${k}`}
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Knapp-stil</div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[11px] text-slate-600 block mb-1">Form</span>
                    <select
                      value={merged.buttons.style}
                      onChange={(e) => patchButtons("style", e.target.value)}
                      className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
                      data-testid="select-button-style"
                    >
                      <option value="rounded">Avrundet</option>
                      <option value="pill">Pille</option>
                      <option value="square">Firkantet</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 block mb-1">Vekt</span>
                    <select
                      value={merged.buttons.weight}
                      onChange={(e) => patchButtons("weight", e.target.value)}
                      className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
                      data-testid="select-button-weight"
                    >
                      <option value="regular">Normal</option>
                      <option value="medium">Medium</option>
                      <option value="bold">Fet</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Hero-stil</div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[11px] text-slate-600 block mb-1">Layout</span>
                    <select
                      value={merged.hero.style}
                      onChange={(e) => patchHero("style", e.target.value)}
                      className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5"
                      data-testid="select-hero-style"
                    >
                      <option value="fullbleed">Fullbredde</option>
                      <option value="split">Split</option>
                      <option value="minimal">Minimal</option>
                      <option value="magazine">Magasin</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 block mb-1">Overlay ({merged.hero.overlay}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={merged.hero.overlay}
                      onChange={(e) => patchHero("overlay", Number(e.target.value))}
                      className="w-full"
                      data-testid="input-hero-overlay"
                    />
                  </label>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 flex items-center gap-2">
                <button
                  className="text-[11px] border border-slate-300 rounded px-3 py-1.5 hover:bg-slate-50"
                  onClick={handleResetDraft}
                  data-testid="btn-reset-draft"
                >
                  Nullstill endringer
                </button>
                <span className="text-[11px] text-slate-500">
                  {"Endringer lagres som per-front-overstyringer på «Lagre»."}
                </span>
              </div>
            </div>
          )}
        </Card>

        <Card title={"Live forhåndsvisning"} subtitle="Reflekterer endringene i sanntid" className="col-span-5">
          {merged ? (
            <div className="space-y-4">
              <ThemePreview def={merged} label={activeTheme?.name} />
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">Produktkort</div>
              <div
                className="border rounded-md overflow-hidden"
                style={{
                  borderColor: merged.colors.border,
                  background: merged.colors.surface,
                  borderRadius: `${merged.radius.md}px`,
                  boxShadow: merged.shadows.card,
                }}
                data-testid="preview-product-card"
              >
                <div
                  className="h-24"
                  style={{ background: `linear-gradient(135deg, ${merged.colors.primary}, ${merged.colors.accent})` }}
                />
                <div className="p-3" style={{ color: merged.colors.text, fontFamily: merged.fonts.body }}>
                  <div style={{ fontFamily: merged.fonts.heading, fontWeight: 700, fontSize: `${1.05 * merged.fonts.scale}rem` }}>
                    Bronze Glow Drops
                  </div>
                  <div style={{ color: merged.colors.muted, fontSize: "0.78rem", marginTop: 2 }}>{"20 ml · 2 100 dråper"}</div>
                  <div style={{ color: merged.colors.primary, fontWeight: 700, marginTop: 6 }}>kr 599</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-[12px] text-slate-500">{"Velg et tema for å se forhåndsvisning."}</div>
          )}
        </Card>
      </div>
      {confirmDialog}
    </>
  );
}

/**
 * Legacy default export — beholdes for `/admin/p/Tema`-fallback. Den
 * unifiserte hubben (Task #2098) bruker `TemaOverridesPanel` direkte.
 */
export default function Tema() {
  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Front-stil"]}
      pageTitle="Front-stil"
      pageSubtitle={"Velg en mal, finjuster per front, og se endringen live"}
      nav={innholdNav("tema")}
      accent={accent}
    >
      <TemaOverridesPanel />
    </NerveShell>
  );
}
