// Task #1053 — Visuell editor for landings-blokker.
//
// Erstatter den gamle JSON-tekstboksen i `Abokampanjer.tsx` med en
// brukervennlig editor som markedsføringsteamet kan bruke uten å
// kjenne JSON-formatet:
//
//   * Drag-and-drop (via @dnd-kit) for å omrokere blokker
//   * Per-blokk skjema som matcher feltene `LandingBlocks.tsx` leser
//   * Knapp for å legge til ny blokk (åpner kind-meny)
//   * Slett-knapp per blokk
//   * Live-forhåndsvisning av hele siden mens admin redigerer
//   * Bilde-/video-opplastinger via eksisterende ObjectUploader
//
// Dataformatet (kind + props + valgfri styling/position) er det samme
// som backend (`blocksReplaceSchema` i `subscription-campaigns.ts`)
// forventer, så endepunktet er uendret.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { UppyFile } from "@uppy/core";
import { ObjectUploader } from "@/components/ObjectUploader";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
// ---------------- Types -----------------

type Props = Record<string, unknown>;

export interface LandingBlock {
  kind: string;
  position?: number;
  props?: Props | null;
  styling?: Props | null;
  // Task #1523 — Per-segment overstyring (returning/subscriber). Tomme
  // segment-objekter lagres som fravær av override (null) av backend.
  propsBySegment?: {
    returning?: Props | null;
    subscriber?: Props | null;
  } | null;
}

// Task #1523 — Tre faner: Standard (anonymous) er base-`props`,
// Returnerende/Abonnent er overlays i `propsBySegment` som faller
// tilbake til Standard hvis tomme.
type SegmentKey = "anonymous" | "returning" | "subscriber";

const SEGMENT_TABS: Array<{ key: SegmentKey; label: string; helper: string }> = [
  { key: "anonymous", label: "Standard", helper: t("landingBlocksEditor:visesTilAlleNyeUtlogga") },
  { key: "returning", label: "Returnerende", helper: t("landingBlocksEditor:visesTilKunderSomHar") },
  { key: "subscriber", label: "Abonnent", helper: "Vises til aktive abonnenter. Tom = bruk Standard." },
];

interface DraftBlock extends LandingBlock {
  // Stabil lokal id slik at dnd-kit kan tracke rader uavhengig av
  // server-id (nye blokker har ingen DB-id enda).
  _key: string;
  props: Props;
  propsBySegment: {
    returning: Props;
    subscriber: Props;
  };
}

// ---------------- Block-skjema definisjoner -----------------
//
// Hver kind beskriver feltene admin skal kunne redigere. Det gjør at
// vi kan legge til nye kinds ved å bare utvide tabellen under, uten
// å skrive nye komponenter.

type FieldKind =
  | "text"
  | "textarea"
  | "url"
  | "image"
  | "items";

interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
  hint?: string;
  // For "items": felter på hvert delobjekt
  itemFields?: { key: string; label: string; kind: "text" | "textarea" }[];
  // For "items": label for "+ legg til"
  itemAddLabel?: string;
}

interface BlockSpec {
  kind: string;
  label: string;
  description: string;
  fields: FieldSpec[];
}

