// Task #898 — Admin-panel for produktbilder med dra-og-slipp.
// Task #948 — Utvidet med upload, sett-primær og slett-knapper.
// Task #960 — Alt-tekst-editoren har en "Foreslå"-knapp som henter et
// AI-utkast (GPT-4o vision) admin kan redigere før lagring.
//
// Henter eksisterende bilder fra `GET /api/admin/products/:id/images`,
// lar admin endre rekkefølgen via @dnd-kit/sortable og lagrer den nye
// rekkefølgen til `PUT /api/admin/products/:id/images/reorder`. I tillegg
// kan admin nå:
//   - Laste opp et nytt bilde via object-storage upload-flyten og POSTe
//     det til `/api/admin/products/:id/images`.
//   - Sette et eksisterende bilde som primært via PUT `…/primary`.
//   - Slette et bilde via DELETE `…/:imageId` (med bekreftelse).
//
// Alle mutasjoner bruker optimistiske oppdateringer og ruller tilbake
// til serverens forrige sannhet ved feil, på samme måte som reorder-
// mutasjonen fra #898.

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useUpload } from "@/hooks/use-upload";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { useTranslation } from "react-i18next";
export interface ImageUsage {
  entityType: "article" | "campaign_page" | "campaign_landing_block";
  entityId: string;
  entityName: string;
  location: string;
  url?: string | null;
}

type UsageDialogState = {
  imageId: string;
  status: "loading" | "ready";
  usages: ImageUsage[];
  // Task #1597 — admin kan velge et erstatningsbilde fra samme produkt
  // som vil overta alle aktive referanser før slettingen utføres.
  replaceWithImageId: string;
  // Task #1598 — `view` åpner samme dialog uten slett-knapp slik at admin
  // kan inspisere bruken fra et badge på tile-en uten risiko for sletting.
  mode: "delete" | "view";
};

function entityTypeLabel(t: ImageUsage["entityType"]): string {
  switch (t) {
    case "article": return "Artikkel";
    case "campaign_page": return "Kampanjeside";
    case "campaign_landing_block": return "Landingsblokk";
    default: return "Annet";
  }
}

export interface ProductImageRecord {
  id: string;
  productId: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
  sortOrder: number;
  // Task #930 / #1651 — `kind` styrer rendering-modus i fronten;
  // `frameCount` er admin-overstyringen for spin360-sprite-frames.
  // `null` på frameCount = "utled fra bildet" (klientens fall-back).
  kind?: "image" | "video" | "spin360";
  frameCount?: number | null;
  createdAt: string;
}

interface ListResponse {
  images: ProductImageRecord[];
}

interface ReorderResponse {
  ok: boolean;
  updated: number;
  images: ProductImageRecord[];
}

