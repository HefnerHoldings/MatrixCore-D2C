import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  FileCode,
  FileText,
  Search,
  ExternalLink,
  Check,
  X,
  Save,
  Edit,
  Globe,
  Eye,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { RichTextEditor } from "@/components/RichTextEditor";

interface PageSeo {
  id: string;
  path: string;
  title: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  seoScore: number | null;
  lastAnalyzed: string | null;
  issues: string | null;
  content: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StaticPage {
  path: string;
  name: string;
  description: string;
}

const STATIC_PAGES: StaticPage[] = [
  { path: "/", name: "Forsiden", description: "Hovedsiden med hero, produktinfo og bestillingsskjema" },
  { path: "/virkestoffer", name: "Virkestoffer", description: "Detaljert ingrediensoversikt med helsefordeler" },
  { path: "/slik-fungerer-det", name: "Slik fungerer det", description: "Trinn-for-trinn bruksguide" },
  { path: "/historier", name: "Historier", description: "Kundehistorier og erfaringer" },
  { path: "/support", name: "Kundeservice", description: "FAQ og kundestøtte" },
];

interface FormState {
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  content: string;
}

function calculateSeoScore(form: FormState): number {
  let score = 0;
  const checks = getSeoChecks(form);
  const passed = checks.filter((c) => c.pass).length;
  return Math.round((passed / checks.length) * 100);
}

function getSeoChecks(form: FormState) {
  return [
    {
      label: "Meta-tittel lengde (50-60 tegn)",
      pass: form.metaTitle.length >= 50 && form.metaTitle.length <= 60,
    },
    {
      label: "Meta-beskrivelse lengde (150-160 tegn)",
      pass: form.metaDescription.length >= 150 && form.metaDescription.length <= 160,
    },
    {
      label: "Søkeord definert",
      pass: form.keywords.trim().length > 0,
    },
    {
      label: "OG-tittel satt",
      pass: form.ogTitle.trim().length > 0,
    },
    {
      label: "OG-beskrivelse satt",
      pass: form.ogDescription.trim().length > 0,
    },
  ];
}

function getScoreColor(score: number | null) {
  if (score === null) return "bg-stone-200 text-stone-600";
  if (score <= 40) return "bg-red-100 text-red-700";
  if (score <= 70) return "bg-amber-100 text-amber-700";
  return "bg-green-100 text-green-700";
}

function getIssuesCount(issues: string | null): number {
  if (!issues) return 0;
  try {
    const parsed = JSON.parse(issues);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return issues.split(",").filter(Boolean).length;
  }
}

export function PagesTab() {
  const [expandedPath, setExpandedPath] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState>({
    metaTitle: "",
    metaDescription: "",
    keywords: "",
    canonicalUrl: "",
    ogTitle: "",
    ogDescription: "",
    ogImage: "",
    content: "",
  });
  const queryClient = useQueryClient();

  const { data: seoData = [] } = useQuery<PageSeo[]>({
    queryKey: ["seo-pages"],
    queryFn: async () => {
      const res = await fetch("/api/seo");
      if (!res.ok) return [];
      return res.json();
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (data: { path: string } & Partial<FormState>) => {
      const res = await fetch("/api/seo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error("Failed to save");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["seo-pages"] });
      setExpandedPath(null);
    },
  });

  const getSeoForPath = (path: string): PageSeo | undefined => {
    return seoData.find((s) => s.path === path);
  };

  const handleExpand = (page: StaticPage) => {
    if (expandedPath === page.path) {
      setExpandedPath(null);
      return;
    }
    const seo = getSeoForPath(page.path);
    setFormState({
      metaTitle: seo?.metaTitle || "",
      metaDescription: seo?.metaDescription || "",
      keywords: seo?.keywords || "",
      canonicalUrl: "",
      ogTitle: "",
      ogDescription: "",
      ogImage: "",
      content: seo?.content || "",
    });
    setExpandedPath(page.path);
  };

  const handleSave = (path: string) => {
    const score = calculateSeoScore(formState);
    saveMutation.mutate({
      path,
      metaTitle: formState.metaTitle,
      metaDescription: formState.metaDescription,
      keywords: formState.keywords,
      content: formState.content,
      seoScore: score,
    } as any);
  };

  const liveScore = calculateSeoScore(formState);
  const liveChecks = getSeoChecks(formState);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="panel-pages-tab">
      <div className="mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-pages-title">
          Sider
        </h2>
        <p className="text-stone-500 text-sm mt-1" data-testid="text-pages-subtitle">
          Administrer innhold og SEO for alle sider
        </p>
      </div>

      <div className="space-y-4" data-testid="list-pages">
        {STATIC_PAGES.map((page) => {
          const seo = getSeoForPath(page.path);
          const score = seo?.seoScore ?? null;
          const issuesCount = getIssuesCount(seo?.issues ?? null);
          const isExpanded = expandedPath === page.path;

          return (
            <div key={page.path} data-testid={`card-page-${page.path}`}>
              <div
                className="bg-white rounded-xl shadow-sm p-5 cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => handleExpand(page)}
                data-testid={`button-expand-${page.path}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4 flex-1 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-stone-100 flex items-center justify-center flex-shrink-0">
                      <FileCode size={18} className="text-[#D4AF37]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-medium text-[#1C1C1C]" data-testid={`text-page-name-${page.path}`}>
                          {page.name}
                        </h3>
                        <span className="text-xs text-stone-400 font-mono" data-testid={`text-page-path-${page.path}`}>
                          {page.path}
                        </span>
                      </div>
                      <p className="text-sm text-stone-500 truncate" data-testid={`text-page-desc-${page.path}`}>
                        {page.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-shrink-0">
                    {issuesCount > 0 && (
                      <span
                        className="flex items-center gap-1 text-xs text-amber-600"
                        data-testid={`badge-issues-${page.path}`}
                      >
                        <AlertTriangle size={14} />
                        {issuesCount} {issuesCount === 1 ? "problem" : "problemer"}
                      </span>
                    )}

                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-medium ${getScoreColor(score)}`}
                      data-testid={`badge-seo-score-${page.path}`}
                    >
                      {score !== null ? `${score}/100` : "Ikke analysert"}
                    </span>

                    <a
                      href={page.path}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="p-2 hover:bg-stone-100 rounded-lg transition-colors"
                      data-testid={`link-preview-${page.path}`}
                    >
                      <ExternalLink size={16} className="text-stone-400" />
                    </a>

                    <div className="p-2">
                      <Edit size={16} className="text-stone-400" />
                    </div>
                  </div>
                </div>
              </div>

              <AnimatePresence>
                {isExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.3, ease: "easeInOut" }}
                    className="overflow-hidden"
                  >
                    <div
                      className="bg-white rounded-b-xl shadow-sm border-t border-stone-100 p-6 -mt-2"
                      data-testid={`panel-edit-${page.path}`}
                    >
                      <Tabs defaultValue="innhold" className="w-full">
                        <TabsList className="mb-6" data-testid={`tabs-list-${page.path}`}>
                          <TabsTrigger value="innhold" data-testid={`tab-innhold-${page.path}`}>
                            <FileText size={14} className="mr-1.5" />
                            Innhold
                          </TabsTrigger>
                          <TabsTrigger value="seo" data-testid={`tab-seo-${page.path}`}>
                            <Search size={14} className="mr-1.5" />
                            SEO
                          </TabsTrigger>
                          <TabsTrigger value="og" data-testid={`tab-og-${page.path}`}>
                            <Globe size={14} className="mr-1.5" />
                            Open Graph
                          </TabsTrigger>
                        </TabsList>

                        <TabsContent value="innhold" data-testid={`panel-innhold-${page.path}`}>
                          <div style={{ minHeight: "400px" }} data-testid={`editor-content-${page.path}`}>
                            <RichTextEditor
                              content={formState.content}
                              onChange={(html) => setFormState({ ...formState, content: html })}
                              placeholder="Skriv sideinnhold her..."
                            />
                          </div>
                        </TabsContent>

                        <TabsContent value="seo">
                          <div className="space-y-4">
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <label className="text-sm font-medium text-stone-700">Meta-tittel</label>
                                <span
                                  className={`text-xs ${
                                    formState.metaTitle.length > 60 ? "text-red-500" : "text-stone-400"
                                  }`}
                                  data-testid={`counter-meta-title-${page.path}`}
                                >
                                  {formState.metaTitle.length}/60
                                </span>
                              </div>
                              <Input
                                value={formState.metaTitle}
                                onChange={(e) => setFormState({ ...formState, metaTitle: e.target.value })}
                                placeholder="Sidetittel for søkemotorer"
                                data-testid={`input-meta-title-${page.path}`}
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <label className="text-sm font-medium text-stone-700">Meta-beskrivelse</label>
                                <span
                                  className={`text-xs ${
                                    formState.metaDescription.length > 160 ? "text-red-500" : "text-stone-400"
                                  }`}
                                  data-testid={`counter-meta-desc-${page.path}`}
                                >
                                  {formState.metaDescription.length}/160
                                </span>
                              </div>
                              <Textarea
                                value={formState.metaDescription}
                                onChange={(e) => setFormState({ ...formState, metaDescription: e.target.value })}
                                placeholder="Kort beskrivelse av siden for søkemotorer"
                                rows={3}
                                data-testid={`input-meta-desc-${page.path}`}
                              />
                            </div>

                            <div>
                              <label className="text-sm font-medium text-stone-700 block mb-1.5">Søkeord</label>
                              <Input
                                value={formState.keywords}
                                onChange={(e) => setFormState({ ...formState, keywords: e.target.value })}
                                placeholder="søkeord1, søkeord2, søkeord3"
                                data-testid={`input-keywords-${page.path}`}
                              />
                              <p className="text-xs text-stone-400 mt-1">Kommaseparerte søkeord</p>
                            </div>

                            <div>
                              <label className="text-sm font-medium text-stone-700 block mb-1.5">Canonical URL</label>
                              <Input
                                value={formState.canonicalUrl}
                                onChange={(e) => setFormState({ ...formState, canonicalUrl: e.target.value })}
                                placeholder="https://example.com/side"
                                data-testid={`input-canonical-${page.path}`}
                              />
                            </div>
                          </div>
                        </TabsContent>

                        <TabsContent value="og">
                          <div className="space-y-4">
                            <div>
                              <label className="text-sm font-medium text-stone-700 block mb-1.5">OG Tittel</label>
                              <Input
                                value={formState.ogTitle}
                                onChange={(e) => setFormState({ ...formState, ogTitle: e.target.value })}
                                placeholder="Tittel for deling på sosiale medier"
                                data-testid={`input-og-title-${page.path}`}
                              />
                            </div>

                            <div>
                              <label className="text-sm font-medium text-stone-700 block mb-1.5">OG Beskrivelse</label>
                              <Textarea
                                value={formState.ogDescription}
                                onChange={(e) => setFormState({ ...formState, ogDescription: e.target.value })}
                                placeholder="Beskrivelse for deling på sosiale medier"
                                rows={3}
                                data-testid={`input-og-desc-${page.path}`}
                              />
                            </div>

                            <div>
                              <label className="text-sm font-medium text-stone-700 block mb-1.5">OG Bilde URL</label>
                              <Input
                                value={formState.ogImage}
                                onChange={(e) => setFormState({ ...formState, ogImage: e.target.value })}
                                placeholder="https://example.com/bilde.jpg"
                                data-testid={`input-og-image-${page.path}`}
                              />
                            </div>
                          </div>
                        </TabsContent>
                      </Tabs>

                      <div className="mt-6 p-4 bg-stone-50 rounded-lg" data-testid={`panel-google-preview-${page.path}`}>
                        <h4 className="text-xs font-medium text-stone-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                          <Eye size={14} />
                          Google-forhåndsvisning
                        </h4>
                        <div className="bg-white rounded-lg p-4 border border-stone-200">
                          <p
                            className="text-lg text-blue-700 hover:underline cursor-pointer leading-snug truncate"
                            data-testid={`preview-title-${page.path}`}
                          >
                            {formState.metaTitle || page.name + " – Royal Tan"}
                          </p>
                          <p
                            className="text-sm text-green-700 mt-0.5 truncate"
                            data-testid={`preview-url-${page.path}`}
                          >
                            https://royaltan.no{page.path}
                          </p>
                          <p
                            className="text-sm text-stone-600 mt-1 line-clamp-2"
                            data-testid={`preview-desc-${page.path}`}
                          >
                            {formState.metaDescription || page.description}
                          </p>
                        </div>
                      </div>

                      <div className="mt-6 p-4 bg-stone-50 rounded-lg" data-testid={`panel-seo-analysis-${page.path}`}>
                        <h4 className="text-xs font-medium text-stone-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                          <Search size={14} />
                          SEO-analyse
                        </h4>

                        <div className="space-y-2 mb-4">
                          {liveChecks.map((check, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-2 text-sm"
                              data-testid={`seo-check-${idx}-${page.path}`}
                            >
                              {check.pass ? (
                                <Check size={16} className="text-green-500 flex-shrink-0" />
                              ) : (
                                <X size={16} className="text-red-500 flex-shrink-0" />
                              )}
                              <span className={check.pass ? "text-stone-700" : "text-stone-500"}>
                                {check.label}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 pt-3 border-t border-stone-200">
                          <span className="text-sm font-medium text-stone-600">Total score:</span>
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-medium ${getScoreColor(liveScore)}`}
                            data-testid={`badge-live-score-${page.path}`}
                          >
                            {liveScore}/100
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-stone-100">
                        <Button
                          variant="outline"
                          onClick={() => setExpandedPath(null)}
                          data-testid={`button-cancel-${page.path}`}
                        >
                          <X size={14} className="mr-1.5" />
                          Avbryt
                        </Button>
                        <Button
                          onClick={() => handleSave(page.path)}
                          disabled={saveMutation.isPending}
                          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                          data-testid={`button-save-${page.path}`}
                        >
                          <Save size={14} className="mr-1.5" />
                          {saveMutation.isPending ? "Lagrer..." : "Lagre"}
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
