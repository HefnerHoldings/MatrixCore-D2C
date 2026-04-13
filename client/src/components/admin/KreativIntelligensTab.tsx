import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Brain, Package, BookOpen, Dna, Trophy, Lightbulb,
  Plus, Save, RefreshCw, ChevronDown, ChevronRight,
  Target, Sparkles, AlertTriangle, CheckCircle, Loader2,
  Edit2, Trash2, Eye, X,
} from "lucide-react";
import { toast } from "@/hooks/use-toast";

type IntelligenceSection = "product-profiles" | "brandbook" | "creative-dna" | "playbook" | "strategy-briefs";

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

const sectionConfig: Array<{ id: IntelligenceSection; label: string; icon: typeof Brain }> = [
  { id: "product-profiles", label: "Produktprofiler", icon: Package },
  { id: "brandbook", label: "Brandbook", icon: BookOpen },
  { id: "creative-dna", label: "Kreativ DNA", icon: Dna },
  { id: "playbook", label: "Playbook", icon: Trophy },
  { id: "strategy-briefs", label: "Strategibriefs", icon: Lightbulb },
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
  };

  const resolveSection = (s?: string): IntelligenceSection => {
    if (!s) return "product-profiles";
    return sectionMap[s] ?? "product-profiles";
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
            { label: "Produkter", value: overview.products, icon: Package },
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

      <div className="flex gap-1 border-b border-stone-200 mb-6">
        {sectionConfig.map((sec) => (
          <button
            key={sec.id}
            onClick={() => setActiveSection(sec.id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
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

      {activeSection === "product-profiles" && <ProductProfilesSection />}
      {activeSection === "brandbook" && <BrandbookSection />}
      {activeSection === "creative-dna" && <CreativeDnaSection />}
      {activeSection === "playbook" && <PlaybookSection />}
      {activeSection === "strategy-briefs" && <StrategyBriefsSection />}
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
              className="p-0.5 text-stone-400 hover:text-red-500"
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
            placeholder={`Ny ${label.toLowerCase()}...`}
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
    onError: () => toast({ title: "Feil", description: "Kunne ikke opprette profil", variant: "destructive" }),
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
          <p className="text-sm text-stone-500 mb-3">Ingen produkter registrert ennå.</p>
          <button
            onClick={() => seedMutation.mutate()}
            className="text-xs text-[#D4AF37] hover:underline"
            data-testid="button-seed-empty"
          >
            Opprett Royal Tan-profil automatisk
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
                    selectedProductId === product.id
                      ? "border-[#D4AF37] bg-[#D4AF37]/5"
                      : "border-stone-200 bg-white hover:border-stone-300"
                  }`}
                  data-testid={`product-card-${product.slug}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-stone-800">{product.name}</span>
                    {hasProfile ? (
                      <CheckCircle size={14} className="text-emerald-500" />
                    ) : (
                      <AlertTriangle size={14} className="text-amber-500" />
                    )}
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
                  <button
                    onClick={() => startEditing(selectedProfile)}
                    className="flex items-center gap-1 px-2 py-1 text-xs text-stone-600 hover:text-[#D4AF37] border border-stone-200 hover:border-[#D4AF37] transition-colors"
                    data-testid="button-edit-profile"
                  >
                    <Edit2 size={10} />
                    Rediger
                  </button>
                </div>
                <p className="text-sm text-stone-700 mt-1">{selectedProfile.summary || "—"}</p>
                <div className="grid grid-cols-2 gap-4">
                  <ListSection title="USPer" items={selectedProfile.usps || []} color="emerald" />
                  <ListSection title="Godkjente påstander" items={selectedProfile.allowedClaims || []} color="stone" />
                  <ListSection title="Forbudte påstander" items={selectedProfile.forbiddenClaims || []} color="red" />
                  <ListSection title="Målgrupper" items={selectedProfile.audiences || []} color="purple" />
                  <ListSection title="Innvendinger" items={selectedProfile.objections || []} color="amber" />
                  <ListSection title="Kjøpsdrivere" items={selectedProfile.purchaseDrivers || []} color="stone" />
                </div>
                {selectedProfile.ingredients && selectedProfile.ingredients.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">Ingredienser</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {selectedProfile.ingredients.map((ing, i) => (
                        <span key={i} className="text-xs px-2 py-0.5 bg-stone-100 text-stone-600 border border-stone-200">
                          {ing.name} {ing.amount}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : selectedProfile && editing ? (
              <div className="bg-white border border-[#D4AF37] p-4 space-y-4" data-testid="profile-edit-form">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-stone-700 uppercase tracking-wide">Rediger profil</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setEditing(false)}
                      className="flex items-center gap-1 px-2 py-1 text-xs text-stone-500 hover:text-stone-700 border border-stone-200"
                      data-testid="button-cancel-edit"
                    >
                      <X size={10} /> Avbryt
                    </button>
                    <button
                      onClick={() => updateProfileMutation.mutate({ id: selectedProfile.id, data: editData })}
                      disabled={updateProfileMutation.isPending}
                      className="flex items-center gap-1 px-3 py-1 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
                      data-testid="button-save-profile"
                    >
                      {updateProfileMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                      Lagre
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-xs text-stone-500 uppercase tracking-wide">Sammendrag</span>
                  <textarea
                    value={editData.summary || ""}
                    onChange={(e) => setEditData({ ...editData, summary: e.target.value })}
                    className="w-full mt-1 text-sm px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none text-stone-700 resize-none"
                    rows={2}
                    data-testid="input-summary"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <EditableListField label="USPer" items={editData.usps || []} onChange={(v) => setEditData({ ...editData, usps: v })} />
                  <EditableListField label="Godkjente påstander" items={editData.allowedClaims || []} onChange={(v) => setEditData({ ...editData, allowedClaims: v })} />
                  <EditableListField label="Forbudte påstander" items={editData.forbiddenClaims || []} onChange={(v) => setEditData({ ...editData, forbiddenClaims: v })} />
                  <EditableListField label="Målgrupper" items={editData.audiences || []} onChange={(v) => setEditData({ ...editData, audiences: v })} />
                  <EditableListField label="Innvendinger" items={editData.objections || []} onChange={(v) => setEditData({ ...editData, objections: v })} />
                  <EditableListField label="Kjøpsdrivere" items={editData.purchaseDrivers || []} onChange={(v) => setEditData({ ...editData, purchaseDrivers: v })} />
                </div>
                <div>
                  <span className="text-xs text-stone-500 uppercase tracking-wide">Visuell prioritet</span>
                  <input
                    type="text"
                    value={editData.visualPriorityRule || ""}
                    onChange={(e) => setEditData({ ...editData, visualPriorityRule: e.target.value })}
                    className="w-full mt-1 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none text-stone-700"
                    data-testid="input-visual-priority"
                  />
                </div>
              </div>
            ) : selectedProductId ? (
              <div className="bg-white border border-stone-200 p-8 text-center">
                <p className="text-sm text-stone-500">Ingen profil funnet for dette produktet.</p>
              </div>
            ) : (
              <div className="bg-white border border-stone-200 p-8 text-center">
                <p className="text-sm text-stone-500">Velg et produkt for å se profilen.</p>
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
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
    red: "bg-red-50 text-red-700 border-red-200",
    purple: "bg-purple-50 text-purple-700 border-purple-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    stone: "bg-stone-50 text-stone-700 border-stone-200",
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

  const categoryLabels: Record<string, string> = {
    tone: "Tone & Stemme",
    visual: "Visuelt",
    layout: "Layout",
    logo: "Logo",
  };

  const grouped = rules.reduce<Record<string, BrandRuleItem[]>>((acc, rule) => {
    const cat = rule.category || "other";
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(rule);
    return acc;
  }, {});

  useEffect(() => {
    if (bbooks.length > 0 && !selectedBrandbookId) {
      setSelectedBrandbookId(bbooks[0].id);
    }
  }, [bbooks, selectedBrandbookId]);

  return (
    <div data-testid="section-brandbook">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide">Brandbook</h2>
        {selectedBrandbookId && (
          <button
            onClick={() => setAddingRule(true)}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
            data-testid="button-add-rule"
          >
            <Plus size={12} /> Ny regel
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={20} className="animate-spin text-stone-400" />
        </div>
      ) : bbooks.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <BookOpen size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">Ingen brandbook opprettet ennå. Seed Royal Tan-profilen først.</p>
        </div>
      ) : (
        <div>
          <div className="flex gap-2 mb-4">
            {bbooks.map((book) => (
              <div key={book.id} className="flex items-center gap-1">
                {editingBookId === book.id ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={editBookName}
                      onChange={(e) => setEditBookName(e.target.value)}
                      className="px-2 py-1 text-xs border border-[#D4AF37] focus:outline-none"
                      data-testid={`edit-book-name-${book.id}`}
                    />
                    <button
                      onClick={() => updateBookMutation.mutate({ id: book.id, name: editBookName })}
                      className="p-1 text-[#D4AF37] hover:text-[#C4A030]"
                      data-testid={`save-book-name-${book.id}`}
                    >
                      <Save size={12} />
                    </button>
                    <button onClick={() => setEditingBookId(null)} className="p-1 text-stone-400 hover:text-stone-600">
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      onClick={() => setSelectedBrandbookId(book.id)}
                      className={`px-3 py-1.5 text-xs font-medium border transition-colors ${
                        selectedBrandbookId === book.id
                          ? "border-[#D4AF37] bg-[#D4AF37]/10 text-stone-800"
                          : "border-stone-200 bg-white text-stone-600 hover:border-stone-300"
                      }`}
                      data-testid={`brandbook-tab-${book.id}`}
                    >
                      {book.name} v{book.version}
                    </button>
                    <button
                      onClick={() => { setEditingBookId(book.id); setEditBookName(book.name); }}
                      className="p-1 text-stone-400 hover:text-[#D4AF37]"
                      data-testid={`edit-book-${book.id}`}
                    >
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
                  <select
                    value={newRule.category}
                    onChange={(e) => setNewRule({ ...newRule, category: e.target.value })}
                    className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
                    data-testid="select-rule-category"
                  >
                    <option value="tone">Tone</option>
                    <option value="visual">Visuelt</option>
                    <option value="layout">Layout</option>
                    <option value="logo">Logo</option>
                  </select>
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Regeltype</span>
                  <input
                    type="text"
                    value={newRule.ruleType}
                    onChange={(e) => setNewRule({ ...newRule, ruleType: e.target.value })}
                    placeholder="f.eks. tone_words"
                    className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
                    data-testid="input-rule-type"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Verdi (JSON)</span>
                  <input
                    type="text"
                    value={newRule.value}
                    onChange={(e) => setNewRule({ ...newRule, value: e.target.value })}
                    placeholder='["verdi1", "verdi2"]'
                    className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
                    data-testid="input-rule-value"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-stone-500 uppercase">Prioritet</span>
                  <input
                    type="number"
                    value={newRule.priority}
                    onChange={(e) => setNewRule({ ...newRule, priority: parseInt(e.target.value) || 0 })}
                    className="w-full mt-0.5 text-xs px-2 py-1 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
                    data-testid="input-rule-priority"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    let parsedValue: unknown;
                    try { parsedValue = JSON.parse(newRule.value); } catch { parsedValue = newRule.value; }
                    addRuleMutation.mutate({
                      brandbookId: selectedBrandbookId,
                      category: newRule.category,
                      ruleType: newRule.ruleType,
                      value: parsedValue,
                      priority: newRule.priority,
                    });
                  }}
                  disabled={!newRule.ruleType || addRuleMutation.isPending}
                  className="flex items-center gap-1 px-3 py-1 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
                  data-testid="button-save-rule"
                >
                  {addRuleMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />}
                  Lagre regel
                </button>
                <button
                  onClick={() => setAddingRule(false)}
                  className="text-xs text-stone-500 hover:text-stone-700"
                  data-testid="button-cancel-rule"
                >
                  Avbryt
                </button>
              </div>
            </div>
          )}

          {Object.entries(grouped).map(([category, categoryRules]) => (
            <div key={category} className="mb-4">
              <h3 className="text-xs font-semibold text-stone-600 uppercase tracking-wide mb-2">
                {categoryLabels[category] || category}
              </h3>
              <div className="space-y-2">
                {categoryRules.map((rule) => (
                  <div key={rule.id} className="bg-white border border-stone-200 p-3 flex items-start justify-between" data-testid={`rule-${rule.id}`}>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-medium text-stone-700">{rule.ruleType}</span>
                        <span className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-500">pri: {rule.priority}</span>
                        {rule.platformException && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-700">{rule.platformException}</span>
                        )}
                      </div>
                      <pre className="text-xs text-stone-600 whitespace-pre-wrap break-all">
                        {typeof rule.value === "string" ? rule.value : JSON.stringify(rule.value, null, 2)}
                      </pre>
                    </div>
                    <button
                      onClick={() => deleteMutation.mutate(rule.id)}
                      className="ml-2 p-1 text-stone-400 hover:text-red-500 transition-colors"
                      data-testid={`delete-rule-${rule.id}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CreativeDnaSection() {
  const { data: dnaItems = [], isLoading } = useQuery<CreativeDnaItem[]>({
    queryKey: ["ci-creative-dna"],
    queryFn: () => apiRequest<CreativeDnaItem[]>("/api/creative-intelligence/creative-dna"),
  });

  return (
    <div data-testid="section-creative-dna">
      <h2 className="text-sm font-semibold text-stone-700 uppercase tracking-wide mb-4">Kreativ DNA</h2>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={20} className="animate-spin text-stone-400" />
        </div>
      ) : dnaItems.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Dna size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">Ingen kreativ DNA-oppføringer ennå.</p>
          <p className="text-xs text-stone-400 mt-1">DNA-klassifiseringer opprettes automatisk når annonser genereres.</p>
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
        <div className="flex items-center justify-center py-12">
          <Loader2 size={20} className="animate-spin text-stone-400" />
        </div>
      ) : playbooks.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Trophy size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">Ingen playbook-data ennå.</p>
          <p className="text-xs text-stone-400 mt-1">Playbooks fylles automatisk av analyseenginen basert på annonseytelse.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {playbooks.map((pb) => (
            <div key={pb.id} className="bg-white border border-stone-200 p-4" data-testid={`playbook-${pb.id}`}>
              <h3 className="text-sm font-medium text-stone-800 mb-3">{getProductName(pb.productId)}</h3>
              <div className="grid grid-cols-2 gap-4">
                {pb.winningPatterns.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">Vinnende mønstre</span>
                    <div className="mt-1 space-y-1">
                      {pb.winningPatterns.map((p, i) => (
                        <div key={i} className="text-xs px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {p.pattern} (score: {p.score})
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {pb.losingPatterns.length > 0 && (
                  <div>
                    <span className="text-xs text-stone-500 uppercase tracking-wide">Tapende mønstre</span>
                    <div className="mt-1 space-y-1">
                      {pb.losingPatterns.map((p, i) => (
                        <div key={i} className="text-xs px-2 py-1 bg-red-50 text-red-700 border border-red-200">
                          {p.pattern} (score: {p.score})
                        </div>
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
        <button
          onClick={() => setShowGenerator(!showGenerator)}
          className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
          data-testid="button-generate-brief"
        >
          <Sparkles size={12} /> Generer brief
        </button>
      </div>

      {showGenerator && (
        <div className="bg-white border border-[#D4AF37] p-4 mb-4 space-y-3" data-testid="generate-brief-form">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Produkt</span>
              <select
                value={genForm.productId}
                onChange={(e) => setGenForm({ ...genForm, productId: e.target.value })}
                className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
                data-testid="select-brief-product"
              >
                <option value="">Velg produkt...</option>
                {ciProducts.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <span className="text-[10px] text-stone-500 uppercase">Funnel-steg</span>
              <select
                value={genForm.funnelStage}
                onChange={(e) => setGenForm({ ...genForm, funnelStage: e.target.value })}
                className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
                data-testid="select-brief-funnel"
              >
                <option value="tofu">TOFU (Awareness)</option>
                <option value="mofu">MOFU (Consideration)</option>
                <option value="bofu">BOFU (Conversion)</option>
              </select>
            </div>
          </div>
          <div>
            <span className="text-[10px] text-stone-500 uppercase">Mål</span>
            <input
              type="text"
              value={genForm.goal}
              onChange={(e) => setGenForm({ ...genForm, goal: e.target.value })}
              placeholder="f.eks. Øke merkekjennskap blant kvinner 25-45"
              className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
              data-testid="input-brief-goal"
            />
          </div>
          <div>
            <span className="text-[10px] text-stone-500 uppercase">Målgruppe (valgfritt)</span>
            <input
              type="text"
              value={genForm.targetAudience}
              onChange={(e) => setGenForm({ ...genForm, targetAudience: e.target.value })}
              placeholder="f.eks. Kvinner 25-45 interessert i hudpleie"
              className="w-full mt-0.5 text-xs px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none"
              data-testid="input-brief-audience"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => generateMutation.mutate({
                productId: genForm.productId,
                goal: genForm.goal,
                funnelStage: genForm.funnelStage,
                targetAudience: genForm.targetAudience || undefined,
              })}
              disabled={!genForm.productId || !genForm.goal || generateMutation.isPending}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] disabled:opacity-50"
              data-testid="button-submit-generate"
            >
              {generateMutation.isPending ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
              Generer
            </button>
            <button
              onClick={() => setShowGenerator(false)}
              className="text-xs text-stone-500 hover:text-stone-700"
              data-testid="button-cancel-generate"
            >
              Avbryt
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={20} className="animate-spin text-stone-400" />
        </div>
      ) : briefs.length === 0 ? (
        <div className="bg-white border border-stone-200 p-8 text-center">
          <Lightbulb size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-500">Ingen strategibriefs opprettet ennå.</p>
          <p className="text-xs text-stone-400 mt-1">Klikk «Generer brief» for å opprette en basert på produktprofiler og brandbook-regler.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {briefs.map((brief) => (
            <div key={brief.id} className="bg-white border border-stone-200" data-testid={`brief-${brief.id}`}>
              <button
                onClick={() => setExpandedId(expandedId === brief.id ? null : brief.id)}
                className="w-full p-3 flex items-center justify-between text-left"
                data-testid={`brief-toggle-${brief.id}`}
              >
                <div className="flex items-center gap-3">
                  {expandedId === brief.id ? <ChevronDown size={14} className="text-stone-400" /> : <ChevronRight size={14} className="text-stone-400" />}
                  <div>
                    <span className="text-sm font-medium text-stone-800">{brief.goal}</span>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className={`text-[10px] px-1.5 py-0.5 font-medium ${
                        brief.funnelStage === "tofu" ? "bg-stone-200 text-stone-700" :
                        brief.funnelStage === "mofu" ? "bg-stone-300 text-stone-800" :
                        "bg-stone-100 text-stone-600"
                      }`}>{brief.funnelStage.toUpperCase()}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 ${
                        brief.status === "active" ? "bg-emerald-100 text-emerald-700" :
                        brief.status === "completed" ? "bg-stone-200 text-stone-600" :
                        "bg-amber-100 text-amber-700"
                      }`}>{brief.status}</span>
                    </div>
                  </div>
                </div>
                <span className="text-[10px] text-stone-400">{new Date(brief.createdAt).toLocaleDateString("nb-NO")}</span>
              </button>
              {expandedId === brief.id && (
                <div className="px-3 pb-3 border-t border-stone-100 pt-3 space-y-3" data-testid={`brief-detail-${brief.id}`}>
                  {brief.primaryHook && (
                    <div>
                      <span className="text-xs text-stone-500 uppercase tracking-wide">Primær hook</span>
                      <p className="text-sm text-stone-700 mt-0.5">{brief.primaryHook}</p>
                    </div>
                  )}
                  {brief.targetAudience && (
                    <div>
                      <span className="text-xs text-stone-500 uppercase tracking-wide">Målgruppe</span>
                      <p className="text-sm text-stone-700 mt-0.5">{brief.targetAudience}</p>
                    </div>
                  )}
                  {brief.toneDirective && (
                    <div>
                      <span className="text-xs text-stone-500 uppercase tracking-wide">Tone</span>
                      <p className="text-sm text-stone-700 mt-0.5">{brief.toneDirective}</p>
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-3">
                    {brief.secondaryHooks.length > 0 && (
                      <div>
                        <span className="text-[10px] text-stone-500 uppercase">Sekundære hooks</span>
                        <div className="mt-1 space-y-0.5">
                          {brief.secondaryHooks.map((h, i) => (
                            <div key={i} className="text-xs px-2 py-0.5 bg-stone-50 text-stone-600 border border-stone-200">{h}</div>
                          ))}
                        </div>
                      </div>
                    )}
                    {brief.testVariables.length > 0 && (
                      <div>
                        <span className="text-[10px] text-stone-500 uppercase">Testvariabler</span>
                        <div className="mt-1 space-y-0.5">
                          {brief.testVariables.map((v, i) => (
                            <div key={i} className="text-xs px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200">{v}</div>
                          ))}
                        </div>
                      </div>
                    )}
                    {brief.recommendedFormats.length > 0 && (
                      <div>
                        <span className="text-[10px] text-stone-500 uppercase">Formater</span>
                        <div className="mt-1 space-y-0.5">
                          {brief.recommendedFormats.map((f, i) => (
                            <div key={i} className="text-xs px-2 py-0.5 bg-stone-50 text-stone-600 border border-stone-200">{f}</div>
                          ))}
                        </div>
                      </div>
                    )}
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
