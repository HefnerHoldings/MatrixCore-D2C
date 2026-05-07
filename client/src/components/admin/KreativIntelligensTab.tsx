import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Brain, Package, BookOpen, Dna, Trophy, Lightbulb,
  Plus, Save, RefreshCw, ChevronDown, ChevronRight,
  Target, Sparkles, AlertTriangle, CheckCircle, Loader2,
  Edit2, Trash2, Eye, X, Search, Globe, Image, Upload,
  FileText, Palette, MessageSquare, ExternalLink, ArrowRight,
  Camera, Tag, Grid, List, Filter, Star, Video, Download,
  Check, Square, CheckSquare, Zap, SlidersHorizontal,
  FolderTree, Award, Cpu, Shield, BarChart3, Film,
} from "lucide-react";
import { toast } from "@/hooks/use-toast";
import BrandbookPageComponent from "./BrandbookPage";

import { useTranslation } from "react-i18next";
type IntelligenceSection = "product-profiles" | "brandbook" | "creative-dna" | "playbook" | "strategy-briefs" | "research" | "gallery" | "engines";

interface KreativIntelligensProps {
  initialSection?: string;
}

interface OverviewData {
  products: number;
  profiles: number;
  brandbooks: number;
  creativeDna: number;
  playbooks: number;
  strategyBriefs: number;
  llmRuns: number;
}

interface Product {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
}

interface ProductProfile {
  id: string;
  productId: string;
  summary: string | null;
  usps: string[];
  allowedClaims: string[];
  forbiddenClaims: string[];
  audiences: string[];
  objections: string[];
  purchaseDrivers: string[];
  visualPriorityRule: string | null;
  ingredients: Array<{ name: string; amount: string }> | null;
  priceInfo: { price: number; currency: string } | null;
}

interface BrandbookItem {
  id: string;
  productId: string | null;
  name: string;
  version: number;
}

interface BrandRuleItem {
  id: string;
  brandbookId: string;
  category: string;
  ruleType: string;
  value: unknown;
  priority: number;
  platformException: string | null;
}

interface CreativeDnaItem {
  id: string;
  variantId: string | null;
  hook: string | null;
  trigger: string | null;
  tone: string | null;
  formatPattern: string | null;
  ctaType: string | null;
  funnelStage: string | null;
  platform: string | null;
  visualPriority: string | null;
  productProminenceScore: number | null;
  educationVsDirectScore: number | null;
  trustVsAspirationScore: number | null;
}

interface PlaybookItem {
  id: string;
  productId: string;
  winningPatterns: Array<{ pattern: string; evidence: string; score: number }>;
  losingPatterns: Array<{ pattern: string; evidence: string; score: number }>;
  hookRankings: Array<{ hook: string; avgCtr: number; avgRoas: number; sampleSize: number }>;
  toneRankings: Array<{ tone: string; avgCtr: number; avgRoas: number; sampleSize: number }>;
}

interface StrategyBriefItem {
  id: string;
  productId: string | null;
  goal: string;
  funnelStage: string;
  primaryHook: string | null;
  secondaryHooks: string[];
  testVariables: string[];
  fixedVariables: string[];
  recommendedFormats: string[];
  targetAudience: string | null;
  toneDirective: string | null;
  status: string;
  createdAt: string;
}