const BLOCK_SPECS: BlockSpec[] = [
  {
    kind: "hero",
    label: "Hero",
    description: "Stor topp-blokk med tittel, undertittel og CTA",
    fields: [
      { key: "title", label: "Tittel", kind: "text", placeholder: "Bli abonnent i dag" },
      { key: "subtitle", label: "Undertittel", kind: "text" },
      { key: "priceText", label: "Pris-tekst", kind: "text", placeholder: "299 kr" },
      { key: "cycleText", label: "Syklus-tekst", kind: "text", placeholder: t("landingBlocksEditor:hverMaaned") },
      { key: "ctaLabel", label: "CTA-tekst", kind: "text", placeholder: t("landingBlocksEditor:bestillNaa") },
      { key: "ctaHref", label: "CTA-lenke", kind: "text", placeholder: "/bestill" },
      { key: "terms", label: t("landingBlocksEditor:vilkaarLitenSkrift"), kind: "textarea" },
    ],
  },
  {
    kind: "features",
    label: "Funksjoner",
    description: "Grid med funksjoner / fordeler",
    fields: [
      { key: "heading", label: "Overskrift", kind: "text" },
      {
        key: "items",
        label: "Funksjoner",
        kind: "items",
        itemAddLabel: "+ Ny funksjon",
        itemFields: [
          { key: "title", label: "Tittel", kind: "text" },
          { key: "body", label: "Beskrivelse", kind: "textarea" },
        ],
      },
    ],
  },
  {
    kind: "testimonials",
    label: "Anmeldelser",
    description: t("landingBlocksEditor:sitatKortFraKunder"),
    fields: [
      { key: "heading", label: "Overskrift", kind: "text" },
      {
        key: "items",
        label: "Anmeldelser",
        kind: "items",
        itemAddLabel: "+ Ny anmeldelse",
        itemFields: [
          { key: "quote", label: "Sitat", kind: "textarea" },
          { key: "author", label: "Forfatter", kind: "text" },
        ],
      },
    ],
  },
  {
    kind: "faq",
    label: t("landingBlocksEditor:ofteStilteSpoersmaal"),
    description: t("landingBlocksEditor:spoersmaalOgSvarIUtfellbare"),
    fields: [
      { key: "heading", label: "Overskrift", kind: "text" },
      {
        key: "items",
        label: t("landingBlocksEditor:spoersmaal"),
        kind: "items",
        itemAddLabel: t("landingBlocksEditor:nyttSpoersmaal"),
        itemFields: [
          { key: "question", label: t("landingBlocksEditor:spoersmaal"), kind: "text" },
          { key: "answer", label: "Svar", kind: "textarea" },
        ],
      },
    ],
  },
  {
    kind: "cta",
    label: "Call-to-action",
    description: "Sentrert blokk med knapp",
    fields: [
      { key: "heading", label: "Overskrift", kind: "text" },
      { key: "body", label: t("landingBlocksEditor:broedtekst"), kind: "textarea" },
      { key: "ctaLabel", label: "Knapp-tekst", kind: "text", placeholder: t("landingBlocksEditor:bestillNaa") },
      { key: "ctaHref", label: "Knapp-lenke", kind: "text", placeholder: "/bestill" },
    ],
  },
  {
    kind: "richtext",
    label: "Tekst",
    description: "Overskrift + en eller flere paragrafer",
    fields: [
      { key: "heading", label: "Overskrift", kind: "text" },
      { key: "body", label: t("landingBlocksEditor:broedtekst"), kind: "textarea", hint: t("landingBlocksEditor:brukTommeLinjerForAa") },
    ],
  },
  {
    kind: "image",
    label: "Bilde",
    description: t("landingBlocksEditor:etBildePaaTversAv"),
    fields: [
      { key: "url", label: "Bilde", kind: "image" },
      { key: "alt", label: "Alt-tekst", kind: "text", hint: "Beskriv bildet for skjermlesere" },
      { key: "caption", label: "Bildetekst", kind: "text" },
    ],
  },
  {
    kind: "video",
    label: "Video",
    description: "En video-fil",
    fields: [
      { key: "url", label: "Video", kind: "image" },
      { key: "caption", label: "Bildetekst", kind: "text" },
    ],
  },
];

const SPEC_BY_KIND = Object.fromEntries(BLOCK_SPECS.map((s) => [s.kind, s])) as Record<string, BlockSpec>;

// ---------------- Helpers -----------------

let keySeq = 0;
function makeKey(): string {
  keySeq += 1;
  return `b${Date.now().toString(36)}-${keySeq}`;
}

function withKeys(blocks: LandingBlock[]): DraftBlock[] {
  return blocks.map((b) => ({
    _key: makeKey(),
    kind: b.kind,
    position: b.position,
    styling: b.styling ?? null,
    props: (b.props ?? {}) as Props,
    propsBySegment: {
      returning: (b.propsBySegment?.returning ?? {}) as Props,
      subscriber: (b.propsBySegment?.subscriber ?? {}) as Props,
    },
  }));
}

// Task #1523 — Et overlay regnes som "ikke satt" hvis ingen av nøklene
// har en ikke-tom verdi. Da skal vi ikke sende det til backend (samme
// regel som sections-editoren i LandingsBygger).
function isOverlayEmpty(props: Props): boolean {
  for (const v of Object.values(props)) {
    if (typeof v === "string") {
      if (v.trim().length > 0) return false;
    } else if (Array.isArray(v)) {
      if (v.length > 0) return false;
    } else if (v != null && typeof v === "object") {
      if (Object.keys(v as Record<string, unknown>).length > 0) return false;
    } else if (v != null) {
      return false;
    }
  }
  return true;
}

