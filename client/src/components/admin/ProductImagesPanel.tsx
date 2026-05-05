// Task #898 — Admin-panel for produktbilder med dra-og-slipp.
// Task #948 — Utvidet med upload, sett-primær og slett-knapper.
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

export interface ProductImageRecord {
  id: string;
  productId: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
  sortOrder: number;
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
  onSetPrimary,
  onDelete,
  busy,
}: {
  image: ProductImageRecord;
  disabled: boolean;
  onSetPrimary: (id: string) => void;
  onDelete: (id: string) => void;
  busy: boolean;
}) {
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
        aria-label="Dra for å endre rekkefølgen"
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
          Primær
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
            Sett primær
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
          Slett
        </button>
      </div>
    </div>
  );
}

export function ProductImagesPanel({ productId }: { productId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const queryKey = useMemo(() => [`/api/admin/products/${productId}/images`], [productId]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const listQuery = useQuery<ListResponse>({
    queryKey,
    enabled: Boolean(productId),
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
      toast({ title: "Rekkefølgen er lagret", description: `${data.updated} bilder oppdatert.` });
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

  const deleteMutation = useMutation<void, Error, string, { previous?: ListResponse }>({
    mutationFn: async (imageId: string) => {
      await apiRequest(
        "DELETE",
        `/api/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`,
      );
    },
    onMutate: async (imageId) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListResponse>(queryKey);
      const optimistic = (previous?.images ?? localOrder).filter((img) => img.id !== imageId);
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
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke registrere bilde",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
    },
  });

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
    addImageMutation.mutate({ url: uploaded.objectPath, alt: file.name });
  }

  function handleSetPrimary(imageId: string) {
    setPrimaryMutation.mutate(imageId);
  }

  function handleDelete(imageId: string) {
    if (!window.confirm("Er du sikker på at du vil slette dette bildet?")) return;
    deleteMutation.mutate(imageId);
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
    setPrimaryMutation.isPending || deleteMutation.isPending || addImageMutation.isPending;
  const isAddingImage = isUploading || addImageMutation.isPending;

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
        </div>
        <div className="flex items-center gap-2">
          <div className="text-[10px] text-slate-400" data-testid="text-product-images-hint">
            {isSavingReorder ? "Lagrer rekkefølge…" : "Dra for å endre rekkefølgen"}
          </div>
          {uploadButton}
        </div>
      </div>
      {localOrder.length === 0 ? (
        <div
          className="text-[12px] text-slate-500 border border-dashed border-slate-200 rounded-md p-4 text-center"
          data-testid="text-product-images-empty"
        >
          Ingen bilder lastet opp ennå. Klikk «Last opp bilde» for å legge til det første.
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={localOrder.map((i) => i.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-4 gap-2" data-testid="grid-product-images">
              {localOrder.map((img) => (
                <SortableTile
                  key={img.id}
                  image={img}
                  disabled={isSavingReorder}
                  busy={tileBusy}
                  onSetPrimary={handleSetPrimary}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}

export default ProductImagesPanel;
