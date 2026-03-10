import { useState, useRef, useCallback } from "react";
import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { GripVertical, ImageIcon, Plus, Trash2, X, MoveUp, MoveDown, Columns2, Columns3, LayoutGrid, Grid2x2 } from "lucide-react";

type GalleryLayout = "grid-2" | "grid-3" | "grid-4" | "full-width";
interface GalleryImage {
  src: string;
  alt: string;
  caption: string;
}

const LAYOUT_OPTIONS: { value: GalleryLayout; label: string; icon: any }[] = [
  { value: "grid-2", label: "2 kolonner", icon: Columns2 },
  { value: "grid-3", label: "3 kolonner", icon: Columns3 },
  { value: "grid-4", label: "4 kolonner", icon: Grid2x2 },
  { value: "full-width", label: "Full bredde", icon: LayoutGrid },
];

function ImageGalleryComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const layout = (node.attrs.layout || "grid-3") as GalleryLayout;
  const images: GalleryImage[] = (() => {
    try {
      const raw = node.attrs.images;
      if (Array.isArray(raw)) return raw;
      if (typeof raw === "string") return JSON.parse(raw);
      return [];
    } catch { return []; }
  })();
  const galleryTitle = (node.attrs.galleryTitle as string) || "";

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const updateImages = useCallback((newImages: GalleryImage[]) => {
    updateAttributes({ images: newImages });
  }, [updateAttributes]);

  const addImageByUrl = () => {
    const url = window.prompt("Bilde-URL:");
    if (url) {
      updateImages([...images, { src: url, alt: "", caption: "" }]);
    }
  };

  const handleFileUpload = async (files: FileList) => {
    const newImages = [...images];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!file.type.startsWith("image/")) continue;
      const formData = new FormData();
      formData.append("file", file);
      try {
        const res = await fetch("/api/admin/site-settings/upload", {
          method: "POST",
          body: formData,
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          newImages.push({ src: data.imageUrl, alt: file.name.replace(/\.[^.]+$/, ""), caption: "" });
        }
      } catch {}
    }
    updateImages(newImages);
  };

  const removeImage = (idx: number) => {
    updateImages(images.filter((_, i) => i !== idx));
  };

  const moveImage = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= images.length) return;
    const newImages = [...images];
    const [moved] = newImages.splice(fromIdx, 1);
    newImages.splice(toIdx, 0, moved);
    updateImages(newImages);
  };

  const handleDragStart = (idx: number) => {
    setDragIdx(idx);
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    setDragOverIdx(idx);
  };

  const handleDrop = (e: React.DragEvent, toIdx: number) => {
    e.preventDefault();
    if (dragIdx !== null && dragIdx !== toIdx) {
      moveImage(dragIdx, toIdx);
    }
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const handleDragEnd = () => {
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const gridCols = {
    "grid-2": "grid-cols-2",
    "grid-3": "grid-cols-3",
    "grid-4": "grid-cols-4",
    "full-width": "grid-cols-1",
  };

  return (
    <NodeViewWrapper className="my-4" data-drag-handle>
      <div
        className={`relative border ${selected ? "ring-2 ring-[#D4AF37] border-[#D4AF37]" : "border-stone-200"}`}
        data-testid="widget-image-gallery"
      >
        <div className="flex items-center justify-between px-3 py-2 bg-stone-50 border-b border-stone-200">
          <div className="flex items-center gap-2">
            <ImageIcon size={14} className="text-[#D4AF37]" />
            <input
              type="text"
              value={galleryTitle}
              onChange={(e) => updateAttributes({ galleryTitle: e.target.value })}
              placeholder="Tittel på bildeseksjon..."
              className="bg-transparent border-none outline-none text-sm font-medium text-stone-700 placeholder:text-stone-400 w-48"
              data-testid="input-gallery-title"
            />
            <span className="text-[10px] text-stone-400">{images.length} bilder</span>
          </div>
          <div className="flex items-center gap-1">
            {LAYOUT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.value}
                  onClick={() => updateAttributes({ layout: opt.value })}
                  className={`p-1.5 transition-colors ${layout === opt.value ? "text-[#D4AF37] bg-[#D4AF37]/10" : "text-stone-400 hover:text-stone-600"}`}
                  title={opt.label}
                  data-testid={`button-layout-${opt.value}`}
                >
                  <Icon size={14} />
                </button>
              );
            })}
            <div className="w-px h-4 bg-stone-200 mx-1" />
            <button
              onClick={deleteNode}
              className="p-1.5 text-stone-400 hover:text-red-500 transition-colors"
              data-testid="button-delete-gallery"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <div className={`grid ${gridCols[layout]} gap-2 p-3`}>
          {images.map((img, idx) => (
            <div
              key={idx}
              draggable
              onDragStart={() => handleDragStart(idx)}
              onDragOver={(e) => handleDragOver(e, idx)}
              onDrop={(e) => handleDrop(e, idx)}
              onDragEnd={handleDragEnd}
              className={`group relative border overflow-hidden transition-all ${
                dragIdx === idx ? "opacity-40" : ""
              } ${dragOverIdx === idx && dragIdx !== idx ? "border-[#D4AF37] ring-1 ring-[#D4AF37]" : "border-stone-200"}`}
              data-testid={`gallery-image-${idx}`}
            >
              <div className={`relative ${layout === "full-width" ? "aspect-[21/9]" : "aspect-square"}`}>
                <img src={img.src} alt={img.alt} className="w-full h-full object-cover" loading="lazy" />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors" />
                <div className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing">
                  <GripVertical size={14} className="text-white drop-shadow" />
                </div>
                <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {idx > 0 && (
                    <button onClick={() => moveImage(idx, idx - 1)} className="p-1 bg-black/60 hover:bg-black/80 text-white" data-testid={`button-move-up-${idx}`}>
                      <MoveUp size={10} />
                    </button>
                  )}
                  {idx < images.length - 1 && (
                    <button onClick={() => moveImage(idx, idx + 1)} className="p-1 bg-black/60 hover:bg-black/80 text-white" data-testid={`button-move-down-${idx}`}>
                      <MoveDown size={10} />
                    </button>
                  )}
                  <button onClick={() => removeImage(idx)} className="p-1 bg-black/60 hover:bg-red-600 text-white" data-testid={`button-remove-image-${idx}`}>
                    <Trash2 size={10} />
                  </button>
                </div>
              </div>
              <div className="p-1.5 bg-white">
                <input
                  type="text"
                  value={img.alt}
                  onChange={(e) => {
                    const newImages = [...images];
                    newImages[idx] = { ...newImages[idx], alt: e.target.value };
                    updateImages(newImages);
                  }}
                  placeholder="Alt-tekst..."
                  className="w-full text-[10px] text-stone-500 bg-transparent border-none outline-none placeholder:text-stone-300"
                  data-testid={`input-image-alt-${idx}`}
                />
                <input
                  type="text"
                  value={img.caption}
                  onChange={(e) => {
                    const newImages = [...images];
                    newImages[idx] = { ...newImages[idx], caption: e.target.value };
                    updateImages(newImages);
                  }}
                  placeholder="Bildetekst..."
                  className="w-full text-[10px] text-stone-600 bg-transparent border-none outline-none placeholder:text-stone-300 italic"
                  data-testid={`input-image-caption-${idx}`}
                />
              </div>
            </div>
          ))}

          <div
            className={`flex flex-col items-center justify-center border-2 border-dashed border-stone-200 hover:border-[#D4AF37] transition-colors cursor-pointer ${
              layout === "full-width" ? "aspect-[21/9]" : "aspect-square"
            }`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer.files?.length) {
                handleFileUpload(e.dataTransfer.files);
              }
            }}
            data-testid="button-add-gallery-image"
          >
            <Plus size={20} className="text-stone-300 mb-1" />
            <span className="text-[10px] text-stone-400">Dra & slipp eller klikk</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                addImageByUrl();
              }}
              className="mt-1.5 text-[10px] text-[#D4AF37] hover:underline"
              data-testid="button-add-image-url"
            >
              Legg til via URL
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              handleFileUpload(e.target.files);
              e.target.value = "";
            }
          }}
          data-testid="input-gallery-file-upload"
        />
      </div>
    </NodeViewWrapper>
  );
}