interface ResearchScan {
  id: string;
  productId: string | null;
  domain: string;
  pages: Array<{ url: string; title: string; description: string; screenshot?: string }>;
  extractedTexts: Array<{ page: string; headings: string[]; paragraphs: string[]; ctas: string[] }>;
  extractedImages: Array<{ url: string; alt: string; page: string; type: string }>;
  brandVoiceAnalysis: {
    toneWords: string[];
    avoidWords: string[];
    voiceStyle: string;
    colorPalette: string[];
    typography: string[];
    keyMessages: string[];
    emotionalTone: string;
    targetAudienceInferred: string;
    brandPersonality: string;
    visualStyle: string;
  } | null;
  status: string;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface GalleryAsset {
  id: string;
  productId: string | null;
  category: string;
  subCategory: string | null;
  name: string;
  url: string;
  objectPath: string | null;
  mimeType: string | null;
  fileSize: number | null;
  width: number | null;
  height: number | null;
  tags: string[];
  metadata: Record<string, unknown> | null;
  sortOrder: number | null;
  canonicalReference: boolean | null;
  canonicalAngle: string | null;
  duration: number | null;
  thumbnailUrl: string | null;
  format: string | null;
  qualityScore: number | null;
  dominantColors: string[] | null;
  aiAnalysis: {
    suggestedCategory?: string;
    suggestedSubCategory?: string;
    suggestedTags?: string[];
    objectsDetected?: string[];
    dominantColors?: string[];
    qualityScore?: number;
    qualityDetails?: { resolution: string; sharpness: string; composition: string };
    description?: string;
  } | null;
  approved: boolean | null;
  createdAt: string;
}

const GALLERY_CATEGORIES: Record<string, { label: string; subCategories: string[] }> = {
  product: { label: "Produkt", subCategories: ["flaske-front", "lokk", "tablett", "etikett", "innpakning", "annet"] },
  studio: { label: "Studio", subCategories: ["pack-shot", "flatlay", "beauty", "annet"] },
  lifestyle: { label: "Lifestyle", subCategories: ["in-use", "morgen", "sol", "strand", "trening", "annet"] },
  rendered: { label: "Rendered", subCategories: ["ai-generert", "mockup", "annet"] },
  logo: { label: "Logo", subCategories: [t("kreativIntelligensTab:primaer"), t("kreativIntelligensTab:sekundaer"), "ikon", "annet"] },
  graphic: { label: "Grafikk", subCategories: ["social", "banner", "print", "annet"] },
  video: { label: "Video", subCategories: ["produkt", "testimonial", "how-to", "stories", "annet"] },
  other: { label: "Annet", subCategories: [] },
};

const CANONICAL_ANGLES = ["front", "side", "45deg", "detalj", "tablett", "top", "back"];

const sectionConfig: Array<{ id: IntelligenceSection; label: string; icon: typeof Brain }> = [
  { id: "research", label: "Research", icon: Search },
  { id: "product-profiles", label: "Produktprofiler", icon: Package },
  { id: "brandbook", label: "Brandbook", icon: BookOpen },
  { id: "gallery", label: "Galleri", icon: Image },
  { id: "creative-dna", label: "Kreativ DNA", icon: Dna },
  { id: "playbook", label: "Playbook", icon: Trophy },
  { id: "strategy-briefs", label: "Strategibriefs", icon: Lightbulb },
  { id: "engines", label: "Motorer & Quality Gate", icon: Cpu },
];

export default function KreativIntelligensTab({ initialSection }: KreativIntelligensProps) {
  const sectionMap: Record<string, IntelligenceSection> = {
    "product-profiles": "product-profiles",
    "produktprofiler": "product-profiles",
    "brandbook": "brandbook",
    "creative-dna": "creative-dna",
    "kreativ-dna": "creative-dna",
    "playbook": "playbook",
    "strategy-briefs": "strategy-briefs",
    "strategibriefs": "strategy-briefs",
    "research": "research",
    "gallery": "gallery",
    "galleri": "gallery",
    "engines": "engines",
    "motorer": "engines",
  };

  const resolveSection = (s?: string): IntelligenceSection => {
    if (!s) return "research";
    return sectionMap[s] ?? "research";
  };

  const [activeSection, setActiveSection] = useState<IntelligenceSection>(resolveSection(initialSection));

  useEffect(() => {
    setActiveSection(resolveSection(initialSection));
  }, [initialSection]);

  const { data: overview } = useQuery<OverviewData>({
    queryKey: ["creative-intelligence-overview"],
    queryFn: () => apiRequest<OverviewData>("/api/creative-intelligence/overview"),
  });

  return (
    <div data-testid="panel-kreativ-intelligens">
      <div className="flex items-center gap-3 mb-6">
        <Brain size={20} className="text-[#D4AF37]" />
        <h1 className="text-xl font-semibold text-stone-800">Kreativ Intelligens</h1>
      </div>

      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-6">
          {[
            { label: t("kreativIntelligensTab:produkter"), value: overview.products, icon: Package },
            { label: "Profiler", value: overview.profiles, icon: Target },
            { label: "Brandbooks", value: overview.brandbooks, icon: BookOpen },
            { label: "Kreativ DNA", value: overview.creativeDna, icon: Dna },
            { label: "Playbooks", value: overview.playbooks, icon: Trophy },
            { label: "Strategier", value: overview.strategyBriefs, icon: Lightbulb },
            { label: "LLM Runs", value: overview.llmRuns, icon: Sparkles },
          ].map((stat) => (
            <div key={stat.label} className="bg-white border border-stone-200 p-3" data-testid={`stat-${stat.label.toLowerCase()}`}>
              <div className="flex items-center gap-2 mb-1">
                <stat.icon size={12} className="text-stone-400" />
                <span className="text-[10px] text-stone-500 uppercase tracking-wide">{stat.label}</span>
              </div>
              <span className="text-lg font-semibold text-stone-800">{stat.value}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-1 border-b border-stone-200 mb-6 overflow-x-auto">
        {sectionConfig.map((sec) => (
          <button
            key={sec.id}
            onClick={() => setActiveSection(sec.id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeSection === sec.id
                ? "border-[#D4AF37] text-stone-800"
                : "border-transparent text-stone-500 hover:text-stone-700"
            }`}
            data-testid={`tab-${sec.id}`}
          >
            <sec.icon size={14} />
            {sec.label}
          </button>
        ))}
      </div>

      {activeSection === "research" && <ResearchSection />}
      {activeSection === "product-profiles" && <ProductProfilesSection />}
      {activeSection === "brandbook" && <BrandbookPageComponent />}
      {activeSection === "gallery" && <GallerySection />}
      {activeSection === "creative-dna" && <CreativeDnaSection />}
      {activeSection === "playbook" && <PlaybookSection />}
      {activeSection === "strategy-briefs" && <StrategyBriefsSection />}
      {activeSection === "engines" && <EnginesQualityGateSection />}
    </div>
  );
}

function EditableListField({ label, items, onChange }: { label: string; items: string[]; onChange: (items: string[]) => void }) {
  const [newItem, setNewItem] = useState("");
  return (
    <div>
      <span className="text-xs text-stone-500 uppercase tracking-wide">{label}</span>
      <div className="mt-1 space-y-1">
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-1">
            <input
              type="text"
              value={item}
              onChange={(e) => {
                const updated = [...items];
                updated[i] = e.target.value;
                onChange(updated);
              }}
              className="flex-1 text-xs px-2 py-1 border border-stone-200 bg-white text-stone-700 focus:border-[#D4AF37] focus:outline-none"
              data-testid={`edit-${label.toLowerCase()}-${i}`}
            />
            <button
              onClick={() => onChange(items.filter((_, idx) => idx !== i))}
              className="p-0.5 text-stone-400 hover:text-stone-500"
              data-testid={`remove-${label.toLowerCase()}-${i}`}
            >
              <X size={10} />
            </button>
          </div>
        ))}
        <div className="flex items-center gap-1 mt-1">
          <input
            type="text"
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            placeholder={ t("kreativIntelligensTab:nyLabeltolowercase", { labeltoLowerCase: label.toLowerCase() })}
            className="flex-1 text-xs px-2 py-1 border border-stone-200 bg-stone-50 text-stone-600 placeholder:text-stone-400 focus:border-[#D4AF37] focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === "Enter" && newItem.trim()) {
                onChange([...items, newItem.trim()]);
                setNewItem("");
              }
            }}
            data-testid={`add-${label.toLowerCase()}-input`}
          />
          <button
            onClick={() => { if (newItem.trim()) { onChange([...items, newItem.trim()]); setNewItem(""); } }}
            className="p-1 text-stone-400 hover:text-[#D4AF37]"
            data-testid={`add-${label.toLowerCase()}-button`}
          >
            <Plus size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}

function ResearchSection() {
  const queryClient = useQueryClient();
  const [domain, setDomain] = useState("betakaroten.plus");
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);
  const [activeResultTab, setActiveResultTab] = useState<"voice" | "pages" | "images" | "texts">("voice");

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ["ci-products"],
    queryFn: () => apiRequest<Product[]>("/api/creative-intelligence/products"),
  });

  const { data: scans = [], isLoading } = useQuery<ResearchScan[]>({
    queryKey: ["ci-research-scans"],
    queryFn: () => apiRequest<ResearchScan[]>("/api/creative-intelligence/research/scans"),
  });

  const { data: brandbooks = [] } = useQuery<BrandbookItem[]>({
    queryKey: ["ci-brandbooks"],
    queryFn: () => apiRequest<BrandbookItem[]>("/api/creative-intelligence/brandbooks"),
  });

  const scanMutation = useMutation({
    mutationFn: (data: { domain: string; productId?: string }) =>
      apiRequest<ResearchScan>("/api/creative-intelligence/research/scan", { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: (scan) => {
      queryClient.invalidateQueries({ queryKey: ["ci-research-scans"] });
      setSelectedScanId(scan.id);
      if (scan.status === "failed") {
        toast({ title: "Skanning mislyktes", description: scan.error || "Noe gikk galt under skanningen", variant: "destructive" });
      } else {
        toast({ title: t("kreativIntelligensTab:skanningFullfoert") });
      }
    },
    onError: () => toast({ title: "Feil", description: "Skanningen feilet", variant: "destructive" }),
  });

  const applyMutation = useMutation({
    mutationFn: (data: { scanId: string; brandbookId: string }) =>
      apiRequest("/api/creative-intelligence/research/apply-to-brandbook", { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-brand-rules"] });
      toast({ title: t("kreativIntelligensTab:reglerOverfoertTilBrandbook") });
    },
    onError: () => toast({ title: "Feil", description: t("kreativIntelligensTab:kunneIkkeOverfoereRegler"), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/creative-intelligence/research/scans/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-research-scans"] });
      setSelectedScanId(null);
      toast({ title: "Skanning slettet" });
    },
  });

  const selectedScan = scans.find(s => s.id === selectedScanId);

  return (
    <div data-testid="section-research">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">Brand Research</h2>
      </div>

      <div className="bg-white border border-stone-200 p-4 mb-6" data-testid="research-scan-form">
        <div className="flex items-center gap-3 mb-3">
          <Globe size={16} className="text-[#D4AF37]" />
          <span className="text-sm font-medium text-stone-700">Skann nettsted</span>
        </div>
        <p className="text-xs text-stone-500 mb-3">
          AI-en crawler alle sider under domenet, henter tekster, bilder, logoer, og bygger automatisk en brand voice-profil og brandbook-forslag.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="f.eks. betakaroten.plus"
            className="flex-1 text-sm px-3 py-2 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
            data-testid="input-research-domain"
          />
          <select
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="text-xs px-2 py-2 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
            data-testid="select-research-product"
          >
            <option value="">{t("kreativIntelligensTab:alleProdukter")}</option>
            {products.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button
            onClick={() => scanMutation.mutate({ domain, productId: selectedProductId || undefined })}
            disabled={!domain || scanMutation.isPending}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50 transition-colors"
            data-testid="button-start-scan"
          >
            {scanMutation.isPending ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Skanner...
              </>
            ) : (
              <>
                <Search size={14} />
                Start skanning
              </>
            )}
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={20} className="animate-spin text-stone-400" />
        </div>
      ) : scans.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Search size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">{t("kreativIntelligensTab:ingenSkanningerUtfoertEnnaa")}</p>
          <p className="text-xs text-stone-400 mt-1">{t("kreativIntelligensTab:skrivInnDomenetDittOg")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="space-y-2">
            {scans.map((scan) => (
              <button
                key={scan.id}
                onClick={() => { setSelectedScanId(scan.id); setActiveResultTab("voice"); }}
                className={`w-full text-left p-3 border transition-colors ${
                  selectedScanId === scan.id
                    ? "border-[#D4AF37] bg-[#D4AF37]/5"
                    : "border-stone-200 bg-white hover:border-stone-300"
                }`}
                data-testid={`scan-card-${scan.id}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-stone-700">{scan.domain}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 ${
                    scan.status === "completed" ? "bg-stone-100 text-stone-700" :
                    scan.status === "failed" ? "bg-stone-100 text-stone-600" :
                    scan.status === "scanning" || scan.status === "analyzing" ? "bg-stone-100 text-stone-600" :
                    "bg-stone-100 text-stone-600"
                  }`}>{scan.status}</span>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-stone-400">
                  <span>{scan.pages?.length || 0} sider</span>
                  <span>{scan.extractedImages?.length || 0} bilder</span>
                  <span>{new Date(scan.createdAt).toLocaleDateString("nb-NO")}</span>
                </div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-3">
            {selectedScan ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex gap-1">
                    {(["voice", "pages", "images", "texts"] as const).map(tab => (
                      <button
                        key={tab}
                        onClick={() => setActiveResultTab(tab)}
                        className={`px-3 py-1.5 text-xs font-medium border transition-colors ${
                          activeResultTab === tab
                            ? "border-[#D4AF37] bg-[#D4AF37]/10 text-stone-800"
                            : "border-stone-200 bg-white text-stone-500 hover:border-stone-300"
                        }`}
                        data-testid={`result-tab-${tab}`}
                      >
                        {tab === "voice" ? "Brand Voice" : tab === "pages" ? "Sider" : tab === "images" ? "Bilder" : "Tekster"}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedScan.status === "completed" && brandbooks.length > 0 && (
                      <button
                        onClick={() => applyMutation.mutate({ scanId: selectedScan.id, brandbookId: brandbooks[0].id })}
                        disabled={applyMutation.isPending}
                        className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
                        data-testid="button-apply-to-brandbook"
                      >
                        {applyMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <ArrowRight size={10} />}
                        {t("kreativIntelligensTab:overfoerTilBrandbook")}
                      </button>
                    )}
                    <button
                      onClick={() => deleteMutation.mutate(selectedScan.id)}
                      className="p-1.5 text-stone-400 hover:text-stone-500"
                      data-testid={`delete-scan-${selectedScan.id}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {activeResultTab === "voice" && selectedScan.brandVoiceAnalysis && (
                  <BrandVoiceDisplay analysis={selectedScan.brandVoiceAnalysis} />
                )}

                {activeResultTab === "pages" && (
                  <div className="space-y-2">
                    {selectedScan.pages?.map((page, i) => (
                      <div key={i} className="bg-white border border-stone-200 p-3" data-testid={`page-${i}`}>
                        <div className="flex items-center gap-2 mb-1">
                          <FileText size={12} className="text-stone-400" />
                          <span className="text-xs font-medium text-stone-700">{page.title || "(Uten tittel)"}</span>
                        </div>
                        <a href={page.url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-[#D4AF37] hover:underline flex items-center gap-1">
                          {page.url} <ExternalLink size={8} />
                        </a>
                        {page.description && <p className="text-xs text-stone-500 mt-1">{page.description}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {activeResultTab === "images" && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {selectedScan.extractedImages?.map((img, i) => (
                      <div key={i} className="bg-white border border-stone-200 overflow-hidden" data-testid={`image-${i}`}>
                        <div className="aspect-square bg-stone-100 flex items-center justify-center overflow-hidden">
                          <img
                            src={img.url}
                            alt={img.alt}
                            className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                          />
                        </div>
                        <div className="p-2">
                          <span className={`text-[10px] px-1.5 py-0.5 ${
                            img.type === "logo" ? "bg-[#D4AF37]/15 text-[#1C1C1C]" :
                            img.type === "product" ? "bg-stone-100 text-stone-700" :
                            "bg-stone-100 text-stone-600"
                          }`}>{img.type}</span>
                          {img.alt && <p className="text-[10px] text-stone-500 mt-1 truncate">{img.alt}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activeResultTab === "texts" && (
                  <div className="space-y-3">
                    {selectedScan.extractedTexts?.slice(0, 10).map((t, i) => (
                      <div key={i} className="bg-white border border-stone-200 p-3" data-testid={`text-extract-${i}`}>
                        <a href={t.page} target="_blank" rel="noopener noreferrer" className="text-[10px] text-[#D4AF37] hover:underline flex items-center gap-1 mb-2">
                          {t.page} <ExternalLink size={8} />
                        </a>
                        {t.headings.length > 0 && (
                          <div className="mb-2">
                            <span className="text-[10px] text-stone-400 uppercase">Overskrifter</span>
                            <div className="mt-1 space-y-0.5">
                              {t.headings.slice(0, 8).map((h, j) => (
                                <p key={j} className="text-xs text-stone-700">{h}</p>
                              ))}
                            </div>
                          </div>
                        )}
                        {t.ctas.length > 0 && (
                          <div>
                            <span className="text-[10px] text-stone-400 uppercase">CTAer</span>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {t.ctas.map((c, j) => (
                                <span key={j} className="text-[10px] px-2 py-0.5 bg-[#D4AF37]/10 text-[#1C1C1C] border border-[#D4AF37]/30">{c}</span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {activeResultTab === "voice" && !selectedScan.brandVoiceAnalysis && (
                  <div className="bg-white border border-stone-200 p-8 text-center">
                    <MessageSquare size={32} className="mx-auto text-stone-300 mb-3" />
                    <p className="text-sm text-stone-500">
                      {selectedScan.status === "completed" ? "Ingen brand voice-analyse tilgjengelig." : t("kreativIntelligensTab:skanningenPaagaar")}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-stone-200 p-8 text-center">
                <Globe size={32} className="mx-auto text-stone-300 mb-3" />
                <p className="text-sm text-stone-500">{t("kreativIntelligensTab:velgEnSkanningForAa")}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function BrandVoiceDisplay({ analysis }: { analysis: NonNullable<ResearchScan["brandVoiceAnalysis"]> }) {
  return (
    <div className="space-y-4" data-testid="brand-voice-display">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 p-4">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquare size={14} className="text-[#D4AF37]" />
            <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">Brand Voice</span>
          </div>
          <p className="text-sm text-stone-700 mb-3">{analysis.voiceStyle}</p>
          <div className="space-y-2">
            <div>
              <span className="text-[10px] text-stone-400 uppercase">Personlighet</span>
              <p className="text-xs text-stone-600">{analysis.brandPersonality}</p>
            </div>
            <div>
              <span className="text-[10px] text-stone-400 uppercase">Emosjonell tone</span>
              <p className="text-xs text-stone-600">{analysis.emotionalTone}</p>
            </div>
            <div>
              <span className="text-[10px] text-stone-400 uppercase">{t("kreativIntelligensTab:maalgruppeUtledet")}</span>
              <p className="text-xs text-stone-600">{analysis.targetAudienceInferred}</p>
            </div>
          </div>
        </div>

        <div className="bg-white border border-stone-200 p-4">
          <div className="flex items-center gap-2 mb-3">
            <Palette size={14} className="text-[#D4AF37]" />
            <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">Visuell stil</span>
          </div>
          <p className="text-sm text-stone-700 mb-3">{analysis.visualStyle}</p>
          {analysis.colorPalette.length > 0 && (
            <div className="mb-3">
              <span className="text-[10px] text-stone-400 uppercase">Fargepalett</span>
              <div className="flex gap-2 mt-1">
                {analysis.colorPalette.map((color, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <div className="w-6 h-6 border border-stone-200" style={{ backgroundColor: color }} />
                    <span className="text-[10px] text-stone-500">{color}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {analysis.typography.length > 0 && (
            <div>
              <span className="text-[10px] text-stone-400 uppercase">Typografi</span>
              <div className="mt-1 space-y-0.5">
                {analysis.typography.map((t, i) => (
                  <p key={i} className="text-xs text-stone-600">{t}</p>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 p-4">
          <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide block mb-2">Toneord</span>
          <div className="flex flex-wrap gap-1">
            {analysis.toneWords.map((w, i) => (
              <span key={i} className="text-xs px-2 py-1 bg-stone-50 text-stone-700 border border-stone-200">{w}</span>
            ))}
          </div>
        </div>
        <div className="bg-white border border-stone-200 p-4">
          <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide block mb-2">{t("kreativIntelligensTab:unngaaOrd")}</span>
          <div className="flex flex-wrap gap-1">
            {analysis.avoidWords.map((w, i) => (
              <span key={i} className="text-xs px-2 py-1 bg-stone-50 text-stone-600 border border-stone-200">{w}</span>
            ))}
          </div>
        </div>
      </div>

      {analysis.keyMessages.length > 0 && (
        <div className="bg-white border border-stone-200 p-4">
          <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide block mb-2">{t("kreativIntelligensTab:noekkelbudskap")}</span>
          <div className="space-y-1">
            {analysis.keyMessages.map((m, i) => (
              <div key={i} className="flex items-start gap-2">
                <CheckCircle size={12} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
                <p className="text-xs text-stone-700">{m}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function GallerySection() {
  const queryClient = useQueryClient();
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [subCategoryFilter, setSubCategoryFilter] = useState<string>("all");
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadData, setUploadData] = useState({ name: "", url: "", category: "product", subCategory: "", tags: "" });
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedAssets, setSelectedAssets] = useState<Set<string>>(new Set());
  const [previewAsset, setPreviewAsset] = useState<GalleryAsset | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [scoreFilter, setScoreFilter] = useState<number>(0);
  const [approvedFilter, setApprovedFilter] = useState<string>("all");
  const [showCategoryTree, setShowCategoryTree] = useState(true);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set(["product", "studio", "lifestyle"]));
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: assets = [], isLoading } = useQuery<GalleryAsset[]>({
    queryKey: ["ci-gallery"],
    queryFn: () => apiRequest<GalleryAsset[]>("/api/creative-intelligence/gallery"),
  });

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ["ci-products"],
    queryFn: () => apiRequest<Product[]>("/api/creative-intelligence/products"),
  });

  const addMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      apiRequest("/api/creative-intelligence/gallery", { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      setShowUploadForm(false);
      setUploadData({ name: "", url: "", category: "product", subCategory: "", tags: "" });
      toast({ title: "Asset lagt til" });
    },
    onError: () => toast({ title: "Feil", description: "Kunne ikke legge til asset", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/creative-intelligence/gallery/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      toast({ title: "Asset slettet" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<GalleryAsset> }) =>
      apiRequest(`/api/creative-intelligence/gallery/${id}`, { method: "PUT", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      toast({ title: "Asset oppdatert" });
    },
  });

  const analyzeMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/creative-intelligence/gallery/${id}/analyze`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      toast({ title: t("kreativIntelligensTab:aIAnalyseFullfoert") });
    },
    onError: () => toast({ title: "Feil", description: "AI-analyse feilet", variant: "destructive" }),
  });

  const applySuggestionsMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/creative-intelligence/gallery/${id}/apply-suggestions`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      toast({ title: "AI-forslag brukt" });
    },
  });

  const canonicalMutation = useMutation({
    mutationFn: ({ id, productId, angle }: { id: string; productId: string; angle: string }) =>
      apiRequest(`/api/creative-intelligence/gallery/${id}/canonical`, { method: "POST", body: JSON.stringify({ productId, angle }), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      toast({ title: "Kanonisk referanse satt" });
    },
  });

  const removeCanonicalMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/creative-intelligence/gallery/${id}/canonical`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      toast({ title: "Kanonisk referanse fjernet" });
    },
  });

  const bulkUpdateMutation = useMutation({
    mutationFn: (data: { ids: string[]; data: Record<string, unknown> }) =>
      apiRequest("/api/creative-intelligence/gallery/bulk-update", { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      setSelectedAssets(new Set());
      toast({ title: t("kreativIntelligensTab:bulkOppdateringFullfoert") });
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) =>
      apiRequest("/api/creative-intelligence/gallery/bulk-delete", { method: "POST", body: JSON.stringify({ ids }), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-gallery"] });
      setSelectedAssets(new Set());
      toast({ title: "Assets slettet" });
    },
  });

  const filteredAssets = assets.filter(a => {
    if (categoryFilter !== "all" && a.category !== categoryFilter) return false;
    if (subCategoryFilter !== "all" && a.subCategory !== subCategoryFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (!a.name.toLowerCase().includes(q) && !(a.tags || []).some(t => t.toLowerCase().includes(q))) return false;
    }
    if (scoreFilter > 0 && (a.qualityScore || 0) < scoreFilter) return false;
    if (approvedFilter === "approved" && !a.approved) return false;
    if (approvedFilter === "pending" && a.approved) return false;
    return true;
  });

  const toggleSelect = (id: string) => {
    const next = new Set(selectedAssets);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedAssets(next);
  };

  const selectAll = () => {
    if (selectedAssets.size === filteredAssets.length) setSelectedAssets(new Set());
    else setSelectedAssets(new Set(filteredAssets.map(a => a.id)));
  };

  const toggleCategory = (cat: string) => {
    const next = new Set(expandedCategories);
    if (next.has(cat)) next.delete(cat); else next.add(cat);
    setExpandedCategories(next);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      try {
        const requestUrlRes = await apiRequest<{ uploadUrl: string; objectPath: string }>("/api/uploads/request-url", {
          method: "POST",
          body: JSON.stringify({ filename: file.name, contentType: file.type }),
          headers: { "Content-Type": "application/json" },
        });
        await fetch(requestUrlRes.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
        const completeRes = await apiRequest<{ url: string }>("/api/uploads/complete", {
          method: "POST",
          body: JSON.stringify({ objectPath: requestUrlRes.objectPath, filename: file.name, contentType: file.type, size: file.size }),
          headers: { "Content-Type": "application/json" },
        });
        await addMutation.mutateAsync({
          name: file.name.replace(/\.[^.]+$/, ""),
          url: completeRes.url || `/objects/${requestUrlRes.objectPath}`,
          category: file.type.startsWith("video/") ? "video" : "product",
          mimeType: file.type,
          fileSize: file.size,
          productId: products[0]?.id,
        });
      } catch {
        toast({ title: "Feil", description: `Kunne ikke laste opp ${file.name}`, variant: "destructive" });
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const getCategoryBadgeClass = (cat: string) => {
    switch (cat) {
      case "product": return "bg-stone-100 text-stone-700";
      case "studio": return "bg-stone-100 text-stone-700";
      case "lifestyle": return "bg-stone-100 text-stone-700";
      case "rendered": return "bg-cyan-100 text-cyan-700";
      case "logo": return "bg-[#D4AF37]/15 text-[#1C1C1C]";
      case "graphic": return "bg-stone-100 text-stone-700";
      case "video": return "bg-stone-100 text-stone-600";
      default: return "bg-stone-100 text-stone-600";
    }
  };

  return (
    <div data-testid="section-gallery">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">Avansert Galleri v2</h2>
        <div className="flex items-center gap-2">
          <input ref={fileInputRef} type="file" accept="image/*,video/*" multiple onChange={handleFileUpload} className="hidden" data-testid="file-input" />
          <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-stone-200 bg-white text-stone-600 hover:border-[#D4AF37] transition-colors" data-testid="button-upload-files">
            <Upload size={12} /> Last opp filer
          </button>
          <button onClick={() => setShowUploadForm(!showUploadForm)} className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors" data-testid="button-add-url">
            <Plus size={12} /> Legg til via URL
          </button>
        </div>
      </div>

      {showUploadForm && (
        <div className="bg-white border border-[#D4AF37] p-4 mb-4 space-y-3" data-testid="add-asset-form">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Navn</span>
              <input type="text" value={uploadData.name} onChange={(e) => setUploadData({ ...uploadData, name: e.target.value })} placeholder="Produktbilde front" className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-asset-name" />
            </div>
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Kategori</span>
              <select value={uploadData.category} onChange={(e) => setUploadData({ ...uploadData, category: e.target.value, subCategory: "" })} className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="select-asset-category">
                {Object.entries(GALLERY_CATEGORIES).map(([id, cat]) => (
                  <option key={id} value={id}>{cat.label}</option>
                ))}
              </select>
            </div>
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Underkategori</span>
              <select value={uploadData.subCategory} onChange={(e) => setUploadData({ ...uploadData, subCategory: e.target.value })} className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="select-asset-subcategory">
                <option value="">{t("kreativIntelligensTab:velg")}</option>
                {(GALLERY_CATEGORIES[uploadData.category]?.subCategories || []).map(sub => (
                  <option key={sub} value={sub}>{sub}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Bilde/Video-URL</span>
              <input type="text" value={uploadData.url} onChange={(e) => setUploadData({ ...uploadData, url: e.target.value })} placeholder="https://..." className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-asset-url" />
            </div>
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Tagger (kommaseparert)</span>
              <input type="text" value={uploadData.tags} onChange={(e) => setUploadData({ ...uploadData, tags: e.target.value })} placeholder="hero, front, packshot" className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-asset-tags" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => addMutation.mutate({
                name: uploadData.name, url: uploadData.url, category: uploadData.category,
                subCategory: uploadData.subCategory || undefined,
                tags: uploadData.tags ? uploadData.tags.split(",").map(t => t.trim()).filter(Boolean) : undefined,
                productId: products[0]?.id,
              })}
              disabled={!uploadData.name || !uploadData.url || addMutation.isPending}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
              data-testid="button-save-asset"
            >
              {addMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />} Lagre
            </button>
            <button onClick={() => setShowUploadForm(false)} className="text-xs text-stone-500 hover:text-stone-700" data-testid="button-cancel-asset">{t("kreativIntelligensTab:avbryt")}<//button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 mb-4">
        <div className="flex-1 relative">
          <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-stone-400" />
          <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={t("kreativIntelligensTab:soekIAssetsNavnTagger")} className="w-full pl-7 pr-3 py-1.5 text-xs border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-gallery-search" />
        </div>
        <button onClick={() => setShowFilters(!showFilters)} className={`flex items-center gap-1 px-3 py-1.5 text-xs border transition-colors ${showFilters ? "border-[#D4AF37] bg-[#D4AF37]/10" : "border-stone-200 bg-white"}`} data-testid="button-toggle-filters">
          <SlidersHorizontal size={12} /> Filter
        </button>
        <button onClick={() => setShowCategoryTree(!showCategoryTree)} className={`flex items-center gap-1 px-3 py-1.5 text-xs border transition-colors ${showCategoryTree ? "border-[#D4AF37] bg-[#D4AF37]/10" : "border-stone-200 bg-white"}`} data-testid="button-toggle-tree">
          <FolderTree size={12} /> Kategorier
        </button>
        <div className="flex gap-1">
          <button onClick={() => setViewMode("grid")} className={`p-1.5 ${viewMode === "grid" ? "text-[#D4AF37]" : "text-stone-400"}`} data-testid="view-grid"><Grid size={14} /></button>
          <button onClick={() => setViewMode("list")} className={`p-1.5 ${viewMode === "list" ? "text-[#D4AF37]" : "text-stone-400"}`} data-testid="view-list"><List size={14} /></button>
        </div>
      </div>

      {showFilters && (
        <div className="bg-white border border-stone-200 p-3 mb-4 flex flex-wrap gap-4" data-testid="gallery-filters">
          <div>
            <span className="text-[10px] text-stone-500 uppercase">Min. kvalitetsscore</span>
            <input type="range" min="0" max="100" value={scoreFilter} onChange={(e) => setScoreFilter(Number(e.target.value))} className="w-32 mt-1 block" data-testid="filter-score" />
            <span className="text-[10px] text-stone-500">{scoreFilter > 0 ? `≥ ${scoreFilter}` : "Alle"}</span>
          </div>
          <div>
            <span className="text-[10px] text-stone-500 uppercase">Godkjenning</span>
            <select value={approvedFilter} onChange={(e) => setApprovedFilter(e.target.value)} className="mt-1 block text-xs px-2 py-1 border border-stone-200" data-testid="filter-approved">
              <option value="all">Alle</option>
              <option value="approved">Godkjent</option>
              <option value="pending">Venter</option>
            </select>
          </div>
        </div>
      )}

      {selectedAssets.size > 0 && (
        <div className="bg-[#D4AF37]/10 border border-[#D4AF37] p-2 mb-4 flex items-center gap-3" data-testid="bulk-actions">
          <span className="text-xs font-medium text-stone-700">{selectedAssets.size} valgt</span>
          <button onClick={() => bulkUpdateMutation.mutate({ ids: Array.from(selectedAssets), data: { approved: true } })} className="text-xs px-2 py-1 bg-[#D4AF37] text-white hover:bg-[#C4A030]" data-testid="bulk-approve"><CheckCircle size={10} className="inline mr-1" />Godkjenn</button>
          <button onClick={() => bulkDeleteMutation.mutate(Array.from(selectedAssets))} className="text-xs px-2 py-1 bg-stone-500 text-white hover:bg-stone-600" data-testid="bulk-delete"><Trash2 size={10} className="inline mr-1" />{t("kreativIntelligensTab:slett")}<//button>
          <button onClick={() => setSelectedAssets(new Set())} className="text-xs text-stone-500 hover:text-stone-700">{t("kreativIntelligensTab:avbryt")}<//button>
        </div>
      )}

      <div className="flex gap-4">
        {showCategoryTree && (
          <div className="w-48 flex-shrink-0 space-y-0.5" data-testid="category-tree">
            <button onClick={() => { setCategoryFilter("all"); setSubCategoryFilter("all"); }} className={`w-full text-left px-2 py-1.5 text-xs font-medium transition-colors ${categoryFilter === "all" ? "bg-[#D4AF37]/10 text-stone-800" : "text-stone-500 hover:bg-stone-50"}`} data-testid="tree-all">
              Alle ({assets.length})
            </button>
            {Object.entries(GALLERY_CATEGORIES).map(([catId, cat]) => {
              const count = assets.filter(a => a.category === catId).length;
              const expanded = expandedCategories.has(catId);
              return (
                <div key={catId}>
                  <button onClick={() => { setCategoryFilter(catId); setSubCategoryFilter("all"); toggleCategory(catId); }} className={`w-full text-left px-2 py-1.5 text-xs flex items-center gap-1 transition-colors ${categoryFilter === catId ? "bg-[#D4AF37]/10 text-stone-800 font-medium" : "text-stone-500 hover:bg-stone-50"}`} data-testid={`tree-${catId}`}>
                    {cat.subCategories.length > 0 && (expanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />)}
                    {cat.subCategories.length === 0 && <span className="w-[10px]" />}
                    {cat.label} <span className="text-stone-400 ml-auto">({count})</span>
                  </button>
                  {expanded && cat.subCategories.length > 0 && (
                    <div className="ml-4 space-y-0.5">
                      {cat.subCategories.map(sub => {
                        const subCount = assets.filter(a => a.category === catId && a.subCategory === sub).length;
                        return (
                          <button key={sub} onClick={() => { setCategoryFilter(catId); setSubCategoryFilter(sub); }} className={`w-full text-left px-2 py-1 text-[11px] transition-colors ${subCategoryFilter === sub && categoryFilter === catId ? "text-[#D4AF37] font-medium" : "text-stone-400 hover:text-stone-600"}`} data-testid={`tree-${catId}-${sub}`}>
                            {sub} ({subCount})
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <button onClick={selectAll} className="text-xs text-stone-400 hover:text-stone-600 flex items-center gap-1" data-testid="select-all">
                {selectedAssets.size === filteredAssets.length && filteredAssets.length > 0 ? <CheckSquare size={12} /> : <Square size={12} />}
                {selectedAssets.size === filteredAssets.length && filteredAssets.length > 0 ? "Fjern alle" : t("kreativIntelligensTab:velgAlle")}
              </button>
              <span className="text-[10px] text-stone-400">{filteredAssets.length} assets</span>
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
          ) : filteredAssets.length === 0 ? (
            <div className="bg-white border border-stone-200 p-8 text-center">
              <Image size={32} className="mx-auto text-stone-300 mb-3" />
              <p className="text-sm text-stone-500">Ingen assets funnet.</p>
              <p className="text-xs text-stone-400 mt-1">Last opp produktbilder, lifestyle-bilder, logoer og annet visuelt innhold.</p>
            </div>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredAssets.map((asset) => (
                <div key={asset.id} className={`bg-white border overflow-hidden group cursor-pointer ${selectedAssets.has(asset.id) ? "border-[#D4AF37] ring-1 ring-[#D4AF37]" : "border-stone-200"}`} data-testid={`gallery-asset-${asset.id}`}>
                  <div className="aspect-square bg-stone-100 flex items-center justify-center overflow-hidden relative" onClick={() => setPreviewAsset(asset)}>
                    {asset.mimeType?.startsWith("video/") ? (
                      <div className="flex flex-col items-center justify-center h-full text-stone-400">
                        <Video size={32} />
                        {asset.duration && <span className="text-[10px] mt-1">{Math.floor(asset.duration / 60)}:{(asset.duration % 60).toString().padStart(2, "0")}</span>}
                      </div>
                    ) : (
                      <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
                    )}
                    <div className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={(e) => { e.stopPropagation(); toggleSelect(asset.id); }} className="p-1 bg-white/90 border border-stone-200" data-testid={`select-asset-${asset.id}`}>
                        {selectedAssets.has(asset.id) ? <CheckSquare size={10} className="text-[#D4AF37]" /> : <Square size={10} className="text-stone-400" />}
                      </button>
                    </div>
                    <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
                      <button onClick={(e) => { e.stopPropagation(); analyzeMutation.mutate(asset.id); }} className="p-1 bg-white/90 text-[#D4AF37] hover:bg-[#D4AF37]/10 border border-stone-200" title="AI-analyse" data-testid={`analyze-asset-${asset.id}`}>
                        {analyzeMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); deleteMutation.mutate(asset.id); }} className="p-1 bg-white/90 text-stone-500 hover:bg-stone-50 border border-stone-200" data-testid={`delete-asset-${asset.id}`}>
                        <Trash2 size={10} />
                      </button>
                    </div>
                    {asset.canonicalReference && (
                      <div className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-[#D4AF37] text-[10px] text-white font-medium flex items-center gap-0.5">
                        <Award size={8} /> {asset.canonicalAngle}
                      </div>
                    )}
                    {asset.qualityScore !== null && asset.qualityScore !== undefined && (
                      <div className={`absolute bottom-1 right-1 px-1.5 py-0.5 text-[10px] font-medium ${asset.qualityScore >= 70 ? "bg-[#D4AF37] text-white" : asset.qualityScore >= 40 ? "bg-stone-400 text-white" : "bg-stone-500 text-white"}`}>
                        {Math.round(asset.qualityScore)}
                      </div>
                    )}
                  </div>
                  <div className="p-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-stone-700 truncate flex-1">{asset.name}</p>
                      {asset.approved && <CheckCircle size={10} className="text-[#D4AF37] flex-shrink-0 ml-1" />}
                    </div>
                    <div className="flex items-center gap-1 mt-1 flex-wrap">
                      <span className={`text-[10px] px-1.5 py-0.5 ${getCategoryBadgeClass(asset.category)}`}>
                        {GALLERY_CATEGORIES[asset.category]?.label || asset.category}
                      </span>
                      {asset.subCategory && <span className="text-[10px] px-1 py-0.5 bg-stone-50 text-stone-500">{asset.subCategory}</span>}
                    </div>
                    {asset.dominantColors && asset.dominantColors.length > 0 && (
                      <div className="flex gap-0.5 mt-1">
                        {asset.dominantColors.slice(0, 5).map((c, i) => (
                          <div key={i} className="w-3 h-3 border border-stone-200" style={{ backgroundColor: c }} title={c} />
                        ))}
                      </div>
                    )}
                    {asset.tags && asset.tags.length > 0 && (
                      <div className="flex flex-wrap gap-0.5 mt-1">
                        {asset.tags.slice(0, 3).map((tag, i) => (
                          <span key={i} className="text-[9px] px-1 py-0.5 bg-stone-50 text-stone-500 border border-stone-100">{tag}</span>
                        ))}
                        {asset.tags.length > 3 && <span className="text-[9px] text-stone-400">+{asset.tags.length - 3}</span>}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1">
              {filteredAssets.map((asset) => (
                <div key={asset.id} className={`bg-white border p-2 flex items-center gap-3 cursor-pointer ${selectedAssets.has(asset.id) ? "border-[#D4AF37]" : "border-stone-200"}`} onClick={() => setPreviewAsset(asset)} data-testid={`gallery-list-${asset.id}`}>
                  <button onClick={(e) => { e.stopPropagation(); toggleSelect(asset.id); }} className="flex-shrink-0" data-testid={`select-list-${asset.id}`}>
                    {selectedAssets.has(asset.id) ? <CheckSquare size={14} className="text-[#D4AF37]" /> : <Square size={14} className="text-stone-300" />}
                  </button>
                  <div className="w-12 h-12 bg-stone-100 flex-shrink-0 overflow-hidden">
                    {asset.mimeType?.startsWith("video/") ? <div className="flex items-center justify-center h-full text-stone-400"><Video size={16} /></div> :
                    <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-stone-700 truncate">{asset.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className={`text-[10px] px-1.5 py-0.5 ${getCategoryBadgeClass(asset.category)}`}>{GALLERY_CATEGORIES[asset.category]?.label || asset.category}</span>
                      {asset.subCategory && <span className="text-[10px] text-stone-400">{asset.subCategory}</span>}
                      {asset.canonicalReference && <Award size={10} className="text-[#D4AF37]" />}
                      {asset.approved && <CheckCircle size={10} className="text-[#D4AF37]" />}
                      {asset.qualityScore !== null && asset.qualityScore !== undefined && <span className="text-[10px] text-stone-400">Q:{Math.round(asset.qualityScore)}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={(e) => { e.stopPropagation(); analyzeMutation.mutate(asset.id); }} className="p-1 text-stone-400 hover:text-[#D4AF37]" data-testid={`analyze-list-${asset.id}`}><Sparkles size={12} /></button>
                    <button onClick={(e) => { e.stopPropagation(); deleteMutation.mutate(asset.id); }} className="p-1 text-stone-400 hover:text-stone-500" data-testid={`delete-list-${asset.id}`}><Trash2 size={12} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {previewAsset && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center" onClick={() => setPreviewAsset(null)} data-testid="asset-preview-overlay">
          <div className="bg-white w-full max-w-4xl max-h-[90vh] overflow-y-auto m-4" onClick={(e) => e.stopPropagation()} data-testid="asset-preview-panel">
            <div className="flex items-center justify-between p-4 border-b border-stone-200">
              <h3 className="text-sm font-semibold text-stone-800">{previewAsset.name}</h3>
              <button onClick={() => setPreviewAsset(null)} className="p-1 text-stone-400 hover:text-stone-600" data-testid="close-preview"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-0">
              <div className="bg-stone-100 flex items-center justify-center min-h-[300px] p-4">
                {previewAsset.mimeType?.startsWith("video/") ? (
                  <video src={previewAsset.url} controls className="max-w-full max-h-[400px]" />
                ) : (
                  <img src={previewAsset.url} alt={previewAsset.name} className="max-w-full max-h-[400px] object-contain" />
                )}
              </div>
              <div className="p-4 space-y-4">
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Kategori</span>
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`text-xs px-2 py-0.5 ${getCategoryBadgeClass(previewAsset.category)}`}>
                      {GALLERY_CATEGORIES[previewAsset.category]?.label || previewAsset.category}
                    </span>
                    {previewAsset.subCategory && <span className="text-xs text-stone-500">/ {previewAsset.subCategory}</span>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  {previewAsset.width && previewAsset.height && (
                    <div><span className="text-stone-400">Dimensjoner:</span> {previewAsset.width}×{previewAsset.height}</div>
                  )}
                  {previewAsset.fileSize && (
                    <div><span className="text-stone-400">{t("kreativIntelligensTab:stoerrelse")}</span> {(previewAsset.fileSize / 1024).toFixed(0)} KB</div>
                  )}
                  {previewAsset.mimeType && (
                    <div><span className="text-stone-400">Format:</span> {previewAsset.mimeType}</div>
                  )}
                  {previewAsset.qualityScore !== null && previewAsset.qualityScore !== undefined && (
                    <div><span className="text-stone-400">Kvalitet:</span> <span className={`font-medium ${previewAsset.qualityScore >= 70 ? "text-[#D4AF37]" : previewAsset.qualityScore >= 40 ? "text-stone-500" : "text-stone-500"}`}>{Math.round(previewAsset.qualityScore)}/100</span></div>
                  )}
                </div>

                {previewAsset.tags && previewAsset.tags.length > 0 && (
                  <div>
                    <span className="text-[10px] text-stone-500 uppercase">Tagger</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {previewAsset.tags.map((tag, i) => <span key={i} className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600 border border-stone-200">{tag}</span>)}
                    </div>
                  </div>
                )}

                {previewAsset.dominantColors && previewAsset.dominantColors.length > 0 && (
                  <div>
                    <span className="text-[10px] text-stone-500 uppercase">Fargepalett</span>
                    <div className="flex gap-1 mt-1">
                      {previewAsset.dominantColors.map((c, i) => (
                        <div key={i} className="flex items-center gap-1">
                          <div className="w-5 h-5 border border-stone-200" style={{ backgroundColor: c }} />
                          <span className="text-[10px] text-stone-400">{c}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t border-stone-200 pt-3">
                  <span className="text-[10px] text-stone-500 uppercase">Kanonisk referanse</span>
                  {previewAsset.canonicalReference ? (
                    <div className="flex items-center gap-2 mt-1">
                      <Award size={12} className="text-[#D4AF37]" />
                      <span className="text-xs font-medium text-[#D4AF37]">{previewAsset.canonicalAngle}</span>
                      <button onClick={() => { removeCanonicalMutation.mutate(previewAsset.id); setPreviewAsset({ ...previewAsset, canonicalReference: false, canonicalAngle: null }); }} className="text-[10px] text-stone-500 hover:underline" data-testid="remove-canonical">Fjern</button>
                    </div>
                  ) : previewAsset.productId ? (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {CANONICAL_ANGLES.map(angle => (
                        <button key={angle} onClick={() => { canonicalMutation.mutate({ id: previewAsset.id, productId: previewAsset.productId!, angle }); setPreviewAsset({ ...previewAsset, canonicalReference: true, canonicalAngle: angle }); }} className="text-[10px] px-2 py-1 border border-stone-200 hover:border-[#D4AF37] hover:bg-[#D4AF37]/5 transition-colors" data-testid={`set-canonical-${angle}`}>
                          {angle}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10px] text-stone-400 mt-1">{t("kreativIntelligensTab:tilordneEtProduktForAa")}</p>
                  )}
                </div>

                {previewAsset.aiAnalysis && (
                  <div className="border-t border-stone-200 pt-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] text-stone-500 uppercase flex items-center gap-1"><Sparkles size={10} /> AI-analyse</span>
                      <button onClick={() => { applySuggestionsMutation.mutate(previewAsset.id); }} className="text-[10px] px-2 py-0.5 bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030]" data-testid="apply-suggestions">Bruk forslag</button>
                    </div>
                    {previewAsset.aiAnalysis.description && <p className="text-xs text-stone-600 mb-2">{previewAsset.aiAnalysis.description}</p>}
                    {previewAsset.aiAnalysis.suggestedCategory && <div className="text-[10px] text-stone-500">{t("kreativIntelligensTab:foreslaattKategori")} <span className="font-medium text-stone-700">{previewAsset.aiAnalysis.suggestedCategory} / {previewAsset.aiAnalysis.suggestedSubCategory}</span></div>}
                    {previewAsset.aiAnalysis.objectsDetected && previewAsset.aiAnalysis.objectsDetected.length > 0 && (
                      <div className="mt-1"><span className="text-[10px] text-stone-500">Objekter: </span><span className="text-[10px] text-stone-600">{previewAsset.aiAnalysis.objectsDetected.join(", ")}</span></div>
                    )}
                    {previewAsset.aiAnalysis.suggestedTags && previewAsset.aiAnalysis.suggestedTags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-0.5">
                        {previewAsset.aiAnalysis.suggestedTags.map((t, i) => <span key={i} className="text-[9px] px-1 py-0.5 bg-[#D4AF37]/10 text-[#1C1C1C] border border-[#D4AF37]/20">{t}</span>)}
                      </div>
                    )}
                    {previewAsset.aiAnalysis.qualityDetails && (
                      <div className="mt-2 text-[10px] text-stone-500 space-y-0.5">
                        <div>{t("kreativIntelligensTab:opplosning")}: {previewAsset.aiAnalysis.qualityDetails.resolution}</div>
                        <div>{t("kreativIntelligensTab:skarphet")}: {previewAsset.aiAnalysis.qualityDetails.sharpness}</div>
                        <div>{t("kreativIntelligensTab:komposisjon")}: {previewAsset.aiAnalysis.qualityDetails.composition}</div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  <button onClick={() => { updateMutation.mutate({ id: previewAsset.id, data: { approved: !previewAsset.approved } as any }); setPreviewAsset({ ...previewAsset, approved: !previewAsset.approved }); }} className={`flex items-center gap-1 text-xs px-3 py-1.5 border transition-colors ${previewAsset.approved ? "border-stone-300 bg-stone-50 text-stone-700" : "border-stone-200 text-stone-500 hover:border-stone-300"}`} data-testid="toggle-approved">
                    <CheckCircle size={10} /> {previewAsset.approved ? "Godkjent" : "Godkjenn"}
                  </button>
                  <button onClick={() => { if (!previewAsset.aiAnalysis) analyzeMutation.mutate(previewAsset.id); }} className="flex items-center gap-1 text-xs px-3 py-1.5 border border-stone-200 text-stone-500 hover:border-[#D4AF37]" data-testid="run-ai-analysis">
                    <Sparkles size={10} /> {previewAsset.aiAnalysis ? "Analysert" : t("kreativIntelligensTab:kjoerAiAnalyse")}
                  </button>
                  <button onClick={() => { deleteMutation.mutate(previewAsset.id); setPreviewAsset(null); }} className="flex items-center gap-1 text-xs px-3 py-1.5 border border-stone-200 text-stone-500 hover:bg-stone-50" data-testid="delete-from-preview">
                    <Trash2 size={10} /> Slett
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ProductProfilesSection() {
  const queryClient = useQueryClient();
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState<Partial<ProductProfile>>({});

  const { data: products = [], isLoading: productsLoading } = useQuery<Product[]>({
    queryKey: ["ci-products"],
    queryFn: () => apiRequest<Product[]>("/api/creative-intelligence/products"),
  });

  const { data: profiles = [] } = useQuery<ProductProfile[]>({
    queryKey: ["ci-profiles"],
    queryFn: () => apiRequest<ProductProfile[]>("/api/creative-intelligence/profiles"),
  });

  const seedMutation = useMutation({
    mutationFn: () => apiRequest("/api/creative-intelligence/seed-royal-tan", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-products"] });
      queryClient.invalidateQueries({ queryKey: ["ci-profiles"] });
      queryClient.invalidateQueries({ queryKey: ["creative-intelligence-overview"] });
      toast({ title: "Royal Tan-profil opprettet" });
    },
    onError: () => toast({ title: "Feil", description: t("kreativIntelligensTab:kunneIkkeOppretteProfil"), variant: "destructive" }),
  });

  const updateProfileMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ProductProfile> }) =>
      apiRequest(`/api/creative-intelligence/profiles/${id}`, { method: "PUT", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-profiles"] });
      setEditing(false);
      toast({ title: "Profil oppdatert" });
    },
    onError: () => toast({ title: "Feil", description: "Kunne ikke oppdatere profil", variant: "destructive" }),
  });

  const selectedProfile = selectedProductId ? profiles.find(p => p.productId === selectedProductId) : null;

  const startEditing = (profile: ProductProfile) => {
    setEditData({
      summary: profile.summary,
      usps: [...(profile.usps || [])],
      allowedClaims: [...(profile.allowedClaims || [])],
      forbiddenClaims: [...(profile.forbiddenClaims || [])],
      audiences: [...(profile.audiences || [])],
      objections: [...(profile.objections || [])],
      purchaseDrivers: [...(profile.purchaseDrivers || [])],
      visualPriorityRule: profile.visualPriorityRule,
    });
    setEditing(true);
  };

  return (
    <div data-testid="section-product-profiles">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">Produktprofiler</h2>
        <button
          onClick={() => seedMutation.mutate()}
          disabled={seedMutation.isPending}
          className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
          data-testid="button-seed-royal-tan"
        >
          {seedMutation.isPending ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
          Seed Royal Tan
        </button>
      </div>

      {productsLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={20} className="animate-spin text-stone-400" />
        </div>
      ) : products.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Package size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500 mb-3">{t("kreativIntelligensTab:ingenProdukterRegistrertEnnaa")}</p>
          <button onClick={() => seedMutation.mutate()} className="text-xs text-[#D4AF37] hover:underline" data-testid="button-seed-empty">
            {t("kreativIntelligensTab:opprettRoyalTanProfilAutomatisk")}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="space-y-2">
            {products.map((product) => {
              const hasProfile = profiles.some(p => p.productId === product.id);
              return (
                <button
                  key={product.id}
                  onClick={() => { setSelectedProductId(product.id); setEditing(false); }}
                  className={`w-full text-left p-3 border transition-colors ${
                    selectedProductId === product.id ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-200 bg-white hover:border-stone-300"
                  }`}
                  data-testid={`product-card-${product.slug}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-stone-800">{product.name}</span>
                    {hasProfile ? <CheckCircle size={14} className="text-[#D4AF37]" /> : <AlertTriangle size={14} className="text-stone-400" />}
                  </div>
                  <span className="text-xs text-stone-500">{product.slug}</span>
                </button>
              );
            })}
          </div>
          <div className="lg:col-span-2">
            {selectedProfile && !editing ? (
              <div className="bg-white border border-stone-200 p-4 space-y-4" data-testid="profile-detail">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-stone-500 uppercase tracking-wide">Sammendrag</span>
                  <button onClick={() => startEditing(selectedProfile)} className="flex items-center gap-1 px-2 py-1 text-xs text-stone-600 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37] transition-colors" data-testid="button-edit-profile">
                    <Edit2 size={10} /> Rediger
                  </button>
                </div>
                <p className="text-sm text-stone-700 mt-1">{selectedProfile.summary || "—"}</p>
                <div className="grid grid-cols-2 gap-4">
                  <ListSection title="USPer" items={selectedProfile.usps || []} color="emerald" />
                  <ListSection title={t("kreativIntelligensTab:godkjentePaastander")} items={selectedProfile.allowedClaims || []} color="stone" />
                  <ListSection title={t("kreativIntelligensTab:forbudtePaastander")} items={selectedProfile.forbiddenClaims || []} color="red" />
                  <ListSection title={t("kreativIntelligensTab:maalgrupper")} items={selectedProfile.audiences || []} color="stone" />
                  <ListSection title="Innvendinger" items={selectedProfile.objections || []} color="amber" />
                  <ListSection title={t("kreativIntelligensTab:kjoepsdrivere")} items={selectedProfile.purchaseDrivers || []} color="stone" />
                </div>
                {selectedProfile.ingredients && selectedProfile.ingredients.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">Ingredienser</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {selectedProfile.ingredients.map((ing, i) => (
                        <span key={i} className="text-xs px-2 py-0.5 bg-stone-100 text-stone-600 border border-stone-200">{ing.name} {ing.amount}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : selectedProfile && editing ? (
              <div className="bg-white border border-[#D4AF37] p-4 space-y-4" data-testid="profile-edit-form">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">{t("kreativIntelligensTab:redigerProfil")}</span>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setEditing(false)} className="flex items-center gap-1 px-2 py-1 text-xs text-stone-500 hover:text-stone-700 border border-stone-200" data-testid="button-cancel-edit">
                      <X size={10} /> Avbryt
                    </button>
                    <button
                      onClick={() => updateProfileMutation.mutate({ id: selectedProfile.id, data: editData })}
                      disabled={updateProfileMutation.isPending}
                      className="flex items-center gap-1 px-3 py-1 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
                      data-testid="button-save-profile"
                    >
                      {updateProfileMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                      {t("kreativIntelligensTab:lagre")}
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-xs text-stone-500 uppercase tracking-wide">Sammendrag</span>
                  <textarea value={editData.summary || ""} onChange={(e) => setEditData({ ...editData, summary: e.target.value })} className="w-full mt-1 text-sm px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none text-stone-700 resize-none" rows={2} data-testid="input-summary" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <EditableListField label="USPer" items={editData.usps || []} onChange={(v) => setEditData({ ...editData, usps: v })} />
                  <EditableListField label={t("kreativIntelligensTab:godkjentePaastander")} items={editData.allowedClaims || []} onChange={(v) => setEditData({ ...editData, allowedClaims: v })} />
                  <EditableListField label={t("kreativIntelligensTab:forbudtePaastander")} items={editData.forbiddenClaims || []} onChange={(v) => setEditData({ ...editData, forbiddenClaims: v })} />
                  <EditableListField label={t("kreativIntelligensTab:maalgrupper")} items={editData.audiences || []} onChange={(v) => setEditData({ ...editData, audiences: v })} />
                  <EditableListField label="Innvendinger" items={editData.objections || []} onChange={(v) => setEditData({ ...editData, objections: v })} />
                  <EditableListField label={t("kreativIntelligensTab:kjoepsdrivere")} items={editData.purchaseDrivers || []} onChange={(v) => setEditData({ ...editData, purchaseDrivers: v })} />
                </div>
                <div>
                  <span className="text-xs text-stone-500 uppercase tracking-wide">Visuell prioritet</span>
                  <input type="text" value={editData.visualPriorityRule || ""} onChange={(e) => setEditData({ ...editData, visualPriorityRule: e.target.value })} className="w-full mt-1 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none text-stone-700" data-testid="input-visual-priority" />
                </div>
              </div>
            ) : selectedProductId ? (
              <div className="bg-white border border-stone-200 p-8 text-center">
                <p className="text-sm text-stone-500">Ingen profil funnet for dette produktet.</p>
              </div>
            ) : (
              <div className="bg-white border border-stone-200 p-8 text-center">
                <p className="text-sm text-stone-500">{t("kreativIntelligensTab:velgEtProduktForAa")}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ListSection({ title, items, color }: { title: string; items: string[]; color: string }) {
  const colorMap: Record<string, string> = {
    emerald: "bg-stone-50 text-stone-700 border-stone-200",
    red: "bg-stone-50 text-stone-600 border-stone-200",
    amber: "bg-stone-50 text-stone-600 border-stone-200",
    stone: "bg-stone-50 text-stone-700 border-stone-200",
    gold: "bg-[#D4AF37]/10 text-[#1C1C1C] border-[#D4AF37]/30",
  };
  const classes = colorMap[color] || colorMap.stone;
  return (
    <div>
      <span className="text-xs text-stone-500 uppercase tracking-wide">{title}</span>
      <div className="mt-1 space-y-1">
        {items.length === 0 ? (
          <span className="text-xs text-stone-400 italic">Ingen</span>
        ) : items.map((item, i) => (
          <div key={i} className={`text-xs px-2 py-1 border ${classes}`}>{item}</div>
        ))}
      </div>
    </div>
  );
}

function BrandbookSection() {
  const queryClient = useQueryClient();
  const [selectedBrandbookId, setSelectedBrandbookId] = useState<string | null>(null);
  const [editingBookId, setEditingBookId] = useState<string | null>(null);
  const [editBookName, setEditBookName] = useState("");
  const [addingRule, setAddingRule] = useState(false);
  const [newRule, setNewRule] = useState({ category: "tone", ruleType: "", value: "", priority: 5 });

  const { data: bbooks = [], isLoading } = useQuery<BrandbookItem[]>({
    queryKey: ["ci-brandbooks"],
    queryFn: () => apiRequest<BrandbookItem[]>("/api/creative-intelligence/brandbooks"),
  });

  const { data: rules = [] } = useQuery<BrandRuleItem[]>({
    queryKey: ["ci-brand-rules", selectedBrandbookId],
    queryFn: () => apiRequest<BrandRuleItem[]>(`/api/creative-intelligence/brand-rules/${selectedBrandbookId}`),
    enabled: !!selectedBrandbookId,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/creative-intelligence/brand-rules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-brand-rules", selectedBrandbookId] });
      toast({ title: "Regel slettet" });
    },
  });

  const updateBookMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      apiRequest(`/api/creative-intelligence/brandbooks/${id}`, { method: "PUT", body: JSON.stringify({ name }), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-brandbooks"] });
      setEditingBookId(null);
      toast({ title: "Brandbook oppdatert" });
    },
  });

  const addRuleMutation = useMutation({
    mutationFn: (data: { brandbookId: string; category: string; ruleType: string; value: unknown; priority: number }) =>
      apiRequest("/api/creative-intelligence/brand-rules", { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-brand-rules", selectedBrandbookId] });
      setAddingRule(false);
      setNewRule({ category: "tone", ruleType: "", value: "", priority: 5 });
      toast({ title: "Regel lagt til" });
    },
    onError: () => toast({ title: "Feil", description: "Kunne ikke legge til regel", variant: "destructive" }),
  });

  useEffect(() => {
    if (bbooks.length > 0 && !selectedBrandbookId) {
      setSelectedBrandbookId(bbooks[0].id);
    }
  }, [bbooks]);

  const grouped = rules.reduce<Record<string, BrandRuleItem[]>>((acc, rule) => {
    if (!acc[rule.category]) acc[rule.category] = [];
    acc[rule.category].push(rule);
    return acc;
  }, {});

  const categoryLabels: Record<string, string> = { tone: "Tone & Stemme", visual: "Visuelt", layout: "Layout", logo: "Logo" };
  const categoryIcons: Record<string, typeof MessageSquare> = { tone: MessageSquare, visual: Palette, layout: Grid, logo: Target };

  function renderRuleValue(rule: BrandRuleItem) {
    const val = rule.value;

    if (Array.isArray(val)) {
      return (
        <div className="flex flex-wrap gap-1 mt-1">
          {(val as string[]).map((item, i) => (
            <span key={i} className={`text-xs px-2 py-0.5 border ${
              rule.ruleType.includes("avoid") || rule.ruleType.includes("forbidden")
                ? "bg-stone-50 text-stone-600 border-stone-200"
                : "bg-stone-50 text-stone-700 border-stone-200"
            }`}>{String(item)}</span>
          ))}
        </div>
      );
    }

    if (typeof val === "object" && val !== null) {
      const obj = val as Record<string, unknown>;
      return (
        <div className="mt-1 space-y-1">
          {Object.entries(obj).map(([key, v]) => (
            <div key={key} className="flex items-start gap-2">
              <span className="text-[10px] text-stone-400 uppercase min-w-[60px]">{key}</span>
              {Array.isArray(v) ? (
                <div className="flex flex-wrap gap-1">
                  {(v as string[]).map((item, i) => (
                    <span key={i} className="text-xs px-1.5 py-0.5 bg-stone-100 text-stone-600 border border-stone-200">{String(item)}</span>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-stone-700">{String(v)}</span>
              )}
            </div>
          ))}
        </div>
      );
    }

    return <p className="text-xs text-stone-700 mt-1">{String(val)}</p>;
  }

  return (
    <div data-testid="section-brandbook">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">Brandbook</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAddingRule(!addingRule)}
            className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
            data-testid="button-add-rule"
          >
            <Plus size={12} /> Legg til regel
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
      ) : bbooks.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <BookOpen size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">{t("kreativIntelligensTab:ingenBrandbookOpprettetEnnaa")}</p>
          <p className="text-xs text-stone-400 mt-1">{t("kreativIntelligensTab:brukSeedRoyalTanI")}</p>
        </div>
      ) : (
        <div>
          <div className="flex items-center gap-2 mb-4 overflow-x-auto">
            {bbooks.map((book) => (
              <div key={book.id} className="flex items-center gap-1">
                {editingBookId === book.id ? (
                  <div className="flex items-center gap-1">
                    <input type="text" value={editBookName} onChange={(e) => setEditBookName(e.target.value)} className="px-2 py-1 text-xs border border-[#D4AF37] focus:outline-none" data-testid={`edit-book-name-${book.id}`} />
                    <button onClick={() => updateBookMutation.mutate({ id: book.id, name: editBookName })} className="p-1 text-[#D4AF37] hover:text-[#C4A030]" data-testid={`save-book-name-${book.id}`}><Save size={12} /></button>
                    <button onClick={() => setEditingBookId(null)} className="p-1 text-stone-400 hover:text-stone-600"><X size={12} /></button>
                  </div>
                ) : (
                  <>
                    <button
                      onClick={() => setSelectedBrandbookId(book.id)}
                      className={`px-3 py-1.5 text-xs font-medium border transition-colors ${
                        selectedBrandbookId === book.id ? "border-[#D4AF37] bg-[#D4AF37]/10 text-stone-800" : "border-stone-200 bg-white text-stone-600 hover:border-stone-300"
                      }`}
                      data-testid={`brandbook-tab-${book.id}`}
                    >
                      {book.name} v{book.version}
                    </button>
                    <button onClick={() => { setEditingBookId(book.id); setEditBookName(book.name); }} className="p-1 text-stone-400 hover:text-[#D4AF37]" data-testid={`edit-book-${book.id}`}>
                      <Edit2 size={10} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>

          {addingRule && selectedBrandbookId && (
            <div className="bg-white border border-[#D4AF37] p-3 mb-4 space-y-2" data-testid="add-rule-form">
              <div className="grid grid-cols-4 gap-2">
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Kategori</span>
                  <select value={newRule.category} onChange={(e) => setNewRule({ ...newRule, category: e.target.value })} className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="select-rule-category">
                    <option value="tone">Tone</option>
                    <option value="visual">Visuelt</option>
                    <option value="layout">Layout</option>
                    <option value="logo">Logo</option>
                  </select>
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Regeltype</span>
                  <input type="text" value={newRule.ruleType} onChange={(e) => setNewRule({ ...newRule, ruleType: e.target.value })} placeholder="f.eks. tone_words" className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-rule-type" />
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Verdi (JSON)</span>
                  <input type="text" value={newRule.value} onChange={(e) => setNewRule({ ...newRule, value: e.target.value })} placeholder='["verdi1", "verdi2"]' className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-rule-value" />
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Prioritet</span>
                  <input type="number" value={newRule.priority} onChange={(e) => setNewRule({ ...newRule, priority: parseInt(e.target.value) || 0 })} className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-rule-priority" />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    let parsedValue: unknown;
                    try { parsedValue = JSON.parse(newRule.value); } catch { parsedValue = newRule.value; }
                    addRuleMutation.mutate({ brandbookId: selectedBrandbookId, category: newRule.category, ruleType: newRule.ruleType, value: parsedValue, priority: newRule.priority });
                  }}
                  disabled={!newRule.ruleType || addRuleMutation.isPending}
                  className="flex items-center gap-1 px-3 py-1 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
                  data-testid="button-save-rule"
                >
                  {addRuleMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                  {t("kreativIntelligensTab:lagreRegel")}
                </button>
                <button onClick={() => setAddingRule(false)} className="text-xs text-stone-500 hover:text-stone-700" data-testid="button-cancel-rule">{t("kreativIntelligensTab:avbryt")}<//button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Object.entries(grouped).map(([category, categoryRules]) => {
              const Icon = categoryIcons[category] || BookOpen;
              return (
                <div key={category} className="bg-white border border-stone-200 p-4" data-testid={`brandbook-category-${category}`}>
                  <div className="flex items-center gap-2 mb-3">
                    <Icon size={14} className="text-[#D4AF37]" />
                    <h3 className="text-xs font-semibold text-stone-700 uppercase tracking-wide">
                      {categoryLabels[category] || category}
                    </h3>
                    <span className="text-[10px] text-stone-400 ml-auto">{categoryRules.length} regler</span>
                  </div>
                  <div className="space-y-3">
                    {categoryRules.map((rule) => (
                      <div key={rule.id} className="border-b border-stone-100 pb-2 last:border-0 last:pb-0" data-testid={`rule-${rule.id}`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-stone-600">{formatRuleType(rule.ruleType)}</span>
                            <span className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-500">pri: {rule.priority}</span>
                            {rule.platformException && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600">{rule.platformException}</span>
                            )}
                          </div>
                          <button onClick={() => deleteMutation.mutate(rule.id)} className="p-1 text-stone-400 hover:text-stone-500 transition-colors" data-testid={`delete-rule-${rule.id}`}>
                            <Trash2 size={10} />
                          </button>
                        </div>
                        {renderRuleValue(rule)}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function formatRuleType(type: string): string {
  const labels: Record<string, string> = {
    tone_words: "Toneord",
    avoid_words: t("kreativIntelligensTab:unngaaOrd"),
    voice: "Stemme",
    color_palette: "Fargepalett",
    image_style: "Bildestil",
    model_directive: "Modelldirektiv",
    card_style: "Kortstil",
    typography: "Typografi",
    placement: "Plassering",
    color_rules: "Fargeregler",
    visual_style: "Visuell stil",
    key_messages: t("kreativIntelligensTab:noekkelbudskap"),
    target_audience: t("kreativIntelligensTab:maalgruppe"),
  };
  return labels[type] || type.replace(/_/g, " ");
}

// Task #609 — Eksportert slik at den samlede Merkevare-flata
// (`_shell/AnnonseDna.tsx`) kan vise samme tabell. KreativIntelligensTab
// fortsetter å bruke den lokalt via `<CreativeDnaSection />`.
export function CreativeDnaSection() {
  const { data: dnaItems = [], isLoading } = useQuery<CreativeDnaItem[]>({
    queryKey: ["ci-creative-dna"],
    queryFn: () => apiRequest<CreativeDnaItem[]>("/api/creative-intelligence/creative-dna"),
  });

  return (
    <div data-testid="section-creative-dna">
      <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide mb-4">Kreativ DNA</h2>
      {isLoading ? (
        <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
      ) : dnaItems.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Dna size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">{t("kreativIntelligensTab:ingenKreativDnaOppfoeringerEnnaa")}</p>
          <p className="text-xs text-stone-400 mt-1">{t("kreativIntelligensTab:dNAKlassifiseringerOpprettesAutomatiskNa")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-testid="dna-table">
            <thead>
              <tr className="border-b border-stone-200 text-left">
                <th className="py-2 px-3 text-stone-500 font-medium">Hook</th>
                <th className="py-2 px-3 text-stone-500 font-medium">Trigger</th>
                <th className="py-2 px-3 text-stone-500 font-medium">Tone</th>
                <th className="py-2 px-3 text-stone-500 font-medium">Format</th>
                <th className="py-2 px-3 text-stone-500 font-medium">CTA</th>
                <th className="py-2 px-3 text-stone-500 font-medium">Funnel</th>
                <th className="py-2 px-3 text-stone-500 font-medium">Plattform</th>
                <th className="py-2 px-3 text-stone-500 font-medium">Prominens</th>
              </tr>
            </thead>
            <tbody>
              {dnaItems.map((item) => (
                <tr key={item.id} className="border-b border-stone-100 hover:bg-stone-50" data-testid={`dna-row-${item.id}`}>
                  <td className="py-2 px-3 text-stone-700">{item.hook || "—"}</td>
                  <td className="py-2 px-3 text-stone-600">{item.trigger || "—"}</td>
                  <td className="py-2 px-3 text-stone-600">{item.tone || "—"}</td>
                  <td className="py-2 px-3 text-stone-600">{item.formatPattern || "—"}</td>
                  <td className="py-2 px-3 text-stone-600">{item.ctaType || "—"}</td>
                  <td className="py-2 px-3">
                    {item.funnelStage && (
                      <span className={`px-1.5 py-0.5 text-[10px] font-medium ${
                        item.funnelStage === "tofu" ? "bg-stone-200 text-stone-700" :
                        item.funnelStage === "mofu" ? "bg-stone-300 text-stone-800" :
                        "bg-stone-100 text-stone-600"
                      }`}>{item.funnelStage.toUpperCase()}</span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-stone-600">{item.platform || "—"}</td>
                  <td className="py-2 px-3 text-stone-600">{item.productProminenceScore?.toFixed(1) || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PlaybookSection() {
  const { data: playbooks = [], isLoading } = useQuery<PlaybookItem[]>({
    queryKey: ["ci-playbooks"],
    queryFn: () => apiRequest<PlaybookItem[]>("/api/creative-intelligence/playbooks"),
  });
  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ["ci-products"],
    queryFn: () => apiRequest<Product[]>("/api/creative-intelligence/products"),
  });
  const getProductName = (id: string) => products.find(p => p.id === id)?.name || id;

  return (
    <div data-testid="section-playbook">
      <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide mb-4">Playbook</h2>
      {isLoading ? (
        <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
      ) : playbooks.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Trophy size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">{t("kreativIntelligensTab:ingenPlaybookDataEnnaa")}</p>
          <p className="text-xs text-stone-400 mt-1">{t("kreativIntelligensTab:playbooksFyllesAutomatiskAvAnalyseengine")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {playbooks.map((pb) => (
            <div key={pb.id} className="bg-white border border-stone-200 p-4" data-testid={`playbook-${pb.id}`}>
              <h3 className="text-sm font-medium text-stone-800 mb-3">{getProductName(pb.productId)}</h3>
              <div className="grid grid-cols-2 gap-4">
                {pb.winningPatterns.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">{t("kreativIntelligensTab:vinnendeMoenstre")}</span>
                    <div className="mt-1 space-y-1">
                      {pb.winningPatterns.map((p, i) => (
                        <div key={i} className="text-xs px-2 py-1 bg-stone-50 text-stone-700 border border-stone-200">{p.pattern} (score: {p.score})</div>
                      ))}
                    </div>
                  </div>
                )}
                {pb.losingPatterns.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">{t("kreativIntelligensTab:tapendeMoenstre")}</span>
                    <div className="mt-1 space-y-1">
                      {pb.losingPatterns.map((p, i) => (
                        <div key={i} className="text-xs px-2 py-1 bg-stone-50 text-stone-600 border border-stone-200">{p.pattern} (score: {p.score})</div>
                      ))}
                    </div>
                  </div>
                )}
                {pb.hookRankings.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">Hook-rangering</span>
                    <div className="mt-1 space-y-1">
                      {pb.hookRankings.map((h, i) => (
                        <div key={i} className="text-xs px-2 py-1 bg-stone-50 text-stone-700 border border-stone-200 flex justify-between">
                          <span>{h.hook}</span>
                          <span className="text-stone-500">ROAS: {h.avgRoas.toFixed(1)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {pb.toneRankings.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">Tone-rangering</span>
                    <div className="mt-1 space-y-1">
                      {pb.toneRankings.map((t, i) => (
                        <div key={i} className="text-xs px-2 py-1 bg-stone-50 text-stone-700 border border-stone-200 flex justify-between">
                          <span>{t.tone}</span>
                          <span className="text-stone-500">ROAS: {t.avgRoas.toFixed(1)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StrategyBriefsSection() {
  const queryClient = useQueryClient();
  const [showGenerator, setShowGenerator] = useState(false);
  const [genForm, setGenForm] = useState({ productId: "", goal: "", funnelStage: "tofu", targetAudience: "" });
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: briefs = [], isLoading } = useQuery<StrategyBriefItem[]>({
    queryKey: ["ci-strategy-briefs"],
    queryFn: () => apiRequest<StrategyBriefItem[]>("/api/creative-intelligence/strategy-briefs"),
  });

  const { data: ciProducts = [] } = useQuery<Product[]>({
    queryKey: ["ci-products"],
    queryFn: () => apiRequest<Product[]>("/api/creative-intelligence/products"),
  });

  const generateMutation = useMutation({
    mutationFn: (data: { productId: string; goal: string; funnelStage: string; targetAudience?: string }) =>
      apiRequest("/api/creative-intelligence/strategy-briefs/generate", { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-strategy-briefs"] });
      queryClient.invalidateQueries({ queryKey: ["creative-intelligence-overview"] });
      setShowGenerator(false);
      setGenForm({ productId: "", goal: "", funnelStage: "tofu", targetAudience: "" });
      toast({ title: "Strategibrief generert" });
    },
    onError: () => toast({ title: "Feil", description: "Kunne ikke generere strategibrief", variant: "destructive" }),
  });

  return (
    <div data-testid="section-strategy-briefs">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">Strategibriefs</h2>
        <button onClick={() => setShowGenerator(!showGenerator)} className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors" data-testid="button-generate-brief">
          <Sparkles size={12} /> Generer brief
        </button>
      </div>

      {showGenerator && (
        <div className="bg-white border border-[#D4AF37] p-4 mb-4 space-y-3" data-testid="generate-brief-form">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Produkt</span>
              <select value={genForm.productId} onChange={(e) => setGenForm({ ...genForm, productId: e.target.value })} className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="select-brief-product">
                <option value="">{t("kreativIntelligensTab:velgProdukt")}</option>
                {ciProducts.map(p => (<option key={p.id} value={p.id}>{p.name}</option>))}
              </select>
            </div>
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Funnel-steg</span>
              <select value={genForm.funnelStage} onChange={(e) => setGenForm({ ...genForm, funnelStage: e.target.value })} className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="select-brief-funnel">
                <option value="tofu">TOFU (Awareness)</option>
                <option value="mofu">MOFU (Consideration)</option>
                <option value="bofu">BOFU (Conversion)</option>
              </select>
            </div>
          </div>
          <div>
            <span className="text-[10px] text-stone-500 uppercase">{t("kreativIntelligensTab:maal")}</span>
            <input type="text" value={genForm.goal} onChange={(e) => setGenForm({ ...genForm, goal: e.target.value })} placeholder={t("kreativIntelligensTab:fEksOekeMerkekjennskapBlant")} className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-brief-goal" />
          </div>
          <div>
            <span className="text-[10px] text-stone-500 uppercase">{t("kreativIntelligensTab:maalgruppeValgfritt")}</span>
            <input type="text" value={genForm.targetAudience} onChange={(e) => setGenForm({ ...genForm, targetAudience: e.target.value })} placeholder="f.eks. Kvinner 25-45 interessert i hudpleie" className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none" data-testid="input-brief-audience" />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => generateMutation.mutate({ productId: genForm.productId, goal: genForm.goal, funnelStage: genForm.funnelStage, targetAudience: genForm.targetAudience || undefined })}
              disabled={!genForm.productId || !genForm.goal || generateMutation.isPending}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
              data-testid="button-submit-generate"
            >
              {generateMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
              Generer
            </button>
            <button onClick={() => setShowGenerator(false)} className="text-xs text-stone-500 hover:text-stone-700" data-testid="button-cancel-generate">{t("kreativIntelligensTab:avbryt")}<//button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
      ) : briefs.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Lightbulb size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">{t("kreativIntelligensTab:ingenStrategibriefsOpprettetEnnaa")}</p>
          <p className="text-xs text-stone-400 mt-1">{t("kreativIntelligensTab:klikkGenererBriefForAa")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {briefs.map((brief) => (
            <div key={brief.id} className="bg-white border border-stone-200" data-testid={`brief-${brief.id}`}>
              <button onClick={() => setExpandedId(expandedId === brief.id ? null : brief.id)} className="w-full p-3 flex items-center justify-between text-left" data-testid={`brief-toggle-${brief.id}`}>
                <div className="flex items-center gap-3">
                  {expandedId === brief.id ? <ChevronDown size={14} className="text-stone-400" /> : <ChevronRight size={14} className="text-stone-400" />}
                  <div>
                    <span className="text-sm font-medium text-stone-800">{brief.goal}</span>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className={`text-[10px] px-1.5 py-0.5 font-medium ${brief.funnelStage === "tofu" ? "bg-stone-200 text-stone-700" : brief.funnelStage === "mofu" ? "bg-stone-300 text-stone-800" : "bg-stone-100 text-stone-600"}`}>{brief.funnelStage.toUpperCase()}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 ${brief.status === "active" ? "bg-stone-100 text-stone-700" : brief.status === "completed" ? "bg-stone-200 text-stone-600" : "bg-stone-100 text-stone-600"}`}>{brief.status}</span>
                    </div>
                  </div>
                </div>
                <span className="text-[10px] text-stone-400">{new Date(brief.createdAt).toLocaleDateString("nb-NO")}</span>
              </button>
              {expandedId === brief.id && (
                <div className="px-3 pb-3 border-t border-stone-100 pt-3 space-y-3" data-testid={`brief-detail-${brief.id}`}>
                  {brief.primaryHook && (<div><span className="text-xs text-stone-500 uppercase tracking-wide">{t("kreativIntelligensTab:primaerHook")}</span><p className="text-sm text-stone-700 mt-0.5">{brief.primaryHook}</p></div>)}
                  {brief.targetAudience && (<div><span className="text-xs text-stone-500 uppercase tracking-wide">{t("kreativIntelligensTab:maalgruppe")}</span><p className="text-sm text-stone-700 mt-0.5">{brief.targetAudience}</p></div>)}
                  {brief.toneDirective && (<div><span className="text-xs text-stone-500 uppercase tracking-wide">Tone</span><p className="text-sm text-stone-700 mt-0.5">{brief.toneDirective}</p></div>)}
                  <div className="grid grid-cols-3 gap-3">
                    {brief.secondaryHooks.length > 0 && (<div><span className="text-[10px] text-stone-500 uppercase">{t("kreativIntelligensTab:sekundaereHooks")}</span><div className="mt-1 space-y-0.5">{brief.secondaryHooks.map((h, i) => (<div key={i} className="text-xs px-2 py-0.5 bg-stone-50 text-stone-600 border border-stone-200">{h}</div>))}</div></div>)}
                    {brief.testVariables.length > 0 && (<div><span className="text-[10px] text-stone-500 uppercase">Testvariabler</span><div className="mt-1 space-y-0.5">{brief.testVariables.map((v, i) => (<div key={i} className="text-xs px-2 py-0.5 bg-stone-50 text-stone-600 border border-stone-200">{v}</div>))}</div></div>)}
                    {brief.recommendedFormats.length > 0 && (<div><span className="text-[10px] text-stone-500 uppercase">Formater</span><div className="mt-1 space-y-0.5">{brief.recommendedFormats.map((f, i) => (<div key={i} className="text-xs px-2 py-0.5 bg-stone-50 text-stone-600 border border-stone-200">{f}</div>))}</div></div>)}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface EngineItem {
  id: string;
  name: string;
  slug: string;
  type: string;
  provider: string;
  modelId: string;
  priority: number;
  costPerGeneration: number | null;
  available: string;
  capabilities: { modes: string[]; maxResolution?: string; supportsEditing?: boolean; supportsVideo?: boolean } | null;
  stats: {
    totalGenerations: number;
    totalPassed: number;
    passRate: number;
    avgScore: number;
    byContentType: Record<string, { generations: number; passed: number; passRate: number }>;
  } | null;
}

interface QualityGateEval {
  id: string;
  generationId: string | null;
  engineSlug: string | null;
  contentType: string;
  prompt: string | null;
  imageUrl: string | null;
  overallScore: number;
  passed: string;
  scores: {
    composition: number;
    brandMatch: number;
    productAccuracy: number;
    technicalQuality: number;
    audienceRelevance: number;
    messageMatch: number;
  } | null;
  feedback: {
    strengths: string[];
    weaknesses: string[];
    suggestions: string[];
    improvedPrompt?: string;
  } | null;
  perspectiveMatch: string | null;
  attemptNumber: number;
  createdAt: string;
}

function EnginesQualityGateSection() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"engines" | "quality-gate" | "stats">("engines");

  const { data: engines = [], isLoading: enginesLoading } = useQuery<EngineItem[]>({
    queryKey: ["ci-engines"],
    queryFn: () => apiRequest<EngineItem[]>("/api/creative-intelligence/engines"),
  });

  const { data: qgHistory = [], isLoading: qgLoading } = useQuery<QualityGateEval[]>({
    queryKey: ["ci-quality-gate-history"],
    queryFn: () => apiRequest<QualityGateEval[]>("/api/creative-intelligence/quality-gate/history?limit=30"),
  });

  const seedMutation = useMutation({
    mutationFn: () => apiRequest("/api/creative-intelligence/engines/seed", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-engines"] });
      toast({ title: "Motorer initialisert" });
    },
  });

  const updateEngineMutation = useMutation({
    mutationFn: ({ slug, data }: { slug: string; data: Record<string, unknown> }) =>
      apiRequest(`/api/creative-intelligence/engines/${slug}`, {
        method: "PUT",
        body: JSON.stringify(data),
        headers: { "Content-Type": "application/json" },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ci-engines"] });
      toast({ title: "Motor oppdatert" });
    },
  });

  const imageEngines = engines.filter(e => e.type === "image");
  const videoEngines = engines.filter(e => e.type === "video");

  return (
    <div data-testid="section-engines">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">Motorer & Quality Gate</h2>
        {engines.length === 0 && (
          <button
            onClick={() => seedMutation.mutate()}
            disabled={seedMutation.isPending}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
            data-testid="button-seed-engines"
          >
            {seedMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Zap size={10} />}
            Initialiser motorer
          </button>
        )}
      </div>

      <div className="flex gap-1 mb-4">
        {(["engines", "quality-gate", "stats"] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 py-1.5 text-xs font-medium border transition-colors ${
              activeTab === tab
                ? "border-[#D4AF37] bg-[#D4AF37]/10 text-stone-800"
                : "border-stone-200 bg-white text-stone-500 hover:border-stone-300"
            }`}
            data-testid={`engines-tab-${tab}`}
          >
            {tab === "engines" ? "Motorregister" : tab === "quality-gate" ? "Quality Gate" : "Ytelsesstatistikk"}
          </button>
        ))}
      </div>

      {activeTab === "engines" && (
        <div className="space-y-4">
          {enginesLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
          ) : engines.length === 0 ? (
            <div className="bg-white border border-stone-200 p-8 text-center">
              <Cpu size={32} className="mx-auto text-stone-300 mb-3" />
              <p className="text-sm text-stone-500">Ingen motorer registrert.</p>
              <p className="text-xs text-stone-400 mt-1">Klikk "Initialiser motorer" for a sette opp standard bilde- og videomotorer.</p>
            </div>
          ) : (
            <>
              <div className="mb-3">
                <span className="text-xs font-medium text-stone-600 uppercase tracking-wide">Bildemotorer ({imageEngines.length})</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {imageEngines.map(engine => (
                  <EngineCard key={engine.id} engine={engine} onUpdate={(data) => updateEngineMutation.mutate({ slug: engine.slug, data })} />
                ))}
              </div>
              <div className="mt-4 mb-3">
                <span className="text-xs font-medium text-stone-600 uppercase tracking-wide">Videomotorer ({videoEngines.length})</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {videoEngines.map(engine => (
                  <EngineCard key={engine.id} engine={engine} onUpdate={(data) => updateEngineMutation.mutate({ slug: engine.slug, data })} />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === "quality-gate" && (
        <div className="space-y-3">
          {qgLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 size={20} className="animate-spin text-stone-400" /></div>
          ) : qgHistory.length === 0 ? (
            <div className="bg-white border border-stone-200 p-8 text-center">
              <Shield size={32} className="mx-auto text-stone-300 mb-3" />
              <p className="text-sm text-stone-500">Ingen Quality Gate-evalueringer enna.</p>
              <p className="text-xs text-stone-400 mt-1">Evalueringer vises her nar bilder genereres med Quality Gate aktivert.</p>
            </div>
          ) : (
            qgHistory.map(eval_ => (
              <QualityGateCard key={eval_.id} evaluation={eval_} />
            ))
          )}
        </div>
      )}

      {activeTab === "stats" && (
        <div className="space-y-4">
          {engines.length === 0 ? (
            <div className="bg-white border border-stone-200 p-8 text-center">
              <BarChart3 size={32} className="mx-auto text-stone-300 mb-3" />
              <p className="text-sm text-stone-500">Ingen statistikk tilgjengelig enna.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {engines.filter(e => e.stats && e.stats.totalGenerations > 0).map(engine => (
                <div key={engine.id} className="bg-white border border-stone-200 p-4" data-testid={`engine-stats-${engine.slug}`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Cpu size={14} className="text-stone-400" />
                      <span className="text-sm font-medium text-stone-800">{engine.name}</span>
                    </div>
                    <span className={`text-[10px] px-1.5 py-0.5 font-medium ${
                      (engine.stats?.passRate || 0) >= 80 ? "bg-stone-100 text-stone-700" :
                      (engine.stats?.passRate || 0) >= 60 ? "bg-stone-100 text-stone-600" :
                      "bg-stone-100 text-stone-600"
                    }`}>{engine.stats?.passRate || 0}% pass</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-stone-400">Genereringer</span>
                      <p className="font-medium text-stone-700">{engine.stats?.totalGenerations || 0}</p>
                    </div>
                    <div>
                      <span className="text-stone-400">Godkjent</span>
                      <p className="font-medium text-stone-700">{engine.stats?.totalPassed || 0}</p>
                    </div>
                    <div>
                      <span className="text-stone-400">Snitt-score</span>
                      <p className="font-medium text-stone-700">{engine.stats?.avgScore || 0}/100</p>
                    </div>
                    <div>
                      <span className="text-stone-400">Type</span>
                      <p className="font-medium text-stone-700">{engine.type}</p>
                    </div>
                  </div>
                  {engine.stats?.byContentType && Object.keys(engine.stats.byContentType).length > 0 && (
                    <div className="mt-3 pt-3 border-t border-stone-100">
                      <span className="text-[10px] text-stone-400 uppercase">Per innholdstype</span>
                      <div className="mt-1 space-y-1">
                        {Object.entries(engine.stats.byContentType).map(([type, data]) => (
                          <div key={type} className="flex items-center justify-between text-xs">
                            <span className="text-stone-600">{type}</span>
                            <span className={`font-medium ${data.passRate >= 70 ? "text-[#D4AF37]" : "text-stone-500"}`}>
                              {data.passRate}% ({data.passed}/{data.generations})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {engines.every(e => !e.stats || e.stats.totalGenerations === 0) && (
                <div className="col-span-full bg-white border border-stone-200 p-8 text-center">
                  <BarChart3 size={32} className="mx-auto text-stone-300 mb-3" />
                  <p className="text-sm text-stone-500">Ingen generering utfort enna. Statistikk samles nar motorer brukes.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EngineCard({ engine, onUpdate }: { engine: EngineItem; onUpdate: (data: Record<string, unknown>) => void }) {
  return (
    <div className={`bg-white border p-4 ${
      engine.available === "active" ? "border-stone-200" : "border-stone-300 opacity-60"
    }`} data-testid={`engine-card-${engine.slug}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          {engine.type === "image" ? <Camera size={14} className="text-[#D4AF37]" /> : <Film size={14} className="text-[#D4AF37]" />}
          <span className="text-sm font-medium text-stone-800">{engine.name}</span>
        </div>
        <div className="flex items-center gap-1">
          <span className={`text-[10px] px-1.5 py-0.5 ${
            engine.available === "active" ? "bg-stone-100 text-stone-700" :
            engine.available === "maintenance" ? "bg-stone-100 text-stone-600" :
            "bg-stone-200 text-stone-600"
          }`}>{engine.available}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs mb-3">
        <div>
          <span className="text-stone-400">Provider</span>
          <p className="text-stone-700">{engine.provider}</p>
        </div>
        <div>
          <span className="text-stone-400">Modell</span>
          <p className="text-stone-700">{engine.modelId}</p>
        </div>
        <div>
          <span className="text-stone-400">Prioritet</span>
          <p className="text-stone-700">{engine.priority}</p>
        </div>
        <div>
          <span className="text-stone-400">Kostnad/gen</span>
          <p className="text-stone-700">${engine.costPerGeneration?.toFixed(2) || "0.00"}</p>
        </div>
      </div>
      {engine.capabilities?.modes && (
        <div className="flex flex-wrap gap-1 mb-3">
          {engine.capabilities.modes.map(mode => (
            <span key={mode} className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600">{mode}</span>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button
          onClick={() => onUpdate({ available: engine.available === "active" ? "inactive" : "active" })}
          className="text-[10px] px-2 py-1 border border-stone-200 text-stone-600 hover:border-stone-300"
          data-testid={`toggle-engine-${engine.slug}`}
        >
          {engine.available === "active" ? "Deaktiver" : "Aktiver"}
        </button>
      </div>
    </div>
  );
}

function QualityGateCard({ evaluation }: { evaluation: QualityGateEval }) {
  const [expanded, setExpanded] = useState(false);
  const passed = evaluation.passed === "true";

  return (
    <div className={`bg-white border p-3 ${passed ? "border-stone-200" : "border-stone-200"}`} data-testid={`qg-eval-${evaluation.id}`}>
      <button onClick={() => setExpanded(!expanded)} className="w-full text-left" data-testid={`qg-toggle-${evaluation.id}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {passed ? <CheckCircle size={14} className="text-[#D4AF37]" /> : <AlertTriangle size={14} className="text-stone-400" />}
            <span className="text-sm font-medium text-stone-800">
              Score: {evaluation.overallScore}/100
            </span>
            <span className={`text-[10px] px-1.5 py-0.5 ${passed ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-600"}`}>
              {passed ? "Godkjent" : "Underkjent"}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-stone-400">
            <span>{evaluation.engineSlug}</span>
            <span>Forsok {evaluation.attemptNumber}</span>
            <span>{new Date(evaluation.createdAt).toLocaleString("nb-NO")}</span>
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </div>
        </div>
      </button>
      {expanded && (
        <div className="mt-3 pt-3 border-t border-stone-100 space-y-3">
          {evaluation.scores && (
            <div>
              <span className="text-[10px] text-stone-500 uppercase tracking-wide">Score-breakdown</span>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 mt-1">
                {[
                  { label: "Komposisjon", value: evaluation.scores.composition },
                  { label: "Merkevaresamsvar", value: evaluation.scores.brandMatch },
                  { label: "Produktnoeyaktighet", value: evaluation.scores.productAccuracy },
                  { label: "Teknisk kvalitet", value: evaluation.scores.technicalQuality },
                  { label: "Malgrupperelevans", value: evaluation.scores.audienceRelevance },
                  { label: "Budskapsamsvar", value: evaluation.scores.messageMatch },
                ].map(s => (
                  <div key={s.label} className="flex items-center justify-between text-xs px-2 py-1 bg-stone-50">
                    <span className="text-stone-600">{s.label}</span>
                    <span className={`font-medium ${s.value >= 70 ? "text-[#D4AF37]" : s.value >= 50 ? "text-stone-500" : "text-stone-500"}`}>
                      {s.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {evaluation.feedback && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {evaluation.feedback.strengths.length > 0 && (
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Styrker</span>
                  <div className="mt-1 space-y-0.5">
                    {evaluation.feedback.strengths.map((s, i) => (
                      <div key={i} className="text-xs text-stone-700 px-2 py-0.5 bg-stone-50">{s}</div>
                    ))}
                  </div>
                </div>
              )}
              {evaluation.feedback.weaknesses.length > 0 && (
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Svakheter</span>
                  <div className="mt-1 space-y-0.5">
                    {evaluation.feedback.weaknesses.map((w, i) => (
                      <div key={i} className="text-xs text-stone-600 px-2 py-0.5 bg-stone-50">{w}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {evaluation.perspectiveMatch && (
            <div className="text-xs text-stone-500">
              Perspektiv-match: <span className="font-medium text-stone-700">{evaluation.perspectiveMatch}</span>
            </div>
          )}
          {evaluation.prompt && (
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Prompt</span>
              <p className="text-xs text-stone-600 mt-0.5 line-clamp-2">{evaluation.prompt}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
