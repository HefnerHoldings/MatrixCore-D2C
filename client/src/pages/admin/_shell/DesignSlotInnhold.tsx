// Task #780 — Admin: design-slot-innhold per front.
//
// Hver front kan ha sin egen tekst per `<DesignSlot>` på storefront-template.
// Denne flaten lar admin/redaktør velge front, bla mellom sider (surfaces),
// og redigere tittel/brødtekst/CTA per slot. Lagring kaller PUT /api/admin/
// design-slots/:frontId/:surface/:slotId og merker slot-en som "configured"
// i Designer-Oversikten.

import { useEffect, useMemo, useState } from "react";
import { ACCENTS, NerveShell, matrixcoreNav } from "./_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

interface FrontLite {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  isDefault: boolean;
  isActive: boolean;
}

interface SlotContent {
  title?: string;
  body?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

interface SlotItem {
  slotId: string;
  label: string;
  hint: string | null;
  content: SlotContent | null;
  updatedAt: string | null;
  configured: boolean;
}

interface SurfaceItem {
  surface: string;
  pageLabel: string;
  slots: SlotItem[];
}

interface CatalogResponse {
  frontId: string;
  totals: { total: number; configured: number };
  surfaces: SurfaceItem[];
}

const EMPTY_DRAFT: Required<SlotContent> = { title: "", body: "", ctaLabel: "", ctaHref: "" };

function toDraft(c: SlotContent | null): Required<SlotContent> {
  return {
    title: c?.title ?? "",
    body: c?.body ?? "",
    ctaLabel: c?.ctaLabel ?? "",
    ctaHref: c?.ctaHref ?? "",
  };
}

function draftToContent(d: Required<SlotContent>): SlotContent {
  const out: SlotContent = {};
  if (d.title.trim()) out.title = d.title.trim();
  if (d.body.trim()) out.body = d.body;
  if (d.ctaLabel.trim()) out.ctaLabel = d.ctaLabel.trim();
  if (d.ctaHref.trim()) out.ctaHref = d.ctaHref.trim();
  return out;
}

export function DesignSlotInnhold() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [selectedFrontId, setSelectedFrontId] = useState<string | null>(null);
  const [selectedSurface, setSelectedSurface] = useState<string | null>(null);

  const frontsQ = useQuery({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });

  useEffect(() => {
    if (!selectedFrontId && frontsQ.data && frontsQ.data.length > 0) {
      const def = frontsQ.data.find((f) => f.isDefault) ?? frontsQ.data[0];
      setSelectedFrontId(def.id);
    }
  }, [frontsQ.data, selectedFrontId]);

  const catalogQ = useQuery({
    queryKey: ["/api/admin/design-slots", selectedFrontId],
    queryFn: () =>
      fetchJson<CatalogResponse>(`/api/admin/design-slots?frontId=${encodeURIComponent(selectedFrontId!)}`),
    enabled: !!selectedFrontId,
  });

  useEffect(() => {
    if (catalogQ.data && (!selectedSurface || !catalogQ.data.surfaces.find((s) => s.surface === selectedSurface))) {
      setSelectedSurface(catalogQ.data.surfaces[0]?.surface ?? null);
    }
  }, [catalogQ.data, selectedSurface]);

