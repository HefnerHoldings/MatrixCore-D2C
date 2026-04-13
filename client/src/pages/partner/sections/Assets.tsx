import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Image, Grid, List, Search, Download, Filter, Video, CheckCircle, Loader2 } from "lucide-react";
import type { PartnerInfo } from "../PartnerPortal";

interface GalleryAsset {
  id: string;
  productId: string | null;
  category: string;
  subCategory: string | null;
  name: string;
  url: string;
  mimeType: string | null;
  fileSize: number | null;
  width: number | null;
  height: number | null;
  tags: string[];
  qualityScore: number | null;
  dominantColors: string[] | null;
  approved: boolean | null;
  createdAt: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  product: "Produkt", studio: "Studio", lifestyle: "Lifestyle", rendered: "Rendered",
  logo: "Logo", graphic: "Grafikk", video: "Video", other: "Annet",
};

export function Assets({ partner }: { partner: PartnerInfo }) {
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [previewAsset, setPreviewAsset] = useState<GalleryAsset | null>(null);

  const { data: assets = [], isLoading } = useQuery<GalleryAsset[]>({
    queryKey: ["partner-gallery"],
    queryFn: async () => {
      const res = await fetch("/api/partner/gallery");
      if (!res.ok) throw new Error("Feil ved henting av assets");
      return res.json();
    },
  });

  const filteredAssets = assets.filter(a => {
    if (categoryFilter !== "all" && a.category !== categoryFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (!a.name.toLowerCase().includes(q) && !(a.tags || []).some(t => t.toLowerCase().includes(q))) return false;
    }
    return true;
  });

  const categories = ["all", ...new Set(assets.map(a => a.category))];

  return (
    <div data-testid="section-partner-assets">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-bold text-white" data-testid="text-assets-title">Brand Assets</h2>
          <p className="text-xs text-stone-400 mt-1">Godkjente assets tilgjengelig for dine kampanjer</p>
        </div>
      </div>

      <div className="flex items-center gap-3 mb-4">
        <div className="flex-1 relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Søk i assets..."
            className="w-full pl-8 pr-3 py-2 bg-[#1a1a1a] border border-stone-700 rounded text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-[#D4AF37]"
            data-testid="input-partner-search"
          />
        </div>
        <div className="flex gap-1 bg-[#1a1a1a] border border-stone-700 rounded p-0.5">
          <button onClick={() => setViewMode("grid")} className={`p-1.5 rounded ${viewMode === "grid" ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "text-stone-500"}`} data-testid="partner-view-grid"><Grid size={14} /></button>
          <button onClick={() => setViewMode("list")} className={`p-1.5 rounded ${viewMode === "list" ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "text-stone-500"}`} data-testid="partner-view-list"><List size={14} /></button>
        </div>
      </div>

      <div className="flex gap-2 mb-4 overflow-x-auto">
        {categories.map(cat => (
          <button
            key={cat}
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
              categoryFilter === cat
                ? "bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/40"
                : "bg-[#1a1a1a] border border-stone-700 text-stone-400 hover:border-stone-500"
            }`}
            data-testid={`partner-filter-${cat}`}
          >
            {cat === "all" ? "Alle" : CATEGORY_LABELS[cat] || cat}
            <span className="ml-1 text-stone-500">({cat === "all" ? assets.length : assets.filter(a => a.category === cat).length})</span>
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 size={24} className="animate-spin text-stone-500" />
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="bg-[#1a1a1a] border border-stone-700 rounded-lg p-12 text-center">
          <Image size={40} className="mx-auto text-stone-600 mb-3" />
          <p className="text-sm text-stone-400">Ingen assets tilgjengelig.</p>
          <p className="text-xs text-stone-500 mt-1">Godkjente assets fra merkevaren vil vises her.</p>
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {filteredAssets.map(asset => (
            <div
              key={asset.id}
              className="bg-[#1a1a1a] border border-stone-700 rounded-lg overflow-hidden group cursor-pointer hover:border-stone-500 transition-colors"
              onClick={() => setPreviewAsset(asset)}
              data-testid={`partner-asset-${asset.id}`}
            >
              <div className="aspect-square bg-[#0C0C0C] flex items-center justify-center overflow-hidden relative">
                {asset.mimeType?.startsWith("video/") ? (
                  <Video size={28} className="text-stone-600" />
                ) : (
                  <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
                )}
                <div className="absolute bottom-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <a href={asset.url} download target="_blank" rel="noopener noreferrer" className="p-1.5 bg-[#D4AF37] text-black rounded" onClick={(e) => e.stopPropagation()} data-testid={`download-${asset.id}`}>
                    <Download size={10} />
                  </a>
                </div>
              </div>
              <div className="p-2">
                <p className="text-xs font-medium text-white truncate">{asset.name}</p>
                <div className="flex items-center gap-1 mt-1">
                  <span className="text-[10px] px-1.5 py-0.5 bg-stone-800 text-stone-400 rounded">{CATEGORY_LABELS[asset.category] || asset.category}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-1">
          {filteredAssets.map(asset => (
            <div key={asset.id} className="bg-[#1a1a1a] border border-stone-700 rounded p-3 flex items-center gap-3 hover:border-stone-500 transition-colors cursor-pointer" onClick={() => setPreviewAsset(asset)} data-testid={`partner-list-${asset.id}`}>
              <div className="w-12 h-12 bg-[#0C0C0C] rounded flex-shrink-0 overflow-hidden">
                {asset.mimeType?.startsWith("video/") ? <div className="flex items-center justify-center h-full"><Video size={16} className="text-stone-600" /></div> :
                <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-white truncate">{asset.name}</p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[10px] text-stone-500">{CATEGORY_LABELS[asset.category] || asset.category}</span>
                  {asset.width && asset.height && <span className="text-[10px] text-stone-600">{asset.width}×{asset.height}</span>}
                </div>
              </div>
              <a href={asset.url} download target="_blank" rel="noopener noreferrer" className="p-2 text-stone-500 hover:text-[#D4AF37]" onClick={(e) => e.stopPropagation()} data-testid={`download-list-${asset.id}`}>
                <Download size={14} />
              </a>
            </div>
          ))}
        </div>
      )}

      {previewAsset && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center" onClick={() => setPreviewAsset(null)} data-testid="partner-preview-overlay">
          <div className="bg-[#242424] rounded-lg w-full max-w-3xl max-h-[90vh] overflow-y-auto m-4" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-stone-700/50 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">{previewAsset.name}</h3>
              <div className="flex items-center gap-2">
                <a href={previewAsset.url} download target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 px-3 py-1.5 text-xs bg-[#D4AF37] text-black rounded hover:bg-[#C4A030]" data-testid="preview-download">
                  <Download size={12} /> Last ned
                </a>
                <button onClick={() => setPreviewAsset(null)} className="text-stone-500 hover:text-white">✕</button>
              </div>
            </div>
            <div className="p-4">
              <div className="bg-black rounded flex items-center justify-center min-h-[300px] mb-4">
                {previewAsset.mimeType?.startsWith("video/") ? (
                  <video src={previewAsset.url} controls className="max-w-full max-h-[400px] rounded" />
                ) : (
                  <img src={previewAsset.url} alt={previewAsset.name} className="max-w-full max-h-[400px] object-contain" />
                )}
              </div>
              <div className="grid grid-cols-2 gap-4 text-xs text-stone-400">
                <div><span className="text-stone-500">Kategori:</span> {CATEGORY_LABELS[previewAsset.category] || previewAsset.category}</div>
                {previewAsset.width && previewAsset.height && <div><span className="text-stone-500">Dimensjoner:</span> {previewAsset.width}×{previewAsset.height}</div>}
                {previewAsset.fileSize && <div><span className="text-stone-500">Størrelse:</span> {(previewAsset.fileSize / 1024).toFixed(0)} KB</div>}
                {previewAsset.mimeType && <div><span className="text-stone-500">Format:</span> {previewAsset.mimeType}</div>}
              </div>
              {previewAsset.tags && previewAsset.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1">
                  {previewAsset.tags.map((tag, i) => <span key={i} className="text-[10px] px-2 py-0.5 bg-stone-800 text-stone-400 rounded">{tag}</span>)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