export const ImageGalleryExtension = Node.create({
  name: "imageGalleryWidget",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      images: { default: [] },
      layout: { default: "grid-3" },
      galleryTitle: { default: "" },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-widget="image-gallery"]',
        getAttrs: (element) => {
          const el = element as HTMLElement;
          let images: GalleryImage[] = [];
          try {
            images = JSON.parse(el.getAttribute("data-images") || "[]");
          } catch {}
          return {
            images,
            layout: el.getAttribute("data-layout") || "grid-3",
            galleryTitle: el.getAttribute("data-title") || "",
          };
        },
      },
      {
        tag: 'div.image-gallery-section',
        getAttrs: (element) => {
          const el = element as HTMLElement;
          const figures = el.querySelectorAll("figure");
          const images: GalleryImage[] = [];
          figures.forEach((fig) => {
            const img = fig.querySelector("img");
            const cap = fig.querySelector("figcaption");
            if (img) {
              images.push({
                src: img.getAttribute("src") || "",
                alt: img.getAttribute("alt") || "",
                caption: cap?.textContent || "",
              });
            }
          });
          const layoutClass = el.className || "";
          let layout: GalleryLayout = "grid-3";
          if (layoutClass.includes("cols-2")) layout = "grid-2";
          else if (layoutClass.includes("cols-4")) layout = "grid-4";
          else if (layoutClass.includes("cols-1")) layout = "full-width";
          const titleEl = el.querySelector("h3");
          return { images, layout, galleryTitle: titleEl?.textContent || "" };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const images: GalleryImage[] = (() => {
      try {
        if (Array.isArray(attrs.images)) return attrs.images;
        if (typeof attrs.images === "string") return JSON.parse(attrs.images);
        return [];
      } catch { return []; }
    })();

    if (images.length === 0) {
      return ["div", {
        "data-widget": "image-gallery",
        "data-images": "[]",
        "data-layout": attrs.layout,
        "data-title": attrs.galleryTitle,
      }];
    }

    const colsClass = {
      "grid-2": "cols-2",
      "grid-3": "cols-3",
      "grid-4": "cols-4",
      "full-width": "cols-1",
    }[attrs.layout as GalleryLayout] || "cols-3";

    const children: any[] = [];
    if (attrs.galleryTitle) {
      children.push(["h3", { style: "font-size: 1.25rem; font-weight: 600; margin-bottom: 1rem; color: #44403c;" }, attrs.galleryTitle]);
    }

    const gridChildren = images.map((img: GalleryImage) => {
      const figChildren: any[] = [
        ["img", { src: img.src, alt: img.alt, loading: "lazy", style: "width: 100%; height: 100%; object-fit: cover;" }],
      ];
      if (img.caption) {
        figChildren.push(["figcaption", { style: "text-align: center; font-size: 0.75rem; color: #78716c; padding: 0.5rem 0.25rem; font-style: italic;" }, img.caption]);
      }
      return ["figure", { style: "margin: 0; overflow: hidden;" }, ...figChildren];
    });

    children.push(["div", {
      class: `image-gallery-grid ${colsClass}`,
      style: `display: grid; grid-template-columns: repeat(${colsClass.replace("cols-", "")}, 1fr); gap: 0.75rem;`,
    }, ...gridChildren]);

    return ["div", {
      class: `image-gallery-section ${colsClass}`,
      style: "margin: 2rem 0;",
    }, ...children];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageGalleryComponent);
  },
});