function emptyPropsFor(kind: string): Props {
  const spec = SPEC_BY_KIND[kind];
  if (!spec) return {};
  const props: Props = {};
  for (const f of spec.fields) {
    if (f.kind === "items") props[f.key] = [];
  }
  return props;
}

function stripDraft(blocks: DraftBlock[]): LandingBlock[] {
  return blocks.map((b, i) => {
    const returning = isOverlayEmpty(b.propsBySegment.returning) ? null : b.propsBySegment.returning;
    const subscriber = isOverlayEmpty(b.propsBySegment.subscriber) ? null : b.propsBySegment.subscriber;
    const propsBySegment = returning || subscriber ? { returning, subscriber } : null;
    return {
      kind: b.kind,
      position: i,
      props: b.props,
      styling: b.styling ?? null,
      propsBySegment,
    };
  });
}

// Strenger som rendres trygt — ingen rå-HTML.
function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function asArray(v: unknown): Props[] {
  return Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) as Props[] : [];
}

// ---------------- Hovedkomponent -----------------

export function LandingBlocksEditor({ campaignId }: { campaignId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const blocksQ = useQuery<{ blocks: LandingBlock[] }>({
    queryKey: ["admin", "subscription-campaign-blocks", campaignId],
    queryFn: () => apiRequest(`/api/admin/subscription-campaigns/${campaignId}/blocks`),
  });

  const [draft, setDraft] = useState<DraftBlock[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Task #1523 — Forhåndsvisning kan veksle mellom Standard / Returnerende /
  // Abonnent for å se hvordan hver variant rendres på siden.
  const [previewSegment, setPreviewSegment] = useState<SegmentKey>("anonymous");

  // Synk fra server første gang og når vi reload-er listen.
  useEffect(() => {
    if (blocksQ.data) {
      const next = withKeys(blocksQ.data.blocks);
      setDraft(next);
      setOpenKey(next[0]?._key ?? null);
      setDirty(false);
    }
  }, [blocksQ.data]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const save = useMutation({
    mutationFn: async () =>
      apiRequest<{ blocks: LandingBlock[] }>(
        `/api/admin/subscription-campaigns/${campaignId}/blocks`,
        { method: "PUT", body: JSON.stringify({ blocks: stripDraft(draft) }) },
      ),
    onSuccess: () => {
      toast({ title: "Landings-blokker lagret" });
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "subscription-campaign-blocks", campaignId] });
    },
    onError: (err) => {
      toast({
        title: "Lagring av blokker feilet",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  function update(key: string, mut: (b: DraftBlock) => DraftBlock) {
    setDraft((cur) => cur.map((b) => (b._key === key ? mut(b) : b)));
    setDirty(true);
  }

  function remove(key: string) {
    setDraft((cur) => cur.filter((b) => b._key !== key));
    setDirty(true);
    if (openKey === key) setOpenKey(null);
  }

  function addBlock(kind: string) {
    const fresh: DraftBlock = {
      _key: makeKey(),
      kind,
      props: emptyPropsFor(kind),
      styling: null,
      propsBySegment: { returning: {}, subscriber: {} },
    };
    setDraft((cur) => [...cur, fresh]);
    setOpenKey(fresh._key);
    setPicker(false);
    setDirty(true);
  }

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setDraft((cur) => {
      const oldIdx = cur.findIndex((b) => b._key === active.id);
      const newIdx = cur.findIndex((b) => b._key === over.id);
      if (oldIdx < 0 || newIdx < 0) return cur;
      return arrayMove(cur, oldIdx, newIdx);
    });
    setDirty(true);
  }

  return (
    <div className="mt-5 border-t border-slate-100 pt-4" data-testid="section-landing-blocks">
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="text-sm font-semibold text-slate-800">Landings-blokker</div>
          <div className="text-[11px] text-slate-500">
            {t("landingBlocksEditor:byggLandingssiden")}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && <span className="text-[11px] text-amber-600" data-testid="text-blocks-dirty">Ulagrede endringer</span>}
          <button
            type="button"
            className="text-xs bg-slate-800 text-white rounded-md px-3 py-1 disabled:opacity-50"
            onClick={() => save.mutate()}
            disabled={save.isPending || blocksQ.isLoading || !dirty}
            data-testid="button-blocks-save"
          >
            {save.isPending ? t("landingBlocksEditor:lagrer") : t("landingBlocksEditor:lagreBlokker")}
          </button>
        </div>
      </div>

      {blocksQ.isLoading ? (
        <div className="text-xs text-slate-500" data-testid="status-blocks-loading">Laster blokker…</div>
      ) : (
        <div className="grid grid-cols-12 gap-3">
          {/* Editor-kolonne */}
          <div className="col-span-7">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={draft.map((b) => b._key)} strategy={verticalListSortingStrategy}>
                <ul className="space-y-2" data-testid="list-blocks">
                  {draft.map((block) => (
                    <BlockRow
                      key={block._key}
                      block={block}
                      open={openKey === block._key}
                      onToggle={() => setOpenKey(openKey === block._key ? null : block._key)}
                      onChange={(mut) => update(block._key, mut)}
                      onRemove={() => remove(block._key)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>

            {draft.length === 0 && (
              <div className="text-xs text-slate-500 px-3 py-6 border border-dashed border-slate-200 rounded text-center" data-testid="text-no-blocks">
                {t("landingBlocksEditor:ingenBlokkerEndaLeggTil")}
              </div>
            )}

            <div className="mt-3 relative">
              <button
                type="button"
                className="text-xs border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
                onClick={() => setPicker((v) => !v)}
                data-testid="button-blocks-add"
              >
                + Legg til blokk
              </button>
              {picker && (
                <div className="absolute z-10 mt-1 w-72 bg-white border border-slate-200 rounded-md shadow-lg p-1" data-testid="menu-block-kinds">
                  {BLOCK_SPECS.map((s) => (
                    <button
                      key={s.kind}
                      type="button"
                      className="w-full text-left px-2 py-1.5 hover:bg-slate-50 rounded"
                      onClick={() => addBlock(s.kind)}
                      data-testid={`button-add-block-${s.kind}`}
                    >
                      <div className="text-sm text-slate-800">{s.label}</div>
                      <div className="text-[11px] text-slate-500">{s.description}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Forhåndsvisning */}
          <div className="col-span-5">
            <div className="sticky top-2">
              <div className="flex items-center justify-between mb-1">
                <div className="text-[11px] uppercase tracking-wide text-slate-500">{t("landingBlocksEditor:forhaandsvisning")}</div>
                <div className="flex gap-1 border border-slate-200 rounded p-0.5 bg-slate-50" role="tablist" data-testid="tabs-preview-segment">
                  {SEGMENT_TABS.map((t) => {
                    const isActive = previewSegment === t.key;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setPreviewSegment(t.key)}
                        className={`text-[10px] font-medium rounded px-2 py-0.5 transition ${
                          isActive ? "bg-white text-violet-700 shadow-sm" : "text-slate-600 hover:text-slate-800"
                        }`}
                        data-testid={`tab-preview-segment-${t.key}`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div
                className="border border-slate-200 rounded-md bg-white p-3 max-h-[600px] overflow-y-auto"
                data-testid="preview-landing"
              >
                {draft.length === 0 ? (
                  <div className="text-xs text-slate-400 text-center py-8">Tom side</div>
                ) : (
                  draft.map((b, i) => <PreviewBlock key={b._key} block={b} index={i} segment={previewSegment} />)
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Block-rad (drag-handle + skjema) -----------------

function BlockRow({
  block,
  open,
  onToggle,
  onChange,
  onRemove,
}: {
  block: DraftBlock;
  open: boolean;
  onToggle: () => void;
  onChange: (mut: (b: DraftBlock) => DraftBlock) => void;
  onRemove: () => void;
}) {
  const sortable = useSortable({ id: block._key });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition,
    opacity: sortable.isDragging ? 0.6 : 1,
  };
  const spec = SPEC_BY_KIND[block.kind];
  // Task #1523 — Per-blokk segment-tab. Default Standard (anonymous).
  const [segment, setSegment] = useState<SegmentKey>("anonymous");

  const segmentTab = SEGMENT_TABS.find((t) => t.key === segment)!;
  const overlay: Props | null = segment === "anonymous" ? null : block.propsBySegment[segment];
  const overlayEmpty = overlay ? isOverlayEmpty(overlay) : true;

  function readValue(key: string): unknown {
    if (segment === "anonymous") return block.props[key];
    const overlayVal = block.propsBySegment[segment][key];
    // For overlays viser vi bare den faktiske override-verdien — base
    // (Standard) brukes som placeholder så admin ser fall-back.
    return overlayVal;
  }

  function writeValue(key: string, v: unknown) {
    if (segment === "anonymous") {
      onChange((b) => ({ ...b, props: { ...b.props, [key]: v } }));
    } else {
      const seg = segment;
      onChange((b) => ({
        ...b,
        propsBySegment: {
          ...b.propsBySegment,
          [seg]: { ...b.propsBySegment[seg], [key]: v },
        },
      }));
    }
  }

  function clearOverlay() {
    if (segment === "anonymous") return;
    const seg = segment;
    onChange((b) => ({
      ...b,
      propsBySegment: { ...b.propsBySegment, [seg]: {} },
    }));
  }

  return (
    <li
      ref={sortable.setNodeRef}
      style={style}
      className="border border-slate-200 rounded-md bg-white"
      data-testid={`block-row-${block.kind}-${block._key}`}
    >
      <div className="flex items-center gap-2 px-2 py-2">
        <button
          type="button"
          {...sortable.attributes}
          {...sortable.listeners}
          className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 px-1"
          aria-label={t("landingBlocksEditor:draForAaFlytte")}
          data-testid={`handle-block-${block._key}`}
        >
          ⋮⋮
        </button>
        <button
          type="button"
          className="flex-1 text-left text-sm font-medium text-slate-800"
          onClick={onToggle}
          data-testid={`toggle-block-${block._key}`}
        >
          <span className="text-[11px] uppercase tracking-wide text-slate-500 mr-2">{spec?.label ?? block.kind}</span>
          <span className="text-slate-700">{summarizeBlock(block)}</span>
          {(!isOverlayEmpty(block.propsBySegment.returning) || !isOverlayEmpty(block.propsBySegment.subscriber)) && (
            <span
              className="ml-2 text-[10px] uppercase tracking-wide text-violet-700 bg-violet-50 border border-violet-200 rounded px-1.5 py-0.5"
              data-testid={`badge-block-has-segments-${block._key}`}
            >
              Segment-varianter
            </span>
          )}
        </button>
        <button
          type="button"
          className="text-xs text-rose-600 hover:bg-rose-50 px-2 py-0.5 rounded"
          onClick={onRemove}
          data-testid={`button-remove-block-${block._key}`}
        >
          {t("landingBlocksEditor:slett")}
        </button>
      </div>
      {open && spec && (
        <div className="border-t border-slate-100 px-3 py-3 space-y-2">
          <div className="flex gap-1 border border-slate-200 rounded p-0.5 bg-slate-50" role="tablist" data-testid={`tabs-block-segment-${block._key}`}>
            {SEGMENT_TABS.map((t) => {
              const isActive = segment === t.key;
              const overlayHasData = t.key !== "anonymous" && !isOverlayEmpty(block.propsBySegment[t.key]);
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSegment(t.key)}
                  className={`flex-1 text-[11px] font-medium rounded px-2 py-1 transition ${
                    isActive ? "bg-white text-violet-700 shadow-sm" : "text-slate-600 hover:text-slate-800"
                  }`}
                  data-testid={`tab-block-segment-${block._key}-${t.key}`}
                >
                  {t.label}
                  {overlayHasData && <span className="ml-1 text-violet-500">●</span>}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span data-testid={`text-segment-helper-${block._key}`}>{segmentTab.helper}</span>
            {segment !== "anonymous" && !overlayEmpty && (
              <button
                type="button"
                className="text-[11px] text-rose-600 hover:bg-rose-50 px-2 py-0.5 rounded"
                onClick={clearOverlay}
                data-testid={`button-clear-segment-${block._key}-${segment}`}
              >
                {t("landingBlocksEditor:toemOverstyring")}
              </button>
            )}
          </div>
          {segment !== "anonymous" && overlayEmpty && (
            <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded px-2 py-1" data-testid={`text-segment-fallback-${block._key}-${segment}`}>
              Ingen overstyring satt — denne segmentet ser Standard-varianten.
            </div>
          )}
          {spec.fields.map((f) => {
            const basePlaceholder =
              segment !== "anonymous" && (f.kind === "text" || f.kind === "textarea")
                ? asString(block.props[f.key]) || f.placeholder
                : f.placeholder;
            return (
              <FieldEditor
                key={f.key}
                field={{ ...f, placeholder: basePlaceholder }}
                value={readValue(f.key)}
                onChange={(v) => writeValue(f.key, v)}
              />
            );
          })}
        </div>
      )}
    </li>
  );
}

function summarizeBlock(block: DraftBlock): string {
  const p = block.props;
  return (
    asString(p.title) ||
    asString(p.heading) ||
    asString(p.ctaLabel) ||
    asString(p.alt) ||
    asString(p.caption) ||
    "—"
  );
}

// ---------------- Felt-editor -----------------

function FieldEditor({
  field,
  value,
  onChange,
}: {
  field: FieldSpec;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  if (field.kind === "items") {
    return <ItemsEditor field={field} items={asArray(value)} onChange={onChange} />;
  }
  if (field.kind === "image") {
    return <ImageFieldEditor field={field} value={asString(value)} onChange={onChange} />;
  }
  const common = {
    value: asString(value),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    className: "form-input",
    placeholder: field.placeholder,
    "data-testid": `input-block-field-${field.key}`,
  };
  return (
    <label className="block">
      <div className="text-[11px] text-slate-500 mb-1">{field.label}</div>
      {field.kind === "textarea" ? (
        <textarea rows={3} {...common} />
      ) : (
        <input type="text" {...common} />
      )}
      {field.hint && <div className="text-[10px] text-slate-400 mt-1">{field.hint}</div>}
    </label>
  );
}

function ItemsEditor({
  field,
  items,
  onChange,
}: {
  field: FieldSpec;
  items: Props[];
  onChange: (v: Props[]) => void;
}) {
  function setItem(idx: number, key: string, v: string) {
    onChange(items.map((it, i) => (i === idx ? { ...it, [key]: v } : it)));
  }
  function add() {
    const fresh: Props = {};
    for (const f of field.itemFields ?? []) fresh[f.key] = "";
    onChange([...items, fresh]);
  }
  function removeAt(idx: number) {
    onChange(items.filter((_, i) => i !== idx));
  }
  function move(idx: number, dir: -1 | 1) {
    const j = idx + dir;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[idx], next[j]] = [next[j], next[idx]];
    onChange(next);
  }
  return (
    <div data-testid={`items-editor-${field.key}`}>
      <div className="text-[11px] text-slate-500 mb-1">{field.label}</div>
      <div className="space-y-2">
        {items.map((it, idx) => (
          <div key={idx} className="border border-slate-200 rounded p-2 bg-slate-50/40">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] uppercase tracking-wide text-slate-500">#{idx + 1}</span>
              <div className="flex items-center gap-1">
                <button type="button" className="text-[11px] text-slate-500 hover:text-slate-800 px-1" onClick={() => move(idx, -1)} disabled={idx === 0} data-testid={`button-item-up-${field.key}-${idx}`}>↑</button>
                <button type="button" className="text-[11px] text-slate-500 hover:text-slate-800 px-1" onClick={() => move(idx, 1)} disabled={idx === items.length - 1} data-testid={`button-item-down-${field.key}-${idx}`}>↓</button>
                <button type="button" className="text-[11px] text-rose-600 hover:bg-rose-50 px-1.5 rounded" onClick={() => removeAt(idx)} data-testid={`button-item-remove-${field.key}-${idx}`}>{t("landingBlocksEditor:slett")}</button>
              </div>
            </div>
            <div className="space-y-1.5">
              {(field.itemFields ?? []).map((sub) => (
                <label key={sub.key} className="block">
                  <div className="text-[10px] text-slate-500 mb-0.5">{sub.label}</div>
                  {sub.kind === "textarea" ? (
                    <textarea
                      rows={2}
                      className="form-input"
                      value={asString(it[sub.key])}
                      onChange={(e) => setItem(idx, sub.key, e.target.value)}
                      data-testid={`input-item-${field.key}-${idx}-${sub.key}`}
                    />
                  ) : (
                    <input
                      type="text"
                      className="form-input"
                      value={asString(it[sub.key])}
                      onChange={(e) => setItem(idx, sub.key, e.target.value)}
                      data-testid={`input-item-${field.key}-${idx}-${sub.key}`}
                    />
                  )}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="mt-2 text-xs border border-dashed border-slate-300 rounded px-2 py-1 hover:bg-slate-50 w-full"
        onClick={add}
        data-testid={`button-item-add-${field.key}`}
      >
        {field.itemAddLabel ?? "+ Legg til"}
      </button>
    </div>
  );
}

function ImageFieldEditor({
  field,
  value,
  onChange,
}: {
  field: FieldSpec;
  value: string;
  onChange: (v: string) => void;
}) {
  const isVideo = field.label.toLowerCase().includes("video");
  // Vi husker objectPath fra signing-svaret slik at vi kan sette
  // riktig applikasjons-bane når Uppy melder "complete" — uten å
  // måtte parse den signerte URL-en (som er sårbar for endringer i
  // signing-format).
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  async function getUploadParameters(
    file: UppyFile<Record<string, unknown>, Record<string, unknown>>,
  ): Promise<{ method: "PUT"; url: string; headers?: Record<string, string> }> {
    const res = await fetch("/api/uploads/request-url", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
    });
    if (!res.ok) throw new Error("Kunne ikke signere opplasting");
    const data = await res.json() as { uploadURL: string; objectPath: string };
    setPendingPath(data.objectPath);
    return {
      method: "PUT",
      url: data.uploadURL,
      headers: { "Content-Type": file.type || "application/octet-stream" },
    };
  }

  return (
    <div>
      <div className="text-[11px] text-slate-500 mb-1">{field.label}</div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          className="form-input flex-1"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={isVideo ? "/objects/uploads/…" : "https://… eller /objects/uploads/…"}
          data-testid={`input-block-field-${field.key}`}
        />
        <ObjectUploader
          maxNumberOfFiles={1}
          maxFileSize={isVideo ? 50 * 1024 * 1024 : 10 * 1024 * 1024}
          onGetUploadParameters={getUploadParameters}
          onComplete={(result) => {
            if (!result.successful || result.successful.length === 0) return;
            // Bruk objectPath fra signing-svaret. Det er den kanoniske
            // applikasjons-banen og endrer seg ikke når signing-formatet
            // endres.
            if (pendingPath) {
              onChange(pendingPath);
              setPendingPath(null);
            }
          }}
          buttonClassName="!text-xs !px-2 !py-1 !bg-slate-100 !text-slate-700 hover:!bg-slate-200"
        >
          Last opp
        </ObjectUploader>
      </div>
      {value && !isVideo && (
        <img
          src={value}
          alt=""
          className="mt-2 max-h-32 rounded border border-slate-200"
          onError={(e) => { (e.currentTarget.style.display = "none"); }}
          data-testid={`img-preview-${field.key}`}
        />
      )}
      {field.hint && <div className="text-[10px] text-slate-400 mt-1">{field.hint}</div>}
    </div>
  );
}

// ---------------- Live-forhåndsvisning -----------------
//
// Vi har tilgjengelig en full renderer i
// `artifacts/storefront-royal-tan/src/components/landing/LandingBlocks.tsx`,
// men den importerer storefront-SDK-typer og er bundlet for et eget
// artifact. Vi speiler en mini-versjon her som matcher samme felter
// slik at forhåndsvisningen alltid stemmer med produksjons-renderen.

function PreviewBlock({ block, index, segment }: { block: DraftBlock; index: number; segment: SegmentKey }) {
  // Task #1523 — Slå sammen base + segment-overlay (kun nøkler som har
  // en ikke-tom verdi i overlay) slik at preview matcher render-tiden.
  const overlay = segment === "anonymous" ? null : block.propsBySegment[segment];
  const p: Props = (() => {
    if (!overlay) return block.props;
    const merged: Props = { ...block.props };
    for (const [k, v] of Object.entries(overlay)) {
      if (typeof v === "string") {
        if (v.trim().length > 0) merged[k] = v;
      } else if (Array.isArray(v)) {
        if (v.length > 0) merged[k] = v;
      } else if (v != null) {
        merged[k] = v;
      }
    }
    return merged;
  })();
  switch (block.kind) {
    case "hero": {
      const title = asString(p.title);
      const subtitle = asString(p.subtitle);
      const priceText = asString(p.priceText);
      const cycleText = asString(p.cycleText);
      const ctaLabel = asString(p.ctaLabel);
      const terms = asString(p.terms);
      return (
        <section className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-hero-${index}`}>
          {title && <h1 className="text-lg font-bold text-slate-900">{title}</h1>}
          {subtitle && <p className="text-sm text-slate-600 mt-1">{subtitle}</p>}
          {(priceText || cycleText) && (
            <p className="text-xs text-slate-500 mt-1">{priceText}{priceText && cycleText ? " · " : ""}{cycleText}</p>
          )}
          {ctaLabel && <button className="mt-2 text-xs bg-slate-900 text-white rounded px-3 py-1.5">{ctaLabel}</button>}
          {terms && <p className="text-[10px] text-slate-400 mt-2">{terms}</p>}
        </section>
      );
    }
    case "features": {
      const items = asArray(p.items);
      return (
        <section className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-features-${index}`}>
          {asString(p.heading) && <h2 className="text-sm font-semibold text-slate-800 mb-2">{asString(p.heading)}</h2>}
          <div className="grid grid-cols-2 gap-2">
            {items.map((it, i) => (
              <div key={i} className="border border-slate-100 rounded p-2 bg-slate-50/40">
                <div className="text-xs font-semibold text-slate-800">{asString(it.title)}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{asString(it.body)}</div>
              </div>
            ))}
          </div>
        </section>
      );
    }
    case "testimonials": {
      const items = asArray(p.items);
      return (
        <section className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-testimonials-${index}`}>
          {asString(p.heading) && <h2 className="text-sm font-semibold text-slate-800 mb-2">{asString(p.heading)}</h2>}
          <div className="space-y-2">
            {items.map((it, i) => (
              <blockquote key={i} className="border border-slate-100 rounded p-2 bg-slate-50/40 text-xs">
                <p className="text-slate-700 italic">"{asString(it.quote)}"</p>
                {asString(it.author) && <footer className="text-slate-500 mt-1">— {asString(it.author)}</footer>}
              </blockquote>
            ))}
          </div>
        </section>
      );
    }
    case "faq": {
      const items = asArray(p.items);
      return (
        <section className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-faq-${index}`}>
          {asString(p.heading) && <h2 className="text-sm font-semibold text-slate-800 mb-2">{asString(p.heading)}</h2>}
          <div className="space-y-1">
            {items.map((it, i) => (
              <details key={i} className="border border-slate-100 rounded px-2 py-1 bg-white">
                <summary className="text-xs font-semibold text-slate-800 cursor-pointer">{asString(it.question)}</summary>
                <p className="text-[11px] text-slate-500 mt-1">{asString(it.answer)}</p>
              </details>
            ))}
          </div>
        </section>
      );
    }
    case "cta": {
      return (
        <section className="mb-3 pb-3 border-b border-slate-100 text-center" data-testid={`preview-block-cta-${index}`}>
          {asString(p.heading) && <h2 className="text-sm font-semibold text-slate-800">{asString(p.heading)}</h2>}
          {asString(p.body) && <p className="text-xs text-slate-500 mt-1">{asString(p.body)}</p>}
          <button className="mt-2 text-xs bg-slate-900 text-white rounded px-3 py-1.5">{asString(p.ctaLabel) || t("landingBlocksEditor:bestillNaa")}</button>
        </section>
      );
    }
    case "richtext": {
      const heading = asString(p.heading);
      const body = asString(p.body);
      const paras = body ? body.split(/\n\s*\n/).filter(Boolean) : [];
      return (
        <section className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-richtext-${index}`}>
          {heading && <h2 className="text-sm font-semibold text-slate-800 mb-1">{heading}</h2>}
          {paras.map((para, i) => (
            <p key={i} className="text-xs text-slate-600 mt-1 whitespace-pre-line">{para}</p>
          ))}
        </section>
      );
    }
    case "image": {
      const url = asString(p.url);
      const caption = asString(p.caption);
      if (!url) return <section className="mb-3 text-[11px] text-slate-400" data-testid={`preview-block-image-${index}`}>(Bilde mangler URL)</section>;
      return (
        <figure className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-image-${index}`}>
          <img src={url} alt={asString(p.alt)} className="w-full rounded border border-slate-200" onError={(e) => { (e.currentTarget.style.display = "none"); }} />
          {caption && <figcaption className="text-[11px] text-slate-500 mt-1">{caption}</figcaption>}
        </figure>
      );
    }
    case "video": {
      const url = asString(p.url);
      const caption = asString(p.caption);
      if (!url) return <section className="mb-3 text-[11px] text-slate-400" data-testid={`preview-block-video-${index}`}>(Video mangler URL)</section>;
      return (
        <figure className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-video-${index}`}>
          <video src={url} controls className="w-full rounded border border-slate-200" />
          {caption && <figcaption className="text-[11px] text-slate-500 mt-1">{caption}</figcaption>}
        </figure>
      );
    }
    default:
      return null;
  }
}
