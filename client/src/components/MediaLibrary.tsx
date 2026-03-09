import { useState, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { 
  Image as ImageIcon, 
  Video, 
  Upload, 
  Trash2, 
  Search, 
  Sparkles,
  X,
  Check,
  Edit,
  Copy,
  Target,
  FileText,
  Link2,
  AlertCircle,
  Camera
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { useUpload } from "@/hooks/use-upload";
import { PexelsPanel } from "@/components/admin/PexelsPanel";

interface MediaAsset {
  id: string;
  type: string;
  filename: string;
  originalName: string | null;
  mimeType: string | null;
  size: number | null;
  objectPath: string;
  url: string | null;
  altText: string | null;
  title: string | null;
  description: string | null;
  width: number | null;
  height: number | null;
  aiGenerated: boolean;
  focalPointX: number | null;
  focalPointY: number | null;
  cropData: string | null;
  createdAt: string;
}

interface MediaUsage {
  id: string;
  mediaAssetId: string;
  usageType: string;
  entityId: string;
  entityType: string;
  entityName?: string;
  createdAt: string;
}

interface MediaLibraryProps {
  onSelect?: (asset: MediaAsset) => void;
  selectionMode?: boolean;
}

export function MediaLibrary({ onSelect, selectionMode = false }: MediaLibraryProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "image" | "video">("all");
  const [editingAsset, setEditingAsset] = useState<MediaAsset | null>(null);
  const [altText, setAltText] = useState("");
  const [title, setTitle] = useState("");
  const [focalPointX, setFocalPointX] = useState(50);
  const [focalPointY, setFocalPointY] = useState(50);
  const [showAiImageDialog, setShowAiImageDialog] = useState(false);
  const [aiImagePrompt, setAiImagePrompt] = useState("");
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [showPexelsDialog, setShowPexelsDialog] = useState(false);
  const [activeTab, setActiveTab] = useState<"info" | "focal" | "usage">("info");
  const focalPointRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const { uploadFile, isUploading, progress } = useUpload({
    onSuccess: (response) => {
      queryClient.invalidateQueries({ queryKey: ["media-assets"] });
    },
  });

  const { data: assets = [], isLoading } = useQuery<MediaAsset[]>({
    queryKey: ["media-assets", filterType, searchQuery],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterType !== "all") params.set("type", filterType);
      if (searchQuery) params.set("search", searchQuery);
      const res = await fetch(`/api/media?${params}`);
      return res.json();
    },
  });

  const updateAssetMutation = useMutation({
    mutationFn: async ({ id, altText, title, focalPointX, focalPointY }: { 
      id: string; 
      altText: string; 
      title: string;
      focalPointX?: number;
      focalPointY?: number;
    }) => {
      const res = await fetch(`/api/media/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ altText, title, focalPointX, focalPointY }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["media-assets"] });
      setEditingAsset(null);
    },
  });

  const { data: usageData = [] } = useQuery<MediaUsage[]>({
    queryKey: ["media-usage", editingAsset?.id],
    queryFn: async () => {
      if (!editingAsset) return [];
      const res = await fetch(`/api/media/${editingAsset.id}/usage`);
      return res.json();
    },
    enabled: !!editingAsset && activeTab === "usage",
  });

  const deleteAssetMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/media/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["media-assets"] });
    },
  });

  const generateAltTextMutation = useMutation({
    mutationFn: async (assetId: string) => {
      const res = await fetch(`/api/media/${assetId}/generate-alt`, { method: "POST" });
      return res.json();
    },
    onSuccess: (data, assetId) => {
      queryClient.invalidateQueries({ queryKey: ["media-assets"] });
      if (editingAsset && editingAsset.id === assetId) {
        setAltText(data.altText);
      }
    },
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await uploadFile(file);
    }
    e.target.value = "";
  };

  const [aiImageError, setAiImageError] = useState<string | null>(null);

  const handleGenerateAiImage = async () => {
    if (!aiImagePrompt.trim()) return;
    
    setIsGeneratingImage(true);
    setAiImageError(null);
    try {
      const res = await fetch("/api/media/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: aiImagePrompt }),
      });
      
      if (res.ok) {
        queryClient.invalidateQueries({ queryKey: ["media-assets"] });
        setShowAiImageDialog(false);
        setAiImagePrompt("");
      } else {
        const data = await res.json();
        setAiImageError(data.error || "Kunne ikke generere bilde");
      }
    } catch (error) {
      console.error("Failed to generate image:", error);
      setAiImageError("Kunne ikke generere bilde");
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleAssetClick = (asset: MediaAsset) => {
    if (selectionMode && onSelect) {
      onSelect(asset);
    } else {
      setEditingAsset(asset);
      setAltText(asset.altText || "");
      setTitle(asset.title || "");
      setFocalPointX(asset.focalPointX ?? 50);
      setFocalPointY(asset.focalPointY ?? 50);
      setActiveTab("info");
    }
  };

  const handleFocalPointClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    setFocalPointX(Math.max(0, Math.min(100, x)));
    setFocalPointY(Math.max(0, Math.min(100, y)));
  }, []);

  const getAssetUrl = (asset: MediaAsset) => {
    if (asset.url) return asset.url;
    return asset.objectPath;
  };

  const copyUrl = (url: string) => {
    navigator.clipboard.writeText(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <div className="flex-1 relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Søk i mediebibliotek..."
            className="pl-10"
            data-testid="input-media-search"
          />
        </div>

        <div className="flex items-center gap-2">
          {(["all", "image", "video"] as const).map((type) => (
            <button
              key={type}
              onClick={() => setFilterType(type)}
              className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                filterType === type
                  ? "bg-[#D4AF37] text-black font-medium"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
              data-testid={`button-filter-${type}`}
            >
              {type === "all" ? "Alle" : type === "image" ? "Bilder" : "Video"}
            </button>
          ))}
        </div>

        <Button
          onClick={() => setShowPexelsDialog(true)}
          variant="outline"
          className="gap-2 border-stone-300"
          data-testid="button-open-pexels"
        >
          <Camera size={16} />
          Pexels
        </Button>

        <Button
          onClick={() => setShowAiImageDialog(true)}
          variant="outline"
          className="gap-2"
          data-testid="button-generate-ai-image"
        >
          <Sparkles size={16} />
          AI-bilde
        </Button>

        <label>
          <input
            type="file"
            accept="image/*,video/*"
            onChange={handleFileUpload}
            className="hidden"
            disabled={isUploading}
          />
          <Button asChild disabled={isUploading} data-testid="button-upload-media">
            <span className="gap-2 cursor-pointer">
              <Upload size={16} />
              {isUploading ? `${progress}%` : "Last opp"}
            </span>
          </Button>
        </label>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="aspect-square bg-stone-100 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : assets.length === 0 ? (
        <div className="text-center py-12 text-stone-500">
          <ImageIcon size={48} className="mx-auto mb-4 text-stone-500" />
          <p>Ingen mediefiler ennå</p>
          <p className="text-sm">Last opp bilder eller videoer for å komme i gang</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {assets.map((asset) => (
            <div
              key={asset.id}
              onClick={() => handleAssetClick(asset)}
              className={`group relative aspect-square bg-stone-100 rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-[#D4AF37] transition-all ${
                selectionMode ? "hover:opacity-90" : ""
              }`}
              data-testid={`media-item-${asset.id}`}
            >
              {asset.type === "image" ? (
                <img
                  src={getAssetUrl(asset)}
                  alt={asset.altText || asset.filename}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-stone-800">
                  <Video size={32} className="text-white" />
                </div>
              )}

              {asset.aiGenerated && (
                <div className="absolute top-2 left-2 px-2 py-0.5 bg-purple-500 text-white text-xs rounded">
                  AI
                </div>
              )}

              {!asset.altText && asset.type === "image" && (
                <div className="absolute top-2 right-2 px-2 py-0.5 bg-yellow-500 text-black text-xs rounded">
                  Mangler alt
                </div>
              )}

              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                {selectionMode ? (
                  <div className="p-2 bg-[#D4AF37] rounded-full">
                    <Check size={20} className="text-black" />
                  </div>
                ) : (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingAsset(asset);
                        setAltText(asset.altText || "");
                        setTitle(asset.title || "");
                        setFocalPointX(asset.focalPointX ?? 50);
                        setFocalPointY(asset.focalPointY ?? 50);
                        setActiveTab("info");
                      }}
                      className="p-2 bg-white rounded-full hover:bg-stone-100"
                      data-testid={`button-edit-media-${asset.id}`}
                    >
                      <Edit size={16} />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm("Slett dette bildet?")) {
                          deleteAssetMutation.mutate(asset.id);
                        }
                      }}
                      className="p-2 bg-white rounded-full hover:bg-red-100"
                    >
                      <Trash2 size={16} className="text-red-500" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Asset Dialog */}
      <Dialog open={!!editingAsset && !selectionMode} onOpenChange={() => setEditingAsset(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Rediger mediefil</DialogTitle>
          </DialogHeader>
          {editingAsset && (
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)} className="w-full">
              <TabsList className="grid w-full grid-cols-3 mb-4">
                <TabsTrigger value="info" className="flex items-center gap-2">
                  <FileText size={14} />
                  Info
                </TabsTrigger>
                <TabsTrigger value="focal" className="flex items-center gap-2" disabled={editingAsset.type !== "image"}>
                  <Target size={14} />
                  Fokuspunkt
                </TabsTrigger>
                <TabsTrigger value="usage" className="flex items-center gap-2">
                  <Link2 size={14} />
                  Brukt i
                </TabsTrigger>
              </TabsList>

              <TabsContent value="info" className="space-y-4">
                <div className="aspect-video bg-stone-100 rounded-lg overflow-hidden">
                  {editingAsset.type === "image" ? (
                    <img
                      src={getAssetUrl(editingAsset)}
                      alt={editingAsset.altText || ""}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <video src={getAssetUrl(editingAsset)} controls className="w-full h-full" />
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Tittel
                  </label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Bildetittel"
                    data-testid="input-media-title"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-medium text-stone-700 flex items-center gap-2">
                      Alt-tekst (for SEO og tilgjengelighet)
                      {!altText && (
                        <span className="inline-flex items-center gap-1 text-amber-600 text-xs">
                          <AlertCircle size={12} />
                          Påkrevd
                        </span>
                      )}
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => generateAltTextMutation.mutate(editingAsset.id)}
                      disabled={generateAltTextMutation.isPending}
                      className="gap-1 text-xs"
                      data-testid="button-generate-alt"
                    >
                      <Sparkles size={12} />
                      {generateAltTextMutation.isPending ? "Genererer..." : "AI-generer"}
                    </Button>
                  </div>
                  <Textarea
                    value={altText}
                    onChange={(e) => setAltText(e.target.value)}
                    placeholder="Beskrivende tekst for skjermlesere og søkemotorer"
                    rows={3}
                    className={!altText ? "border-amber-300 focus:border-amber-500" : ""}
                    data-testid="input-media-alt"
                  />
                </div>

                <div className="flex items-center gap-2 p-3 bg-stone-50 rounded-lg">
                  <code className="flex-1 text-xs text-stone-600 truncate">
                    {getAssetUrl(editingAsset)}
                  </code>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => copyUrl(getAssetUrl(editingAsset))}
                  >
                    <Copy size={14} />
                  </Button>
                </div>

                {editingAsset.width && editingAsset.height && (
                  <div className="text-xs text-stone-500">
                    Dimensjoner: {editingAsset.width} × {editingAsset.height}px
                    {editingAsset.size && ` • ${(editingAsset.size / 1024).toFixed(1)} KB`}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="focal" className="space-y-4">
                <div className="text-sm text-stone-600 mb-2">
                  Klikk på bildet for å sette fokuspunktet. Dette brukes for automatisk beskjæring.
                </div>
                <div 
                  ref={focalPointRef}
                  className="relative aspect-video bg-stone-100 rounded-lg overflow-hidden cursor-crosshair"
                  onClick={handleFocalPointClick}
                  data-testid="focal-point-editor"
                >
                  <img
                    src={getAssetUrl(editingAsset)}
                    alt={editingAsset.altText || ""}
                    className="w-full h-full object-contain pointer-events-none"
                  />
                  <div 
                    className="absolute w-8 h-8 -ml-4 -mt-4 rounded-full border-4 border-[#D4AF37] bg-[#D4AF37]/30 pointer-events-none shadow-lg"
                    style={{ left: `${focalPointX}%`, top: `${focalPointY}%` }}
                  >
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Target size={14} className="text-[#D4AF37]" />
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-4 text-sm text-stone-600">
                  <span>X: {focalPointX}%</span>
                  <span>Y: {focalPointY}%</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { setFocalPointX(50); setFocalPointY(50); }}
                  >
                    Tilbakestill
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="usage" className="space-y-4">
                <div className="text-sm text-stone-600 mb-2">
                  Se hvor denne mediefilen er brukt i innholdet.
                </div>
                {usageData.length === 0 ? (
                  <div className="text-center py-8 text-stone-500">
                    <Link2 size={32} className="mx-auto mb-2" />
                    <p>Ikke brukt noe sted ennå</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {usageData.map((usage) => (
                      <div key={usage.id} className="flex items-center justify-between p-3 bg-stone-50 rounded-lg">
                        <div>
                          <div className="font-medium text-sm">{usage.entityName || usage.entityId}</div>
                          <div className="text-xs text-stone-500">
                            {usage.entityType === 'article' ? 'Artikkel' : 
                             usage.entityType === 'category' ? 'Kategori' : 'Side'}
                            {' • '}
                            {usage.usageType === 'article_featured' ? 'Fremhevet bilde' :
                             usage.usageType === 'article_content' ? 'I innhold' :
                             usage.usageType}
                          </div>
                        </div>
                        <a 
                          href={usage.entityType === 'article' ? `/admin?tab=articles` : '#'}
                          className="text-xs text-[#D4AF37] hover:underline"
                        >
                          Vis →
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <div className="flex justify-end gap-2 pt-4 border-t mt-4">
                <Button variant="outline" onClick={() => setEditingAsset(null)}>
                  Avbryt
                </Button>
                <Button
                  onClick={() => updateAssetMutation.mutate({
                    id: editingAsset.id,
                    altText,
                    title,
                    focalPointX,
                    focalPointY,
                  })}
                  disabled={!altText.trim()}
                  className="flex items-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium"
                  data-testid="button-save-media"
                >
                  <Check size={16} />
                  Lagre
                </Button>
              </div>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showPexelsDialog} onOpenChange={setShowPexelsDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Camera size={20} className="text-[#D4AF37]" />
              Pexels mediearkiv
            </DialogTitle>
          </DialogHeader>
          <PexelsPanel
            mode="both"
            onSelectImage={(url, alt) => {
              queryClient.invalidateQueries({ queryKey: ["media-assets"] });
              setShowPexelsDialog(false);
            }}
            onSelectVideo={(url) => {
              queryClient.invalidateQueries({ queryKey: ["media-assets"] });
              setShowPexelsDialog(false);
            }}
          />
        </DialogContent>
      </Dialog>

      {/* AI Image Generation Dialog */}
      <Dialog open={showAiImageDialog} onOpenChange={setShowAiImageDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles size={20} className="text-[#D4AF37]" />
              Generer AI-bilde
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">
                Beskriv bildet du vil lage
              </label>
              <Textarea
                value={aiImagePrompt}
                onChange={(e) => setAiImagePrompt(e.target.value)}
                placeholder="f.eks. En solbrun kvinne som nyter solen på en strand, naturlig stil, varme farger"
                rows={4}
                data-testid="input-ai-image-prompt"
              />
            </div>

            {aiImageError && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-sm">
                {aiImageError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowAiImageDialog(false)}>
                Avbryt
              </Button>
              <Button
                onClick={handleGenerateAiImage}
                disabled={isGeneratingImage || !aiImagePrompt.trim()}
                className="flex items-center gap-2 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-medium"
                data-testid="button-generate-image"
              >
                <Sparkles size={16} className={isGeneratingImage ? "animate-spin" : ""} />
                {isGeneratingImage ? "Genererer..." : "Generer bilde"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default MediaLibrary;
