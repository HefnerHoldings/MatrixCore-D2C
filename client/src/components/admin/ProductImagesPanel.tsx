// Task #898 — Admin-panel for produktbilder med dra-og-slipp.
//
// Henter eksisterende bilder fra `GET /api/admin/products/:id/images`,
// lar admin endre rekkefølgen via @dnd-kit/sortable og lagrer den nye
// rekkefølgen til `PUT /api/admin/products/:id/images/reorder`. Mens
// reorder-mutasjonen pågår viser vi den optimistiske rekkefølgen og
// disabler dra-og-slipp; ved feil rulles lokal state tilbake til det
// serveren returnerte sist.
//
// Komponenten er selvstendig og kan dropses inn hvor som helst i admin
// (vi bruker den fra `ProduktDetaljDrawer`). Den kaller IKKE primær-
// eller slett-endepunktene — det er ute av scope for denne tasken,
// men knappene viser primær-flagget visuelt.

import { useEffect, useMemo, useState } from "react";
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

function SortableTile({ image, disabled }: { image: ProductImageRecord; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: image.id,
    disabled,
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
      {...attributes}
      {...listeners}
      className={`relative aspect-square rounded-md border ${image.isPrimary ? "border-amber-500" : "border-slate-200"} bg-slate-50 overflow-hidden ${disabled ? "cursor-wait" : "cursor-grab active:cursor-grabbing"}`}
      data-testid={`tile-product-image-${image.id}`}
    >
      <img
        src={image.url}
        alt={image.alt ?? ""}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        draggable={false}
        loading="lazy"
      />
      {image.isPrimary && (
        <span
          className="absolute top-1 left-1 text-[9px] uppercase tracking-wider bg-amber-500 text-white rounded px-1.5 py-0.5 font-semibold"
          data-testid={`badge-primary-${image.id}`}
        >
          Primær
        </span>
      )}
    </div>
  );
}

export function ProductImagesPanel({ productId }: { productId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const queryKey = useMemo(() => [`/api/admin/products/${productId}/images`], [productId]);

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
    // Vi vil bare re-syncke når serveren faktisk gir oss noe nytt — JSON-
    // sammenligningen unngår at lokal drag-state overskrives på hver
    // refetch som returnerer samme rekkefølge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(serverImages.map((i) => i.id))]);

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
      // Rull tilbake til det serveren tror er sant.
      setLocalOrder(serverImages);
      toast({
        title: "Kunne ikke lagre rekkefølgen",
        description: err.message || "Ukjent feil — prøv igjen.",
        variant: "destructive",
      });
      // Refetch for å få gjeldende sannhet hvis 409/refetch-tilfellet traff.
      queryClient.invalidateQueries({ queryKey });
    },
  });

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
  if (localOrder.length === 0) {
    return (
      <div className="text-[12px] text-slate-500" data-testid="text-product-images-empty">
        Ingen bilder lastet opp ennå.
      </div>
    );
  }

  const isSaving = reorderMutation.isPending;
  return (
    <div data-testid="panel-product-images">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">
          Bilder · {localOrder.length}
        </div>
        <div className="text-[10px] text-slate-400" data-testid="text-product-images-hint">
          {isSaving ? "Lagrer rekkefølge…" : "Dra for å endre rekkefølgen"}
        </div>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={localOrder.map((i) => i.id)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-4 gap-2" data-testid="grid-product-images">
            {localOrder.map((img) => (
              <SortableTile key={img.id} image={img} disabled={isSaving} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}

export default ProductImagesPanel;