function SortableTile({
  image,
  disabled,
  productId,
  onSetPrimary,
  onDelete,
  onSaveAlt,
  onSaveFrameCount,
  onShowUsage,
  usageCount,
  usageLoading,
  busy,
  autoSuggest,
  onAutoSuggestConsumed,
}: {
  image: ProductImageRecord;
  disabled: boolean;
  productId: string;
  onSetPrimary: (id: string) => void;
  onDelete: (id: string) => void;
  onSaveAlt: (id: string, alt: string) => Promise<void> | void;
  // Task #1651 — lagre admin-overstyrt antall frames for spin360.
  // `null` = "utled fra bildet" (klientens fall-back).
  onSaveFrameCount: (id: string, frameCount: number | null) => Promise<void> | void;
  // Task #1598 — vis bruk-badge og åpne lese-modus av usage-listen.
  onShowUsage: (id: string) => void;
  usageCount: number | null;
  usageLoading: boolean;
  busy: boolean;
  // Task #1617 — auto-foreslå alt-tekst rett etter opplasting. Tile-en
  // viser en spinner mens AI tenker, og åpner alt-editoren med forslaget
  // ferdig utfylt (uten å lagre) så snart svaret kommer.
  autoSuggest?: { status: "loading" | "ready"; alt?: string };
  onAutoSuggestConsumed?: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  // Task #960 — AI-forslag for alt-tekst. Vi bruker en lokal mutation
  // her slik at hver tile har sin egen "Foreslå"-knapp uten å lekke
  // pending-state til søsken-tile-r.
  const suggestMutation = useMutation<{ alt: string }, Error, void>({
    mutationFn: async () => {
      const res = await apiRequest(
        "POST",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(image.id)}/suggest-alt`,
      );
      return res.json() as Promise<{ alt: string }>;
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke foreslå alt-tekst",
        description: err.message || "Prøv igjen om litt eller skriv den selv.",
        variant: "destructive",
      });
    },
  });
  // Task #1448 — alt-tekst kan redigeres direkte fra tile-en. Editor-
  // panelet ligger som overlay slik at det ikke flytter på grid-layout.
  const [editingAlt, setEditingAlt] = useState(false);
  const [draftAlt, setDraftAlt] = useState(image.alt ?? "");
  const [savingAlt, setSavingAlt] = useState(false);
  useEffect(() => {
    if (!editingAlt) setDraftAlt(image.alt ?? "");
  }, [image.alt, editingAlt]);
  // Task #1617 — når et auto-forslag er klart åpnes alt-editoren med
  // forslaget ferdig utfylt (uten å lagre). Vi rapporterer tilbake til
  // foreldrekomponenten så den kan rydde opp i sin pending-state.
  useEffect(() => {
    if (autoSuggest?.status === "ready" && autoSuggest.alt && !editingAlt) {
      setDraftAlt(autoSuggest.alt);
      setEditingAlt(true);
      onAutoSuggestConsumed?.();
    }
  }, [autoSuggest, editingAlt, onAutoSuggestConsumed]);
  // Task #1651 — antall frames for spin360 kan overstyres direkte fra
  // tile-en. Tom verdi = "utled fra bildet" (klientens fall-back, der
  // kvadratiske frames antas). Vi bruker streng-state slik at admin kan
  // tømme inputen uten å tvinges gjennom 0/NaN-state.
  const isSpin = image.kind === "spin360";
  const [editingFrames, setEditingFrames] = useState(false);
  const [draftFrames, setDraftFrames] = useState<string>(
    image.frameCount != null ? String(image.frameCount) : "",
  );
  const [savingFrames, setSavingFrames] = useState(false);
  useEffect(() => {
    if (!editingFrames) {
      setDraftFrames(image.frameCount != null ? String(image.frameCount) : "");
    }
  }, [image.frameCount, editingFrames]);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: image.id,
    disabled: disabled || busy,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group relative aspect-square rounded-md border ${image.isPrimary ? "border-amber-500" : "border-slate-200"} bg-slate-50 overflow-hidden`}
      data-testid={`tile-product-image-${image.id}`}
    >
      {/* Drag-håndtak dekker bildet, men knappene under stopper propagation. */}
      <div
        {...attributes}
        {...listeners}
        className={`absolute inset-0 ${disabled || busy ? "cursor-wait" : "cursor-grab active:cursor-grabbing"}`}
        aria-label={"Dra for å endre rekkefølgen"}
      >
        <img
          src={image.url}
          alt={image.alt ?? ""}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          draggable={false}
          loading="lazy"
        />
      </div>
      {image.isPrimary && (
        <span
          className="absolute top-1 left-1 text-[9px] uppercase tracking-wider bg-amber-500 text-white rounded px-1.5 py-0.5 font-semibold pointer-events-none"
          data-testid={`badge-primary-${image.id}`}
        >
          {"Primær"}
        </span>
      )}
      {/* Task #1617 — spinner mens AI lager auto-forslag for alt-tekst. */}
      {autoSuggest?.status === "loading" && (
        <span
          className="absolute bottom-1 left-1 text-[9px] uppercase tracking-wider bg-violet-600 text-white rounded px-1.5 py-0.5 font-semibold pointer-events-none flex items-center gap-1"
          data-testid={`badge-alt-suggesting-${image.id}`}
        >
          <span className="inline-block h-2 w-2 rounded-full bg-white/80 animate-pulse" />
          AI tenker …
        </span>
      )}
      {/* Task #1598 — vis bruks-badge på tile-en. Klikk åpner lese-modus
          av usage-listen uten slett-knapp. Plasseres under primær-badgen
          slik at de ikke kolliderer på primærbildet. */}
      {usageCount !== null && usageCount > 0 && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onShowUsage(image.id);
          }}
          disabled={busy}
          className={`absolute ${image.isPrimary ? "top-6" : "top-1"} left-1 text-[9px] uppercase tracking-wider bg-sky-600 hover:bg-sky-700 text-white rounded px-1.5 py-0.5 font-semibold shadow-sm disabled:opacity-60`}
          title={t("productImagesPanel.iBrukUsagecountStedUsagecount1er", { usageCount: usageCount, usageCount1er: usageCount === 1 ? "" : "er" })}
          data-testid={`badge-usage-${image.id}`}
        >
          {usageCount} bruk
        </button>
      )}
      {usageCount === null && usageLoading && (
        <span
          className={`absolute ${image.isPrimary ? "top-6" : "top-1"} left-1 text-[9px] uppercase tracking-wider bg-slate-300/80 text-slate-700 rounded px-1.5 py-0.5 font-semibold pointer-events-none`}
          data-testid={`badge-usage-loading-${image.id}`}
        >
          …
        </span>
      )}
      {/* Task #1651 — vis tydelig at dette er en spin360-rigg, og hvor
          mange frames admin har overstyrt til (eller "auto" om uoppgitt). */}
      {isSpin && (
        <span
          className="absolute top-1 right-1 text-[9px] uppercase tracking-wider bg-slate-900/80 text-white rounded px-1.5 py-0.5 font-semibold pointer-events-none"
          data-testid={`badge-spin360-${image.id}`}
        >
          360° · {image.frameCount != null ? `${image.frameCount}f` : "auto"}
        </span>
      )}
      <div className="absolute bottom-1 right-1 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        {!image.isPrimary && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onSetPrimary(image.id);
            }}
            disabled={busy}
            className="text-[10px] bg-white/95 hover:bg-amber-50 text-slate-800 border border-slate-200 rounded px-1.5 py-0.5 font-medium shadow-sm disabled:opacity-60"
            data-testid={`button-set-primary-${image.id}`}
          >
            {"Sett primær"}
          </button>
        )}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setDraftAlt(image.alt ?? "");
            setEditingAlt(true);
          }}
          disabled={busy}
          className="text-[10px] bg-white/95 hover:bg-sky-50 text-slate-800 border border-slate-200 rounded px-1.5 py-0.5 font-medium shadow-sm disabled:opacity-60"
          data-testid={`button-edit-alt-${image.id}`}
        >
          {"Rediger alt"}
        </button>
        {isSpin && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setDraftFrames(image.frameCount != null ? String(image.frameCount) : "");
              setEditingFrames(true);
            }}
            disabled={busy}
            className="text-[10px] bg-white/95 hover:bg-indigo-50 text-slate-800 border border-slate-200 rounded px-1.5 py-0.5 font-medium shadow-sm disabled:opacity-60"
            data-testid={`button-edit-frame-count-${image.id}`}
            title="Antall frames i 360°-sprite"
          >
            Frames
          </button>
        )}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(image.id);
          }}
          disabled={busy}
          className="text-[10px] bg-white/95 hover:bg-rose-50 text-rose-700 border border-rose-200 rounded px-1.5 py-0.5 font-medium shadow-sm disabled:opacity-60"
          data-testid={`button-delete-image-${image.id}`}
        >
          {"Slett"}
        </button>
      </div>
      {editingAlt && (
        <div
          className="absolute inset-0 bg-white/95 p-2 flex flex-col gap-1.5 z-10"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          data-testid={`editor-alt-${image.id}`}
        >
          <label className="text-[10px] uppercase tracking-wider text-slate-500">
            Alt-tekst
          </label>
          <textarea
            value={draftAlt}
            onChange={(e) => setDraftAlt(e.target.value)}
            maxLength={500}
            placeholder={"Beskriv bildet for skjermlesere og søkemotorer …"}
            disabled={savingAlt}
            className="flex-1 text-[11px] border border-slate-300 rounded p-1.5 resize-none focus:outline-none focus:ring-1 focus:ring-slate-400 disabled:opacity-60"
            data-testid={`input-alt-${image.id}`}
          />
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9px] text-slate-400" data-testid={`text-alt-counter-${image.id}`}>
              {draftAlt.length}/500
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={async () => {
                  const result = await suggestMutation.mutateAsync().catch(() => null);
                  if (result) setDraftAlt(result.alt);
                }}
                disabled={savingAlt || suggestMutation.isPending}
                className="text-[10px] bg-white hover:bg-violet-50 text-violet-700 border border-violet-200 rounded px-1.5 py-0.5 font-medium disabled:opacity-60"
                data-testid={`button-suggest-alt-${image.id}`}
                title={"Foreslå alt-tekst med AI"}
              >
                {suggestMutation.isPending ? "Tenker …" : "Foreslå"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingAlt(false);
                  setDraftAlt(image.alt ?? "");
                }}
                disabled={savingAlt}
                className="text-[10px] bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded px-1.5 py-0.5 font-medium disabled:opacity-60"
                data-testid={`button-cancel-alt-${image.id}`}
              >
                {"Avbryt"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  setSavingAlt(true);
                  try {
                    await onSaveAlt(image.id, draftAlt);
                    setEditingAlt(false);
                  } finally {
                    setSavingAlt(false);
                  }
                }}
                disabled={savingAlt}
                className="text-[10px] bg-slate-900 hover:bg-slate-800 text-white border border-slate-900 rounded px-1.5 py-0.5 font-medium disabled:opacity-60"
                data-testid={`button-save-alt-${image.id}`}
              >
                {savingAlt ? "Lagrer …" : "Lagre"}
              </button>
            </div>
          </div>
        </div>
      )}
      {editingFrames && isSpin && (
        <div
          className="absolute inset-0 bg-white/95 p-2 flex flex-col gap-1.5 z-10"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          data-testid={`editor-frame-count-${image.id}`}
        >
          <label className="text-[10px] uppercase tracking-wider text-slate-500">
            Antall frames i 360°-sprite
          </label>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={360}
            step={1}
            value={draftFrames}
            onChange={(e) => setDraftFrames(e.target.value)}
            placeholder="auto (utled fra bildet)"
            disabled={savingFrames}
            className="text-[12px] border border-slate-300 rounded p-1.5 focus:outline-none focus:ring-1 focus:ring-slate-400 disabled:opacity-60"
            data-testid={`input-frame-count-${image.id}`}
          />
          <p className="text-[9px] text-slate-500 leading-snug">
            {"Tom = utled fra sprite-størrelsen (kvadratiske frames antas). Sett et heltall mellom 1 og 360 for ikke-kvadratiske rigger."}
          </p>
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => {
                setEditingFrames(false);
                setDraftFrames(image.frameCount != null ? String(image.frameCount) : "");
              }}
              disabled={savingFrames}
              className="text-[10px] bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded px-1.5 py-0.5 font-medium disabled:opacity-60"
              data-testid={`button-cancel-frame-count-${image.id}`}
            >
              {"Avbryt"}
            </button>
            <button
              type="button"
              onClick={async () => {
                const trimmed = draftFrames.trim();
                let value: number | null = null;
                if (trimmed.length > 0) {
                  const n = Number(trimmed);
                  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 360) {
                    toast({
                      title: "Ugyldig antall frames",
                      description: "Skriv et heltall mellom 1 og 360, eller la feltet stå tomt for å utlede.",
                      variant: "destructive",
                    });
                    return;
                  }
                  value = n;
                }
                setSavingFrames(true);
                try {
                  await onSaveFrameCount(image.id, value);
                  setEditingFrames(false);
                } finally {
                  setSavingFrames(false);
                }
              }}
              disabled={savingFrames}
              className="text-[10px] bg-slate-900 hover:bg-slate-800 text-white border border-slate-900 rounded px-1.5 py-0.5 font-medium disabled:opacity-60"
              data-testid={`button-save-frame-count-${image.id}`}
            >
              {savingFrames ? "Lagrer …" : "Lagre"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProductImagesPanel({ productId }: { productId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const queryKey = useMemo(() => [`/api/admin/products/${productId}/images`], [productId]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [usageDialog, setUsageDialog] = useState<UsageDialogState | null>(null);
  // Task #1617 — auto-foreslå alt-tekst rett etter opplasting. Vi
  // sporer status pr. bilde-id slik at flere parallelle opplastinger
  // ikke kolliderer. Status fjernes når tilen har konsumert forslaget
  // (eller hvis AI feiler, så stopper vi stille).
  const [altSuggestState, setAltSuggestState] = useState<
    Record<string, { status: "loading" | "ready"; alt?: string }>
  >({});
  // Task #1689 — batch-generering av alt-tekst for alle bilder som
  // mangler den. Vi kjører sekvensielt mot suggest-alt + PATCH og
  // viser fremdrift (antall ferdig / feilet av total) mens det går.
  const [batchAlt, setBatchAlt] = useState<
    | null
    | { total: number; done: number; failed: number; running: boolean }
  >(null);

  const listQuery = useQuery<ListResponse>({
    queryKey,
    enabled: Boolean(productId),
  });

  // Task #1598 — batch-hent usage-summary for alle bilder i lista slik
  // at hver tile kan vise et bruks-badge uten å gjøre N enkelt-kall.
  // Cache pr. produkt + bilde-id-sett, og invalider sammen med listen.
  const imageIds = useMemo(
    () => (listQuery.data?.images ?? []).map((i) => i.id).sort(),
    [listQuery.data?.images],
  );
  const usageSummaryKey = useMemo(
    () => [`/api/admin/products/${productId}/images/usage-summary`, imageIds.join(",")],
    [productId, imageIds],
  );
  type UsageSummaryResponse = {
    summaries: Record<string, { count: number; usages: ImageUsage[] }>;
  };
  const usageSummaryQuery = useQuery<UsageSummaryResponse>({
    queryKey: usageSummaryKey,
    enabled: Boolean(productId) && imageIds.length > 0,
    queryFn: async () => {
      const res = await apiRequest(
        "POST",
        `/api/admin/products/${encodeURIComponent(productId)}/images/usage-summary`,
        { imageIds },
      );
      return res.json() as Promise<UsageSummaryResponse>;
    },
    staleTime: 60_000,
  });

  // Lokal kopi av rekkefølgen så vi kan vise dragens optimistiske
  // resultat umiddelbart. Re-syncer når serveren leverer nye data.
  const serverImages = listQuery.data?.images ?? [];
  const [localOrder, setLocalOrder] = useState<ProductImageRecord[]>([]);
  useEffect(() => {
    setLocalOrder(serverImages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(serverImages.map((i) => `${i.id}:${i.isPrimary ? 1 : 0}`))]);

  const reorderMutation = useMutation<ReorderResponse, Error, string[]>({
    mutationFn: async (imageIds: string[]) => {
      const res = await apiRequest(
        "PUT",
        `/api/admin/products/${encodeURIComponent(productId)}/images/reorder`,
        { imageIds },
      );
      return res.json() as Promise<ReorderResponse>;
    },
    onSuccess: (data) => {
      queryClient.setQueryData<ListResponse>(queryKey, { images: data.images });
      toast({ title: "Rekkefølgen er lagret", description: t("productImagesPanel.bilderOppdatert", { count: data.updated }) });
    },
    onError: (err) => {
      setLocalOrder(serverImages);
      toast({
        title: "Kunne ikke lagre rekkefølgen",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const setPrimaryMutation = useMutation<void, Error, string, { previous?: ListResponse }>({
    mutationFn: async (imageId: string) => {
      await apiRequest(
        "PUT",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/primary`,
      );
    },
    onMutate: async (imageId) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListResponse>(queryKey);
      const optimistic = (previous?.images ?? localOrder).map((img) => ({
        ...img,
        isPrimary: img.id === imageId,
      }));
      queryClient.setQueryData<ListResponse>(queryKey, { images: optimistic });
      setLocalOrder(optimistic);
      return { previous };
    },
    onError: (err, _imageId, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData<ListResponse>(queryKey, ctx.previous);
        setLocalOrder(ctx.previous.images);
      }
      toast({
        title: "Kunne ikke sette primærbilde",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      toast({ title: "Primærbilde oppdatert" });
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const deleteMutation = useMutation<
    void,
    Error,
    { imageId: string; force?: boolean; replaceWithImageId?: string | null },
    { previous?: ListResponse }
  >({
    mutationFn: async ({ imageId, force, replaceWithImageId }) => {
      const qs = force ? "?force=true" : "";
      await apiRequest(
        "DELETE",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}${qs}`,
        replaceWithImageId ? { replaceWithImageId } : undefined,
      );
    },
    onMutate: async ({ imageId }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListResponse>(queryKey);
      const optimistic = (previous?.images ?? localOrder).filter((img) => img.id !== imageId);
      queryClient.setQueryData<ListResponse>(queryKey, { images: optimistic });
      setLocalOrder(optimistic);
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData<ListResponse>(queryKey, ctx.previous);
        setLocalOrder(ctx.previous.images);
      }
      toast({
        title: "Kunne ikke slette bilde",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      toast({ title: "Bilde slettet" });
      queryClient.invalidateQueries({ queryKey });
    },
  });

  // Task #1448 — alt-tekst kan oppdateres optimistisk på samme måte som
  // primær- og slett-mutasjonene over.
  const updateAltMutation = useMutation<
    ProductImageRecord,
    Error,
    { imageId: string; alt: string | null },
    { previous?: ListResponse }
  >({
    mutationFn: async ({ imageId, alt }) => {
      const res = await apiRequest(
        "PATCH",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`,
        { alt },
      );
      return res.json() as Promise<ProductImageRecord>;
    },
    onMutate: async ({ imageId, alt }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListResponse>(queryKey);
      const optimistic = (previous?.images ?? localOrder).map((img) =>
        img.id === imageId ? { ...img, alt } : img,
      );
      queryClient.setQueryData<ListResponse>(queryKey, { images: optimistic });
      setLocalOrder(optimistic);
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData<ListResponse>(queryKey, ctx.previous);
        setLocalOrder(ctx.previous.images);
      }
      toast({
        title: "Kunne ikke lagre alt-tekst",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      toast({ title: "Alt-tekst oppdatert" });
      queryClient.invalidateQueries({ queryKey });
    },
  });

  const addImageMutation = useMutation<
    ProductImageRecord,
    Error,
    { url: string; alt: string | null }
  >({
    mutationFn: async ({ url, alt }) => {
      const res = await apiRequest(
        "POST",
        `/api/admin/products/${encodeURIComponent(productId)}/images`,
        { url, alt, sortOrder: localOrder.length },
      );
      return res.json() as Promise<ProductImageRecord>;
    },
    onSuccess: (created) => {
      const next = [...localOrder, created];
      queryClient.setQueryData<ListResponse>(queryKey, { images: next });
      setLocalOrder(next);
      toast({ title: "Bilde lastet opp" });
      queryClient.invalidateQueries({ queryKey });
      // Task #1617 — kjør AI-forslag for alt-tekst i bakgrunnen rett
      // etter at bildet er registrert. Tilen åpner alt-editoren med
      // forslaget ferdig utfylt så snart svaret kommer; feil svelges
      // stille slik at admin uansett kan skrive selv.
      void runAutoSuggestAlt(created.id);
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke registrere bilde",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    },
  });

  // Task #1617 — auto-foreslå alt-tekst rett etter opplasting. Vi
  // markerer status som "loading" først (så tilen kan vise spinner),
  // og setter "ready" m/forslag når svaret kommer. Feil rydder bare
  // bort pending-state uten å vise toast.
  async function runAutoSuggestAlt(imageId: string) {
    setAltSuggestState((prev) => ({ ...prev, [imageId]: { status: "loading" } }));
    try {
      const res = await apiRequest(
        "POST",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/suggest-alt`,
      );
      const data = (await res.json()) as { alt?: string };
      const alt = (data?.alt ?? "").trim();
      if (!alt) {
        setAltSuggestState((prev) => {
          const next = { ...prev };
          delete next[imageId];
          return next;
        });
        return;
      }
      setAltSuggestState((prev) => ({
        ...prev,
        [imageId]: { status: "ready", alt },
      }));
    } catch {
      setAltSuggestState((prev) => {
        const next = { ...prev };
        delete next[imageId];
        return next;
      });
    }
  }

  // Task #1689 — kjører suggest-alt + PATCH for alle bilder som mangler
  // alt-tekst. Sekvensielt for å være snill mot AI-API-et og for å
  // unngå rate limits. Optimistiske oppdateringer i cache slik at
  // tile-ene viser den lagrede teksten umiddelbart.
  async function handleGenerateMissingAlts() {
    if (batchAlt?.running) return;
    const missing = localOrder.filter(
      (img) => !img.alt || img.alt.trim().length === 0,
    );
    if (missing.length === 0) {
      toast({
        title: "Ingen bilder mangler alt-tekst",
        description: "Alle bildene har allerede en beskrivelse.",
      });
      return;
    }
    setBatchAlt({ total: missing.length, done: 0, failed: 0, running: true });
    let done = 0;
    let failed = 0;
    for (const img of missing) {
      try {
        const res = await apiRequest(
          "POST",
          `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(img.id)}/suggest-alt`,
        );
        const data = (await res.json()) as { alt?: string };
        const alt = (data?.alt ?? "").trim();
        if (!alt) {
          failed++;
        } else {
          await apiRequest(
            "PATCH",
            `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(img.id)}`,
            { alt },
          );
          // Optimistisk oppdatering så tile-en viser ny alt-tekst
          // umiddelbart uten å vente på re-fetch.
          queryClient.setQueryData<ListResponse>(queryKey, (prev) => {
            const base = prev?.images ?? localOrder;
            return {
              images: base.map((x) =>
                x.id === img.id ? { ...x, alt } : x,
              ),
            };
          });
          setLocalOrder((prev) =>
            prev.map((x) => (x.id === img.id ? { ...x, alt } : x)),
          );
          done++;
        }
      } catch {
        failed++;
      }
      setBatchAlt({
        total: missing.length,
        done,
        failed,
        running: true,
      });
    }
    setBatchAlt({ total: missing.length, done, failed, running: false });
    queryClient.invalidateQueries({ queryKey });
    toast({
      title: "Alt-tekst-batch fullført",
      description:
        `${done} oppdatert${failed > 0 ? `, ${failed} feilet` : ""} av ${missing.length} bilder.`,
      variant: failed > 0 && done === 0 ? "destructive" : undefined,
    });
  }

  function consumeAltSuggestion(imageId: string) {
    setAltSuggestState((prev) => {
      if (!prev[imageId]) return prev;
      const next = { ...prev };
      delete next[imageId];
      return next;
    });
  }

  const { uploadFile, isUploading } = useUpload({
    onError: (err) => {
      toast({
        title: "Opplasting feilet",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    },
  });

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({
        title: "Filtypen støttes ikke",
        description: "Velg en bildefil (PNG, JPG, WebP …).",
        variant: "destructive",
      });
      return;
    }
    const uploaded = await uploadFile(file);
    if (!uploaded) return;
    // Task #1617 — `alt: null` for å unngå at filnavnet lagres som
    // fallback. Auto-forslaget pre-utfyller alt-editoren rett etterpå
    // slik at admin har et ferdig utkast å bekrefte.
    addImageMutation.mutate({ url: uploaded.objectPath, alt: null });
  }

  function handleSetPrimary(imageId: string) {
    setPrimaryMutation.mutate(imageId);
  }

  async function handleDelete(imageId: string) {
    // Task #1597 — forhåndsvelg primær-bildet (eller første andre bildet)
    // som default for «Erstatt med …»-dropdown når dialogen åpnes.
    const others = localOrder.filter((img) => img.id !== imageId);
    const preferred = others.find((img) => img.isPrimary) ?? others[0] ?? null;
    // Task #1598 — bruk batch-summary cachen som primær kilde slik at
    // dialogen åpnes umiddelbart om vi allerede har data. Faller tilbake
    // til single-kall hvis cachen er tom (f.eks. nylastet vindu).
    const cached = usageSummaryQuery.data?.summaries?.[imageId];
    if (cached) {
      setUsageDialog({
        imageId,
        status: "ready",
        usages: cached.usages,
        mode: "delete",
        replaceWithImageId: cached.usages.length > 0 && preferred ? preferred.id : "",
      });
      return;
    }
    setUsageDialog({
      imageId,
      status: "loading",
      usages: [],
      mode: "delete",
      replaceWithImageId: "",
    });
    try {
      const res = await apiRequest(
        "GET",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/usage`,
      );
      const data = (await res.json()) as { count: number; usages: ImageUsage[] };
      setUsageDialog({
        imageId,
        status: "ready",
        usages: data.usages ?? [],
        mode: "delete",
        replaceWithImageId: (data.usages ?? []).length > 0 && preferred ? preferred.id : "",
      });
    } catch (err) {
      setUsageDialog(null);
      toast({
        title: "Kunne ikke sjekke bruk",
        description: err instanceof Error ? err.message : "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    }
  }

  // Task #1598 — åpne lese-modus av usage-listen fra bruks-badgen.
  // Bruker batch-cache som primær kilde og faller tilbake til single-
  // kall om cachen er tom.
  async function handleShowUsage(imageId: string) {
    const cached = usageSummaryQuery.data?.summaries?.[imageId];
    if (cached) {
      setUsageDialog({
        imageId,
        status: "ready",
        usages: cached.usages,
        mode: "view",
        replaceWithImageId: "",
      });
      return;
    }
    setUsageDialog({
      imageId,
      status: "loading",
      usages: [],
      mode: "view",
      replaceWithImageId: "",
    });
    try {
      const res = await apiRequest(
        "GET",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/usage`,
      );
      const data = (await res.json()) as { count: number; usages: ImageUsage[] };
      setUsageDialog({
        imageId,
        status: "ready",
        usages: data.usages ?? [],
        mode: "view",
        replaceWithImageId: "",
      });
    } catch (err) {
      setUsageDialog(null);
      toast({
        title: "Kunne ikke hente bruk",
        description: err instanceof Error ? err.message : "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    }
  }

  function confirmDelete() {
    if (!usageDialog) return;
    const { imageId, usages, replaceWithImageId } = usageDialog;
    const replace = usages.length > 0 && replaceWithImageId ? replaceWithImageId : null;
    deleteMutation.mutate({
      imageId,
      force: usages.length > 0,
      replaceWithImageId: replace,
    });
    setUsageDialog(null);
  }

  async function handleSaveAlt(imageId: string, alt: string) {
    const trimmed = alt.trim();
    await updateAltMutation.mutateAsync({
      imageId,
      alt: trimmed.length === 0 ? null : trimmed,
    });
  }

  // Task #1651 — lagre admin-overstyrt antall frames for spin360.
  // `null` (tom verdi) tilbakestiller til klient-default ("utled fra
  // bildet"). Vi gjenbruker PATCH-endepunktet som alt-tekst bruker.
  const updateFrameCountMutation = useMutation<
    ProductImageRecord,
    Error,
    { imageId: string; frameCount: number | null },
    { previous?: ListResponse }
  >({
    mutationFn: async ({ imageId, frameCount }) => {
      const res = await apiRequest(
        "PATCH",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`,
        { frameCount },
      );
      return res.json() as Promise<ProductImageRecord>;
    },
    onMutate: async ({ imageId, frameCount }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListResponse>(queryKey);
      const optimistic = (previous?.images ?? localOrder).map((img) =>
        img.id === imageId ? { ...img, frameCount } : img,
      );
      queryClient.setQueryData<ListResponse>(queryKey, { images: optimistic });
      setLocalOrder(optimistic);
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData<ListResponse>(queryKey, ctx.previous);
        setLocalOrder(ctx.previous.images);
      }
      toast({
        title: "Kunne ikke lagre antall frames",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    },
    onSuccess: (_data, vars) => {
      toast({
        title: vars.frameCount == null ? "Frame-overstyring fjernet" : "Antall frames lagret",
      });
      queryClient.invalidateQueries({ queryKey });
    },
  });

  async function handleSaveFrameCount(imageId: string, frameCount: number | null) {
    await updateFrameCountMutation.mutateAsync({ imageId, frameCount });
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = localOrder.findIndex((i) => i.id === active.id);
    const newIndex = localOrder.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(localOrder, oldIndex, newIndex);
    setLocalOrder(next);
    reorderMutation.mutate(next.map((i) => i.id));
  }

  const isSavingReorder = reorderMutation.isPending;
  const tileBusy =
    setPrimaryMutation.isPending ||
    deleteMutation.isPending ||
    addImageMutation.isPending ||
    updateAltMutation.isPending ||
    updateFrameCountMutation.isPending;
  const isAddingImage = isUploading || addImageMutation.isPending;
  // Task #1689 — antall bilder som mangler alt-tekst (eller blank).
  // Brukes for å aktivere/deaktivere batch-knappen og for badge-tall.
  const missingAltCount = useMemo(
    () =>
      localOrder.filter((img) => !img.alt || img.alt.trim().length === 0)
        .length,
    [localOrder],
  );
  const isBatchRunning = batchAlt?.running === true;

  const uploadButton = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileSelected}
        data-testid="input-product-image-upload"
      />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={isAddingImage}
        className="text-[11px] bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-60 rounded px-2 py-1 font-medium"
        data-testid="button-upload-product-image"
      >
        {isAddingImage ? "Laster opp…" : "+ Last opp bilde"}
      </button>
    </>
  );

  if (listQuery.isLoading) {
    return (
      <div className="text-[12px] text-slate-500" data-testid="text-product-images-loading">
        Henter produktbilder…
      </div>
    );
  }
  if (listQuery.error) {
    return (
      <div className="text-[12px] text-rose-600" data-testid="text-product-images-error">
        Kunne ikke hente produktbilder.
      </div>
    );
  }

  return (
    <div data-testid="panel-product-images">
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">
          Bilder · {localOrder.length}
          {missingAltCount > 0 && (
            <span
              className="ml-2 normal-case tracking-normal text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5"
              data-testid="badge-missing-alt-count"
            >
              {missingAltCount} mangler alt-tekst
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="text-[10px] text-slate-400" data-testid="text-product-images-hint">
            {isSavingReorder ? "Lagrer rekkefølge…" : "Dra for å endre rekkefølgen"}
          </div>
          {/* Task #1689 — batch-generer alt-tekst for bilder som mangler. */}
          {(missingAltCount > 0 || isBatchRunning) && (
            <button
              type="button"
              onClick={handleGenerateMissingAlts}
              disabled={isBatchRunning || missingAltCount === 0}
              className="text-[11px] bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 rounded px-2 py-1 font-medium"
              data-testid="button-generate-missing-alts"
              title={"Bruk AI for å foreslå og lagre alt-tekst for alle bilder som mangler den"}
            >
              {isBatchRunning
                ? `Genererer ${batchAlt!.done + batchAlt!.failed}/${batchAlt!.total}…`
                : `Generer alt-tekst (${missingAltCount})`}
            </button>
          )}
          {uploadButton}
        </div>
      </div>
      {batchAlt && (
        <div
          className="mb-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-1 flex items-center justify-between gap-3"
          data-testid="status-batch-alt"
        >
          <span data-testid="text-batch-alt-progress">
            {batchAlt.running ? "Genererer alt-tekst:" : "Batch-jobben er ferdig:"}{" "}
            <strong>{batchAlt.done}</strong> oppdatert
            {batchAlt.failed > 0 && (
              <>
                {" · "}
                <span className="text-rose-600" data-testid="text-batch-alt-failed">
                  <strong>{batchAlt.failed}</strong> feilet
                </span>
              </>
            )}
            {" · "}av {batchAlt.total}
          </span>
          {!batchAlt.running && (
            <button
              type="button"
              onClick={() => setBatchAlt(null)}
              className="text-[10px] text-slate-500 hover:text-slate-700"
              data-testid="button-dismiss-batch-alt"
            >
              Lukk
            </button>
          )}
        </div>
      )}
      {localOrder.length === 0 ? (
        <div
          className="text-[12px] text-slate-500 border border-dashed border-slate-200 rounded-md p-4 text-center"
          data-testid="text-product-images-empty"
        >
          {"Ingen bilder lastet opp ennå. Klikk «Last opp bilde» for å legge til det første."}
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={localOrder.map((i) => i.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-4 gap-2" data-testid="grid-product-images">
              {localOrder.map((img) => {
                const summary = usageSummaryQuery.data?.summaries?.[img.id];
                return (
                  <SortableTile
                    key={img.id}
                    image={img}
                    disabled={isSavingReorder}
                    busy={tileBusy}
                    productId={productId}
                    onSetPrimary={handleSetPrimary}
                    onDelete={handleDelete}
                    onSaveAlt={handleSaveAlt}
                    onSaveFrameCount={handleSaveFrameCount}
                    autoSuggest={altSuggestState[img.id]}
                    onAutoSuggestConsumed={() => consumeAltSuggestion(img.id)}
                    onShowUsage={handleShowUsage}
                    usageCount={summary ? summary.count : null}
                    usageLoading={usageSummaryQuery.isLoading || usageSummaryQuery.isFetching}
                  />
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <AlertDialog
        open={usageDialog !== null}
        onOpenChange={(open) => { if (!open) setUsageDialog(null); }}
      >
        <AlertDialogContent data-testid="dialog-delete-product-image">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {usageDialog?.status === "loading"
                ? "Sjekker hvor bildet brukes…"
                : usageDialog && usageDialog.mode === "view"
                  ? usageDialog.usages.length > 0
                    ? `Bildet brukes ${usageDialog.usages.length} sted${usageDialog.usages.length === 1 ? "" : "er"}`
                    : "Bildet er ikke i bruk"
                  : usageDialog && usageDialog.usages.length > 0
                    ? `Bildet er i bruk ${usageDialog.usages.length} sted${usageDialog.usages.length === 1 ? "" : "er"}`
                    : "Slett bilde?"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-sm text-slate-600">
                {usageDialog?.status === "loading" ? (
                  <span data-testid="text-usage-loading">Henter bruksrapport …</span>
                ) : usageDialog && usageDialog.usages.length === 0 ? (
                  <span data-testid="text-usage-empty">
                    {usageDialog.mode === "view"
                      ? "Ingen artikler eller sider refererer til dette bildet."
                      : "Ingen artikler eller sider refererer til dette bildet. Du kan trygt slette det."}
                  </span>
                ) : usageDialog ? (
                  <div className="space-y-2">
                    <div>
                      {usageDialog.mode === "view"
                        ? "Disse artiklene/sidene bruker bildet:"
                        : "Disse artiklene/sidene bruker bildet. Velg et erstatningsbilde under for å bytte alle referansene automatisk, eller la feltet stå tomt for å slette uten erstatning (referansene blir da døde lenker)."}
                    </div>
                    {/* Task #1687 — Forhåndsvis hvor mange rader som faktisk
                        endres før admin bekrefter. Tellingen er per-entitet
                        og avledes direkte fra usage-listen (én usage per
                        rad som vil bli oppdatert i artikler/sider/blokker). */}
                    {usageDialog.usages.length > 0 && (() => {
                      const counts = usageDialog.usages.reduce(
                        (acc, u) => {
                          if (u.entityType === "article") acc.articles += 1;
                          else if (u.entityType === "campaign_page") acc.pages += 1;
                          else if (u.entityType === "campaign_landing_block") acc.blocks += 1;
                          else acc.other += 1;
                          return acc;
                        },
                        { articles: 0, pages: 0, blocks: 0, other: 0 },
                      );
                      const parts: string[] = [];
                      if (counts.articles > 0) {
                        parts.push(
                          `${counts.articles} ${counts.articles === 1 ? "artikkel" : "artikler"}`,
                        );
                      }
                      if (counts.pages > 0) {
                        parts.push(
                          `${counts.pages} ${counts.pages === 1 ? "kampanjeside" : "kampanjesider"}`,
                        );
                      }
                      if (counts.blocks > 0) {
                        parts.push(
                          `${counts.blocks} ${counts.blocks === 1 ? "landingsblokk" : "landingsblokker"}`,
                        );
                      }
                      if (counts.other > 0) {
                        parts.push(
                          `${counts.other} ${counts.other === 1 ? "annen referanse" : "andre referanser"}`,
                        );
                      }
                      const total = usageDialog.usages.length;
                      const isDelete = usageDialog.mode === "delete";
                      const willReplace = isDelete && usageDialog.replaceWithImageId;
                      const verb = !isDelete
                        ? "Oppsummering"
                        : willReplace
                          ? `Dette vil oppdatere ${total} ${total === 1 ? "rad" : "rader"}`
                          : `Dette vil etterlate ${total} ${total === 1 ? "død referanse" : "døde referanser"}`;
                      return (
                        <div
                          className={`text-[12px] rounded px-2 py-1.5 border ${
                            !isDelete
                              ? "bg-slate-50 border-slate-200 text-slate-700"
                              : willReplace
                                ? "bg-sky-50 border-sky-200 text-sky-900"
                                : "bg-amber-50 border-amber-200 text-amber-900"
                          }`}
                          data-testid="text-usage-summary"
                        >
                          <strong>{verb}:</strong>{" "}
                          <span data-testid="text-usage-summary-counts">
                            {parts.join(", ")}
                          </span>
                          {isDelete && willReplace && (
                            <>
                              {" "}<span className="text-slate-600">(URL-en byttes i samme transaksjon)</span>
                            </>
                          )}
                          {isDelete && !willReplace && (
                            <>
                              {" "}<span className="text-slate-600">(velg et erstatningsbilde over for å bytte i stedet)</span>
                            </>
                          )}
                        </div>
                      );
                    })()}
                    {usageDialog.mode === "delete" && (() => {
                      const others = localOrder.filter((img) => img.id !== usageDialog.imageId);
                      if (others.length === 0) {
                        return (
                          <div
                            className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5"
                            data-testid="text-no-replacement-options"
                          >
                            {"Det finnes ingen andre produktbilder å bytte referansene til."}
                          </div>
                        );
                      }
                      return (
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="select-replace-image"
                            className="text-[12px] text-slate-700 shrink-0"
                          >
                            Erstatt med:
                          </label>
                          <select
                            id="select-replace-image"
                            value={usageDialog.replaceWithImageId}
                            onChange={(e) =>
                              setUsageDialog((s) =>
                                s ? { ...s, replaceWithImageId: e.target.value } : s,
                              )
                            }
                            className="flex-1 text-[12px] border border-slate-300 rounded px-2 py-1 bg-white"
                            data-testid="select-replace-image"
                          >
                            <option value="">{"— Ingen erstatning (la referansene bli døde) —"}</option>
                            {others.map((img, idx) => (
                              <option key={img.id} value={img.id}>
                                Bilde #{idx + 1}
                                {img.isPrimary ? " (primær)" : ""}
                                {img.alt ? ` — ${img.alt}` : ""}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })()}
                    <ul
                      className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded"
                      data-testid="list-image-usage"
                    >
                      {usageDialog.usages.map((u) => (
                        <li
                          key={`${u.entityType}:${u.entityId}`}
                          className="px-3 py-2 flex items-center justify-between gap-3"
                          data-testid={`usage-item-${u.entityType}-${u.entityId}`}
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-slate-800 truncate">
                              {u.entityName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {entityTypeLabel(u.entityType)} · {u.location}
                            </div>
                          </div>
                          {u.url && (
                            <a
                              href={u.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] text-amber-700 hover:underline shrink-0"
                              data-testid={`link-usage-${u.entityType}-${u.entityId}`}
                            >
                              {"Åpne →"}
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-image">
              {usageDialog?.mode === "view" ? "Lukk" : "Avbryt"}
            </AlertDialogCancel>
            {usageDialog?.mode !== "view" && (
              <AlertDialogAction
                onClick={confirmDelete}
                disabled={!usageDialog || usageDialog.status === "loading"}
                className={
                  usageDialog && usageDialog.usages.length > 0
                    ? "bg-rose-600 hover:bg-rose-700"
                    : undefined
                }
                data-testid="button-confirm-delete-image"
              >
                {usageDialog && usageDialog.usages.length > 0
                  ? usageDialog.replaceWithImageId
                    ? "Bytt og slett"
                    : "Slett likevel"
                  : "Slett bilde"}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default ProductImagesPanel;