  const activeSurface = useMemo(
    () => catalogQ.data?.surfaces.find((s) => s.surface === selectedSurface) ?? null,
    [catalogQ.data, selectedSurface],
  );

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Design-slot-innhold"]}
      pageTitle="Design-slot-innhold"
      pageSubtitle="Skriv tittel, tekst og CTA per design-blokk — én front om gangen."
      accent={accent}
      nav={matrixcoreNav("design-slot-innhold")}
    >
      <div className="space-y-4" data-testid="page-design-slot-innhold">
        <div className="border border-stone-200 bg-white p-4">
          <Label className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500">
            Front
          </Label>
          {frontsQ.isLoading && <div className="text-sm text-stone-500 mt-2">Laster fronter …</div>}
          {frontsQ.isError && (
            <div className="text-sm text-red-600 mt-2" data-testid="text-fronts-error">
              Kunne ikke hente fronter.
            </div>
          )}
          {frontsQ.data && (
            <select
              data-testid="select-front"
              className="mt-2 border border-stone-300 px-2 py-1 text-sm bg-white"
              value={selectedFrontId ?? ""}
              onChange={(e) => {
                setSelectedFrontId(e.target.value || null);
                setSelectedSurface(null);
              }}
            >
              {frontsQ.data.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} {f.isDefault ? "(standard)" : ""}
                </option>
              ))}
            </select>
          )}
          {catalogQ.data && (
            <div className="mt-3 text-[12px] text-stone-600" data-testid="text-totals">
              {catalogQ.data.totals.configured} av {catalogQ.data.totals.total} slot-er konfigurert.
            </div>
          )}
        </div>

        {catalogQ.isLoading && <div className="text-sm text-stone-500">Laster slot-katalog …</div>}
        {catalogQ.isError && (
          <div className="text-sm text-red-600" data-testid="text-catalog-error">
            Kunne ikke hente slot-katalog.
          </div>
        )}

        {catalogQ.data && (
          <div className="grid grid-cols-12 gap-4">
            <nav
              className="col-span-3 border border-stone-200 bg-white p-2 space-y-1"
              data-testid="nav-surfaces"
            >
              {catalogQ.data.surfaces.map((s) => {
                const done = s.slots.filter((x) => x.configured).length;
                const isActive = s.surface === selectedSurface;
                return (
                  <button
                    key={s.surface}
                    type="button"
                    onClick={() => setSelectedSurface(s.surface)}
                    data-testid={`button-surface-${s.surface}`}
                    className={`w-full text-left px-2 py-1.5 text-sm border-l-2 ${
                      isActive
                        ? "border-cyan-600 bg-cyan-50 text-cyan-900"
                        : "border-transparent hover:bg-stone-50"
                    }`}
                  >
                    <div className="font-medium">{s.pageLabel}</div>
                    <div className="text-[11px] text-stone-500">
                      {done} / {s.slots.length} konfigurert
                    </div>
                  </button>
                );
              })}
            </nav>

            <div className="col-span-9 space-y-3">
              {!activeSurface && (
                <div className="text-sm text-stone-500">{t("designSlotInnhold:velgEnSideTilVenstre")}</div>
              )}
              {activeSurface?.slots.map((slot) => (
                <SlotEditorCard
                  key={`${activeSurface.surface}::${slot.slotId}`}
                  frontId={selectedFrontId!}
                  surface={activeSurface.surface}
                  slot={slot}
                  onSaved={() => {
                    qc.invalidateQueries({ queryKey: ["/api/admin/design-slots", selectedFrontId] });
                    toast({ title: "Lagret", description: `${slot.label} oppdatert.` });
                  }}
                  onCleared={() => {
                    qc.invalidateQueries({ queryKey: ["/api/admin/design-slots", selectedFrontId] });
                    toast({ title: "Fjernet", description: t("designSlotInnhold:slotlabelBrukerNaaTomSkinnet", { slotlabel: slot.label }) });
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </NerveShell>
  );
}

interface EditorProps {
  frontId: string;
  surface: string;
  slot: SlotItem;
  onSaved: () => void;
  onCleared: () => void;
}

function SlotEditorCard({ frontId, surface, slot, onSaved, onCleared }: EditorProps) {
  const [draft, setDraft] = useState<Required<SlotContent>>(() => toDraft(slot.content));
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hold draft i synk dersom katalogen oppdateres etter lagring.
  useEffect(() => {
    setDraft(toDraft(slot.content));
  }, [slot.content]);

  const dirty = useMemo(() => {
    const original = toDraft(slot.content);
    return (
      draft.title !== original.title ||
      draft.body !== original.body ||
      draft.ctaLabel !== original.ctaLabel ||
      draft.ctaHref !== original.ctaHref
    );
  }, [draft, slot.content]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const content = draftToContent(draft);
      const res = await fetch(
        `/api/admin/design-slots/${encodeURIComponent(frontId)}/${encodeURIComponent(surface)}/${encodeURIComponent(slot.slotId)}`,
        {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content }),
        },
      );
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function clearOverride() {
    setRemoving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/design-slots/${encodeURIComponent(frontId)}/${encodeURIComponent(surface)}/${encodeURIComponent(slot.slotId)}`,
        { method: "DELETE", credentials: "include" },
      );
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
      setDraft(EMPTY_DRAFT);
      onCleared();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div
      className="border border-stone-200 bg-white p-4"
      data-testid={`card-slot-${slot.slotId}`}
      data-configured={slot.configured ? "true" : "false"}
    >
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-stone-900">{slot.label}</div>
          <div className="text-[11px] font-mono text-stone-400">{slot.slotId}</div>
        </div>
        <div className="text-[11px]" data-testid={`badge-status-${slot.slotId}`}>
          {slot.configured ? (
            <span className="text-emerald-700">Konfigurert ✓</span>
          ) : (
            <span className="text-stone-400">Tom (placeholder)</span>
          )}
        </div>
      </div>
      {slot.hint && <p className="text-[12px] text-stone-500 mt-1">{slot.hint}</p>}

      <div className="mt-3 space-y-2">
        <div>
          <Label htmlFor={`title-${slot.slotId}`} className="text-[11px] uppercase tracking-wider text-stone-500">
            Tittel
          </Label>
          <Input
            id={`title-${slot.slotId}`}
            data-testid={`input-title-${slot.slotId}`}
            value={draft.title}
            maxLength={200}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
          />
        </div>
        <div>
          <Label htmlFor={`body-${slot.slotId}`} className="text-[11px] uppercase tracking-wider text-stone-500">
            {t("designSlotInnhold:broedtekst")}
          </Label>
          <Textarea
            id={`body-${slot.slotId}`}
            data-testid={`input-body-${slot.slotId}`}
            value={draft.body}
            rows={4}
            maxLength={4000}
            onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={`cta-${slot.slotId}`} className="text-[11px] uppercase tracking-wider text-stone-500">
              CTA-tekst
            </Label>
            <Input
              id={`cta-${slot.slotId}`}
              data-testid={`input-cta-label-${slot.slotId}`}
              value={draft.ctaLabel}
              maxLength={80}
              onChange={(e) => setDraft((d) => ({ ...d, ctaLabel: e.target.value }))}
            />
          </div>
          <div>
            <Label htmlFor={`cta-href-${slot.slotId}`} className="text-[11px] uppercase tracking-wider text-stone-500">
              CTA-lenke
            </Label>
            <Input
              id={`cta-href-${slot.slotId}`}
              data-testid={`input-cta-href-${slot.slotId}`}
              value={draft.ctaHref}
              maxLength={500}
              onChange={(e) => setDraft((d) => ({ ...d, ctaHref: e.target.value }))}
            />
          </div>
        </div>
      </div>

      {error && (
        <p className="text-[12px] text-red-600 mt-2" data-testid={`text-error-${slot.slotId}`}>
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 mt-3">
        <Button
          type="button"
          size="sm"
          onClick={save}
          disabled={!dirty || saving}
          data-testid={`button-save-${slot.slotId}`}
        >
          {saving ? t("designSlotInnhold:lagrer") : t("designSlotInnhold:lagre")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={clearOverride}
          disabled={removing || (!slot.configured && !dirty)}
          data-testid={`button-clear-${slot.slotId}`}
        >
          {removing ? "Fjerner …" : "Tilbakestill"}
        </Button>
        {slot.updatedAt && (
          <span className="text-[11px] text-stone-400 ml-auto">
            Sist endret {new Date(slot.updatedAt).toLocaleString("nb-NO")}
          </span>
        )}
      </div>
    </div>
  );
}

export default DesignSlotInnhold;