export function renderImageGalleryHTML(attrs: {
  images?: GalleryImage[] | string;
  layout?: string;
  galleryTitle?: string;
}) {
  let images: GalleryImage[] = [];
  try {
    if (Array.isArray(attrs.images)) images = attrs.images;
    else if (typeof attrs.images === "string") images = JSON.parse(attrs.images);
  } catch {}

  if (images.length === 0) return "";

  const cols = {
    "grid-2": 2,
    "grid-3": 3,
    "grid-4": 4,
    "full-width": 1,
  }[attrs.layout || "grid-3"] || 3;

  const titleHtml = attrs.galleryTitle
    ? `<h3 style="font-size: 1.25rem; font-weight: 600; margin-bottom: 1rem; color: #44403c;">${attrs.galleryTitle}</h3>`
    : "";

  const imagesHtml = images.map((img) => `
    <figure style="margin: 0; overflow: hidden;">
      <img src="${img.src}" alt="${img.alt || ""}" loading="lazy" style="width: 100%; height: 100%; object-fit: cover;" />
      ${img.caption ? `<figcaption style="text-align: center; font-size: 0.75rem; color: #78716c; padding: 0.5rem 0.25rem; font-style: italic;">${img.caption}</figcaption>` : ""}
    </figure>
  `).join("");

  return `
    <div class="image-gallery-section cols-${cols}" style="margin: 2rem 0;">
      ${titleHtml}
      <div class="image-gallery-grid" style="display: grid; grid-template-columns: repeat(${cols}, 1fr); gap: 0.75rem;">
        ${imagesHtml}
      </div>
    </div>
  `;
}
