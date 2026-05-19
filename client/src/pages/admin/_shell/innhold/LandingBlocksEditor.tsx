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

import { useEffect, useMemo, useRef, useState } from "react";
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
import {
  parseMarkdown,
  type BlockNode as MarkdownBlockNode,
  type InlineNode as MarkdownInlineNode,
} from "../../../../../../packages/storefront-sdk/src/markdown";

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
  { key: "anonymous", label: "Standard", helper: "Vises til alle nye / utlogga besøkende. Påkrevd." },
  { key: "returning", label: "Returnerende", helper: "Vises til kunder som har handlet før. Tom = bruk Standard." },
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
  | "markdown"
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
      { key: "cycleText", label: "Syklus-tekst", kind: "text", placeholder: "hver måned" },
      { key: "ctaLabel", label: "CTA-tekst", kind: "text", placeholder: "Bestill nå" },
      { key: "ctaHref", label: "CTA-lenke", kind: "text", placeholder: "/bestill" },
      { key: "terms", label: "Vilkår (liten skrift)", kind: "textarea" },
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
    description: "Sitat-kort fra kunder",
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
    label: "Ofte stilte spørsmål",
    description: "Spørsmål og svar i utfellbare bokser",
    fields: [
      { key: "heading", label: "Overskrift", kind: "text" },
      {
        key: "items",
        label: "Spørsmål",
        kind: "items",
        itemAddLabel: "+ Nytt spørsmål",
        itemFields: [
          { key: "question", label: "Spørsmål", kind: "text" },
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
      { key: "body", label: "Brødtekst", kind: "textarea" },
      { key: "ctaLabel", label: "Knapp-tekst", kind: "text", placeholder: "Bestill nå" },
      { key: "ctaHref", label: "Knapp-lenke", kind: "text", placeholder: "/bestill" },
    ],
  },
  {
    kind: "richtext",
    label: "Tekst",
    description: "Overskrift + Markdown-brødtekst",
    fields: [
      { key: "heading", label: "Overskrift", kind: "text" },
      {
        key: "body",
        label: "Brødtekst (Markdown)",
        kind: "markdown",
        hint: "Markdown: # H2, ## H3, **fet**, *kursiv*, `kode`, [tekst](url), - liste, 1. nummerert. Tom linje = nytt avsnitt.",
      },
    ],
  },
  {
    kind: "image",
    label: "Bilde",
    description: "Et bilde på tvers av siden",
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

export function LandingBlocksEditor({ campaignId, slug }: { campaignId: string; slug?: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const blocksQ = useQuery<{ blocks: LandingBlock[] }>({
    queryKey: ["admin", "subscription-campaign-blocks", campaignId],
    queryFn: () => apiRequest(`/api/admin/subscription-campaigns/${campaignId}/blocks`),
  });

  // Task #1270 — Konfig for full-bredde-forhåndsvisning. Henter
  // storefront-URL + kanonisk slug så vi kan iframe-e rett inn på
  // `<storefront>/landing/<slug>?preview=draft`.
  const previewConfigQ = useQuery<{ slug: string; storefrontUrl: string | null }>({
    queryKey: ["admin", "subscription-campaign-preview-config", campaignId],
    queryFn: () => apiRequest(`/api/admin/subscription-campaigns/${campaignId}/preview-config`),
  });

  const [draft, setDraft] = useState<DraftBlock[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Task #1523 — Forhåndsvisning kan veksle mellom Standard / Returnerende /
  // Abonnent for å se hvordan hver variant rendres på siden.
  const [previewSegment, setPreviewSegment] = useState<SegmentKey>("anonymous");
  // Task #1270 — Full-bredde-forhåndsvisning som iframe-modal. Åpnes
  // bare når admin klikker "Åpne forhåndsvisning".
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false);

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

  // Task #1251 — Generer en signert utkast-preview-lenke som admin kan
  // dele med kolleger/kunder før publisering. Tokenet bærer et snapshot
  // av den ULAGREDE draft-tilstanden, så lenken viser eksakt det admin
  // ser i editoren — uten å publisere først.
  const [previewLink, setPreviewLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const previewMutation = useMutation({
    mutationFn: async () =>
      apiRequest<{ url: string; path: string; token: string; expiresAt: string; ttlSeconds: number }>(
        `/api/admin/subscription-campaigns/${campaignId}/preview-token`,
        { method: "POST", body: JSON.stringify({ blocks: stripDraft(draft) }) },
      ),
    onSuccess: async (data) => {
      setPreviewLink({ url: data.url, expiresAt: data.expiresAt });
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(data.url);
          toast({ title: "Forhåndsvisnings-lenke kopiert", description: `Utløper ${new Date(data.expiresAt).toLocaleString("nb-NO")}` });
          return;
        }
      } catch {
        // Ignorer clipboard-feil — vi viser lenken i UI uansett.
      }
      toast({ title: "Forhåndsvisnings-lenke generert", description: `Utløper ${new Date(data.expiresAt).toLocaleString("nb-NO")}` });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke generere forhåndsvisning",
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
            {"Bygg landingssiden visuelt. Dra blokker for å omrokere. Tom liste = auto-bygd hero fra kampanjen."}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && <span className="text-[11px] text-amber-600" data-testid="text-blocks-dirty">Ulagrede endringer</span>}
          <button
            type="button"
            className="text-xs border border-slate-200 rounded-md px-3 py-1 hover:bg-slate-50 disabled:opacity-50"
            onClick={() => setFullPreviewOpen(true)}
            disabled={blocksQ.isLoading || draft.length === 0}
            title={draft.length === 0 ? "Legg til minst én blokk for å forhåndsvise" : "Åpne ekte storefront-visning av utkastet i full bredde"}
            data-testid="button-blocks-open-preview"
          >
            {"Åpne forhåndsvisning"}
          </button>
          <button
            type="button"
            className="text-xs border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-md px-3 py-1 disabled:opacity-50"
            onClick={() => previewMutation.mutate()}
            disabled={previewMutation.isPending || blocksQ.isLoading || draft.length === 0}
            data-testid="button-blocks-share-preview"
            title="Generer en signert lenke som rendrer ulagrede blokker"
          >
            {previewMutation.isPending ? "Genererer…" : "Del forhåndsvisning"}
          </button>
          <button
            type="button"
            className="text-xs bg-slate-800 text-white rounded-md px-3 py-1 disabled:opacity-50"
            onClick={() => save.mutate()}
            disabled={save.isPending || blocksQ.isLoading || !dirty}
            data-testid="button-blocks-save"
          >
            {save.isPending ? "Lagrer…" : "Lagre blokker"}
          </button>
        </div>
      </div>

      {fullPreviewOpen && (
        <FullWidthPreviewModal
          slug={previewConfigQ.data?.slug ?? slug ?? ""}
          storefrontUrl={previewConfigQ.data?.storefrontUrl ?? null}
          blocks={stripDraft(draft)}
          onClose={() => setFullPreviewOpen(false)}
        />
      )}

      {previewLink && (
        <div
          className="mb-3 border border-violet-200 bg-violet-50 rounded-md px-3 py-2 flex items-center gap-2"
          data-testid="banner-preview-link"
        >
          <div className="text-[11px] text-violet-900 flex-1 min-w-0">
            <div className="font-semibold">Forhåndsvisnings-lenke (utløper {new Date(previewLink.expiresAt).toLocaleString("nb-NO")})</div>
            <a
              href={previewLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-violet-700 underline truncate"
              data-testid="link-preview-url"
            >
              {previewLink.url}
            </a>
          </div>
          <button
            type="button"
            className="text-[11px] border border-violet-300 text-violet-800 hover:bg-violet-100 rounded px-2 py-0.5"
            onClick={() => {
              if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(previewLink.url).then(() => toast({ title: "Lenke kopiert" }));
              }
            }}
            data-testid="button-preview-copy"
          >
            Kopier
          </button>
          <button
            type="button"
            className="text-[11px] text-violet-700 hover:text-violet-900 px-2"
            onClick={() => setPreviewLink(null)}
            aria-label="Lukk"
            data-testid="button-preview-dismiss"
          >
            ×
          </button>
        </div>
      )}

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
                {"Ingen blokker enda. Legg til en for å bygge siden."}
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
                <div className="text-[11px] uppercase tracking-wide text-slate-500">{"Forhåndsvisning"}</div>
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
          aria-label={"Dra for å flytte"}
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
          {"Slett"}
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
                {"Tøm overstyring"}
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
  if (field.kind === "markdown") {
    return <MarkdownFieldEditor field={field} value={asString(value)} onChange={onChange} />;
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
                <button type="button" className="text-[11px] text-rose-600 hover:bg-rose-50 px-1.5 rounded" onClick={() => removeAt(idx)} data-testid={`button-item-remove-${field.key}-${idx}`}>{"Slett"}</button>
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

// Task #1207 — Split-view Markdown-editor for richtext-blokker.
// Bruker samme parser som storefront-fronten (`parseMarkdown` fra
// `@matrixcore/storefront-sdk`) slik at admin ser nøyaktig hva som
// rendres i produksjon. Vi bruker ALDRI `dangerouslySetInnerHTML` —
// AST-en mappes til JSX, så preview er XSS-sikker by construction.
function MarkdownFieldEditor({
  field,
  value,
  onChange,
}: {
  field: FieldSpec;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div data-testid={`markdown-editor-${field.key}`}>
      <div className="text-[11px] text-slate-500 mb-1">{field.label}</div>
      <div className="grid grid-cols-2 gap-2">
        <textarea
          rows={8}
          className="form-input font-mono text-xs"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder ?? "# Overskrift\n\nSkriv **Markdown** her…"}
          data-testid={`input-block-field-${field.key}`}
          spellCheck={false}
        />
        <div
          className="border border-slate-200 rounded bg-slate-50/40 px-2 py-1.5 overflow-y-auto max-h-[220px] prose prose-sm max-w-none"
          data-testid={`preview-markdown-${field.key}`}
        >
          {value.trim() ? (
            <MarkdownPreview source={value} testIdPrefix={`md-${field.key}`} />
          ) : (
            <div className="text-[11px] text-slate-400 italic">Forhåndsvisning vises her</div>
          )}
        </div>
      </div>
      {field.hint && <div className="text-[10px] text-slate-400 mt-1">{field.hint}</div>}
    </div>
  );
}

// Mini-renderer som speiler `RichtextMarkdown.tsx` i storefront-fronten.
// Samme AST-typer fra SDK-en betyr at hvis fronten kan rendre det, kan
// preview-en det også. Tailwind `prose`-klassene gir ok typografi uten
// at vi kopierer storefront-stilene inn i admin.
function MarkdownPreview({ source, testIdPrefix }: { source: string; testIdPrefix: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return (
    <>
      {blocks.map((block, i) => (
        <MarkdownBlockView key={i} block={block} testId={`${testIdPrefix}-${i}`} />
      ))}
    </>
  );
}

function MarkdownBlockView({ block, testId }: { block: MarkdownBlockNode; testId: string }) {
  switch (block.type) {
    case "heading": {
      const inline = <MarkdownInline nodes={block.children} />;
      if (block.level === 2) return <h2 data-testid={testId}>{inline}</h2>;
      if (block.level === 3) return <h3 data-testid={testId}>{inline}</h3>;
      return <h4 data-testid={testId}>{inline}</h4>;
    }
    case "paragraph":
      return (
        <p data-testid={testId}>
          <MarkdownInline nodes={block.children} />
        </p>
      );
    case "ul":
      return (
        <ul data-testid={testId}>
          {block.items.map((item, i) => (
            <li key={i}>
              <MarkdownInline nodes={item} />
            </li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol data-testid={testId}>
          {block.items.map((item, i) => (
            <li key={i}>
              <MarkdownInline nodes={item} />
            </li>
          ))}
        </ol>
      );
  }
}

function MarkdownInline({ nodes }: { nodes: MarkdownInlineNode[] }) {
  return (
    <>
      {nodes.map((node, i) => (
        <MarkdownInlineNodeView key={i} node={node} />
      ))}
    </>
  );
}

function MarkdownInlineNodeView({ node }: { node: MarkdownInlineNode }) {
  switch (node.type) {
    case "text":
      return <>{node.value}</>;
    case "bold":
      return (
        <strong>
          <MarkdownInline nodes={node.children} />
        </strong>
      );
    case "italic":
      return (
        <em>
          <MarkdownInline nodes={node.children} />
        </em>
      );
    case "code":
      return <code>{node.value}</code>;
    case "link": {
      const isAbsolute = /^(https?:|mailto:|tel:)/i.test(node.href);
      const isHttp = /^https?:/i.test(node.href);
      return (
        <a
          href={node.href}
          {...(isAbsolute && isHttp ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          onClick={(e) => e.preventDefault()}
        >
          <MarkdownInline nodes={node.children} />
        </a>
      );
    }
  }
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
          <button className="mt-2 text-xs bg-slate-900 text-white rounded px-3 py-1.5">{asString(p.ctaLabel) || "Bestill nå"}</button>
        </section>
      );
    }
    case "richtext": {
      const heading = asString(p.heading);
      const body = asString(p.body);
      return (
        <section className="mb-3 pb-3 border-b border-slate-100" data-testid={`preview-block-richtext-${index}`}>
          {heading && <h2 className="text-sm font-semibold text-slate-800 mb-1">{heading}</h2>}
          {body && (
            <div className="prose prose-sm max-w-none text-xs text-slate-600">
              <MarkdownPreview source={body} testIdPrefix={`preview-md-${index}`} />
            </div>
          )}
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

// ---------------- Task #1270 — Full-bredde-forhåndsvisning -----------------
//
// Modal som åpner `<storefrontUrl>/landing/<slug>?preview=draft` i en
// iframe og sender ulagrede blokker via postMessage. Bruker samme
// renderer som produksjon (`LandingBlocks` i storefront-koden), så det
// er ingen drift mellom denne forhåndsvisningen og virkelig side. Hvis
// `STOREFRONT_PUBLIC_URL` ikke er satt server-side faller vi tilbake til
// relativ URL (samme origin) — fungerer for lokal utvikling.

function FullWidthPreviewModal({
  slug,
  storefrontUrl,
  blocks,
  onClose,
}: {
  slug: string;
  storefrontUrl: string | null;
  blocks: LandingBlock[];
  onClose: () => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeUrl = useMemo(() => {
    if (!slug) return null;
    const base = (storefrontUrl ?? "").trim().replace(/\/$/, "");
    const path = `/landing/${encodeURIComponent(slug)}?preview=draft&t=${Date.now()}`;
    return base ? `${base}${path}` : path;
  }, [slug, storefrontUrl]);

  // Origin vi forventer at storefront-iframen sender meldinger fra. Hvis
  // STOREFRONT_PUBLIC_URL ikke er satt og iframen kjører på samme origin
  // som admin, faller vi tilbake til `window.location.origin`.
  const targetOrigin = useMemo(() => {
    try {
      if (storefrontUrl && storefrontUrl.trim()) return new URL(storefrontUrl).origin;
    } catch {
      /* fallthrough */
    }
    if (typeof window !== "undefined") return window.location.origin;
    return "*";
  }, [storefrontUrl]);

  // Bygg en LandingPage-payload som matcher storefront-kontrakten.
  const previewPage = useMemo(() => ({
    slug,
    title: slug,
    blocks: blocks.map((b) => ({
      kind: b.kind,
      props: (b.props ?? {}) as Record<string, unknown>,
      styling: (b.styling ?? undefined) as Record<string, unknown> | undefined,
      propsBySegment: b.propsBySegment
        ? {
            returning: b.propsBySegment.returning ?? null,
            subscriber: b.propsBySegment.subscriber ?? null,
          }
        : undefined,
    })),
    seo: { metaTitle: null, metaDescription: null, ogImage: null },
  }), [blocks, slug]);

  // Send payload til iframen så snart den signaliserer at den er klar
  // (eller på `onLoad` som fallback). Vi sender bare til iframens egen
  // contentWindow og bruker forventet target-origin slik at meldingen
  // ikke leveres til en annen side hvis iframen har navigert bort.
  function send(target: Window | null) {
    if (!target) return;
    try {
      target.postMessage({ type: "rt-landing-preview-payload", page: previewPage }, targetOrigin);
    } catch {
      /* cross-origin iframen kan kaste — postMessage gjør jobben uansett */
    }
  }

  useEffect(() => {
    function onMessage(ev: MessageEvent) {
      // Ignorer meldinger som ikke kommer fra iframen vi viser, og fra
      // origin-er vi ikke forventer (når vi har en konkret storefront-URL).
      const iframeWin = iframeRef.current?.contentWindow ?? null;
      if (iframeWin && ev.source !== iframeWin) return;
      if (targetOrigin !== "*" && ev.origin !== targetOrigin) return;
      const data = ev.data as { type?: unknown } | null;
      if (!data || data.type !== "rt-landing-preview-ready") return;
      send(ev.source as Window | null);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [previewPage, targetOrigin]);

  // Lukk på Escape.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/70 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Full-bredde forhåndsvisning av landingssiden"
      data-testid="modal-blocks-full-preview"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-2 bg-white border-b border-slate-200">
        <div className="flex flex-col">
          <div className="text-sm font-semibold text-slate-800">Forhåndsvisning av utkast</div>
          <div className="text-[11px] text-slate-500" data-testid="text-preview-url">
            {iframeUrl ?? "Mangler slug — kan ikke forhåndsvise."}
            {!storefrontUrl && iframeUrl && (
              <span className="ml-2 text-amber-600">{"(STOREFRONT_PUBLIC_URL ikke satt — viser via samme origin)"}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {iframeUrl && (
            <a
              href={iframeUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="text-xs border border-slate-200 rounded-md px-3 py-1 hover:bg-slate-50"
              data-testid="link-preview-open-tab"
            >
              {"Åpne i ny fane"}
            </a>
          )}
          <button
            type="button"
            className="text-xs bg-slate-800 text-white rounded-md px-3 py-1"
            onClick={onClose}
            data-testid="button-preview-close"
          >
            {"Lukk"}
          </button>
        </div>
      </div>
      <div className="flex-1 bg-white">
        {iframeUrl ? (
          <iframe
            key={iframeUrl}
            ref={iframeRef}
            src={iframeUrl}
            title="Forhåndsvisning"
            className="w-full h-full border-0"
            onLoad={(e) => send((e.currentTarget as HTMLIFrameElement).contentWindow)}
            data-testid="iframe-preview-landing"
          />
        ) : (
          <div className="p-6 text-sm text-slate-500" data-testid="text-preview-no-slug">
            {"Mangler slug — kan ikke åpne forhåndsvisning."}
          </div>
        )}
      </div>
    </div>
  );
}
