import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import {
  Search,
  X,
  Plus,
  Download,
  ArrowLeft,
  Edit3,
  Save,
  Archive,
  CheckCircle2,
  ChevronRight,
  Loader2,
  Tag,
  History,
  MessageSquare,
  Send,
  BookOpen,
  ArrowUpRight,
  Filter,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { KBEntry } from "./types";
import { KB_CATEGORIES, KB_SOURCES, HYPOTHESIS_STATUSES, getCategoryMeta } from "./utils";

import { useTranslation } from "react-i18next";
function hypothesisStatusBadge(status: string | null) {
  if (!status) return null;
  const map: Record<string, string> = {
    untested: "bg-stone-100 text-stone-600",
    testing: "bg-stone-100 text-stone-600",
    confirmed: "bg-stone-50 text-stone-700",
    disproven: "bg-stone-50 text-stone-500",
    inconclusive: "bg-stone-50 text-stone-600",
  };
  const labels: Record<string, string> = {
    untested: "Ikke testet",
    testing: "Under testing",
    confirmed: "Bekreftet",
    disproven: "Motbevist",
    inconclusive: "Uavklart",
  };
  return (
    <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${map[status] || "bg-stone-100 text-stone-500"}`}>
      {labels[status] || status}
    </span>
  );
}

export function KnowledgeBaseSection() {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [showInactive, setShowInactive] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<KBEntry | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingEntry, setEditingEntry] = useState<KBEntry | null>(null);
  const [commentText, setCommentText] = useState("");

  const [newEntry, setNewEntry] = useState({
    category: "internal_learning",
    title: "",
    content: "",
    source: "manual",
    sourceUrl: "",
    tags: "",
    confidence: 0.7,
    hypothesisStatus: "",
  });

  const isSearching = searchQuery.trim().length >= 2;

  const { data: entries = [], isLoading } = useQuery<KBEntry[]>({
    queryKey: ["kb-entries", categoryFilter, showInactive],
    queryFn: () => {
      const params = new URLSearchParams();
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (showInactive) params.set("active", "false");
      return apiRequest<KBEntry[]>(`/api/admin/marketing/knowledge-base?${params}`);
    },
    enabled: !isSearching,
  });

  const { data: searchResults = [], isLoading: isSearchLoading } = useQuery<KBEntry[]>({
    queryKey: ["kb-search", searchQuery],
    queryFn: () => apiRequest<KBEntry[]>(`/api/admin/marketing/knowledge-base/search?q=${encodeURIComponent(searchQuery.trim())}`),
    enabled: isSearching,
  });

  const displayEntries = isSearching ? searchResults : entries;

  const filteredEntries = useMemo(() => {
    let result = displayEntries;
    if (sourceFilter !== "all") {
      result = result.filter(e => e.source === sourceFilter);
    }
    return result;
  }, [displayEntries, sourceFilter]);

  const groupedEntries = useMemo(() => {
    const groups: Record<string, KBEntry[]> = {};
    for (const entry of filteredEntries) {
      const cat = entry.category;
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(entry);
    }
    return groups;
  }, [filteredEntries]);

  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest("/api/admin/marketing/knowledge-base", {
      method: "POST",
      body: JSON.stringify(data),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kb-entries"] });
      setShowAddForm(false);
      setNewEntry({ category: "internal_learning", title: "", content: "", source: "manual", sourceUrl: "", tags: "", confidence: 0.7, hypothesisStatus: "" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => apiRequest(`/api/admin/marketing/knowledge-base/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["kb-entries"] });
      queryClient.invalidateQueries({ queryKey: ["kb-search"] });
      setEditingEntry(null);
      setSelectedEntry(null);
    },
  });

  const handleCreate = () => {
    const tags = newEntry.tags.split(",").map(t => t.trim()).filter(Boolean);
    createMutation.mutate({
      ...newEntry,
      tags,
      sourceUrl: newEntry.sourceUrl || null,
      hypothesisStatus: newEntry.hypothesisStatus || null,
    });
  };

  const handleExport = (format: "json" | "markdown") => {
    const data = filteredEntries;
    let content: string;
    let filename: string;
    let mimeType: string;

    if (format === "json") {
      content = JSON.stringify(data, null, 2);
      filename = `kunnskapsbase-${new Date().toISOString().slice(0, 10)}.json`;
      mimeType = "application/json";
    } else {
      content = data.map(e => {
        const cat = getCategoryMeta(e.category);
        return `## ${e.title}\n\n**Kategori:** ${cat.label}\n**Kilde:** ${e.source}\n**Konfidens:** ${Math.round(e.confidence * 100)}%\n**Opprettet:** ${new Date(e.createdAt).toLocaleDateString("nb-NO")}\n${e.tags.length > 0 ? `**Tags:** ${e.tags.join(", ")}\n` : ""}\n${e.content}\n\n---\n`;
      }).join("\n");
      filename = `kunnskapsbase-${new Date().toISOString().slice(0, 10)}.md`;
      mimeType = "text/markdown";
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (selectedEntry) {
    const cat = getCategoryMeta(selectedEntry.category);
    const CatIcon = cat.icon;
    const isEditing = editingEntry?.id === selectedEntry.id;

    return (
      <div className="space-y-4" data-testid="kb-detail-view">
        <button
          onClick={() => { setSelectedEntry(null); setEditingEntry(null); }}
          className="flex items-center gap-1 text-xs text-stone-500 hover:text-stone-700 transition-colors"
          data-testid="button-kb-back"
        >
          <ArrowLeft size={12} />
          {t("knowledgeBaseSection:tilbakeTilKunnskapsbasen")}
        </button>

        <div className="bg-white border border-stone-200 overflow-hidden">
          <div className="p-5 border-b border-stone-100">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded border ${cat.color}`}>
                    <CatIcon size={10} />
                    {cat.label}
                  </span>
                  {selectedEntry.hypothesisStatus && hypothesisStatusBadge(selectedEntry.hypothesisStatus)}
                  {!selectedEntry.isActive && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-stone-100 text-stone-500">Deaktivert</span>
                  )}
                  {selectedEntry.supersededBy && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-stone-50 text-stone-600 flex items-center gap-0.5">
                      <History size={8} />
                      Erstattet
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold text-stone-900" data-testid="text-kb-detail-title">{selectedEntry.title}</h3>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditingEntry(isEditing ? null : selectedEntry)}
                  className="h-7 px-2 text-xs"
                  data-testid="button-kb-edit"
                >
                  <Edit3 size={12} className="mr-1" />
                  {isEditing ? t("knowledgeBaseSection:avbryt") : t("knowledgeBaseSection:rediger")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => updateMutation.mutate({ id: selectedEntry.id, data: { isActive: !selectedEntry.isActive } })}
                  className="h-7 px-2 text-xs"
                  data-testid="button-kb-toggle-active"
                >
                  {selectedEntry.isActive ? <Archive size={12} className="mr-1" /> : <CheckCircle2 size={12} className="mr-1" />}
                  {selectedEntry.isActive ? "Deaktiver" : "Aktiver"}
                </Button>
              </div>
            </div>
          </div>

          {isEditing ? (
            <div className="p-5 space-y-3">
              <div>
                <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Tittel</label>
                <Input
                  value={editingEntry.title}
                  onChange={(e) => setEditingEntry({ ...editingEntry, title: e.target.value })}
                  className="mt-1 text-sm"
                  data-testid="input-kb-edit-title"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Innhold</label>
                <Textarea
                  value={editingEntry.content}
                  onChange={(e) => setEditingEntry({ ...editingEntry, content: e.target.value })}
                  rows={8}
                  className="mt-1 text-sm"
                  data-testid="input-kb-edit-content"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kategori</label>
                  <Select value={editingEntry.category} onValueChange={(v) => setEditingEntry({ ...editingEntry, category: v })}>
                    <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-edit-category">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KB_CATEGORIES.map(c => (
                        <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Konfidens</label>
                  <Input
                    type="number"
                    min={0}
                    max={1}
                    step={0.1}
                    value={editingEntry.confidence}
                    onChange={(e) => setEditingEntry({ ...editingEntry, confidence: parseFloat(e.target.value) || 0 })}
                    className="mt-1 h-8 text-xs"
                    data-testid="input-kb-edit-confidence"
                  />
                </div>
              </div>
              {(editingEntry.category === "hypothesis" || editingEntry.category === "theory") && (
                <div>
                  <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Hypotese-status</label>
                  <Select value={editingEntry.hypothesisStatus || ""} onValueChange={(v) => setEditingEntry({ ...editingEntry, hypothesisStatus: v || null })}>
                    <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-edit-hypothesis">
                      <SelectValue placeholder={t("knowledgeBaseSection:velgStatus")} />
                    </SelectTrigger>
                    <SelectContent>
                      {HYPOTHESIS_STATUSES.map(s => (
                        <SelectItem key={s} value={s}>{s === "untested" ? "Ikke testet" : s === "testing" ? "Under testing" : s === "confirmed" ? "Bekreftet" : s === "disproven" ? "Motbevist" : "Uavklart"}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => setEditingEntry(null)} className="h-8 text-xs" data-testid="button-kb-edit-cancel">
                  {t("knowledgeBaseSection:avbryt")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => updateMutation.mutate({
                    id: editingEntry.id,
                    data: {
                      title: editingEntry.title,
                      content: editingEntry.content,
                      category: editingEntry.category,
                      confidence: editingEntry.confidence,
                      hypothesisStatus: editingEntry.hypothesisStatus,
                    },
                  })}
                  disabled={updateMutation.isPending}
                  className="h-8 text-xs bg-[#D4AF37] hover:bg-[#B8962E] text-white"
                  data-testid="button-kb-edit-save"
                >
                  <Save size={12} className="mr-1" />
                  {updateMutation.isPending ? t("knowledgeBaseSection:lagrer") : t("knowledgeBaseSection:lagreEndringer")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-5">
              <div className="prose prose-sm max-w-none text-stone-700 whitespace-pre-wrap" data-testid="text-kb-detail-content">
                {selectedEntry.content}
              </div>
            </div>
          )}

          <div className="p-5 border-t border-stone-100 bg-stone-50/50">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
              <div>
                <span className="text-stone-400">Kilde</span>
                <p className="text-stone-700 font-medium mt-0.5">{selectedEntry.source}</p>
                {selectedEntry.sourceUrl && (
                  <a href={selectedEntry.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] hover:underline flex items-center gap-0.5 mt-0.5">
                    Kilde-lenke <ArrowUpRight size={10} />
                  </a>
                )}
              </div>
              <div>
                <span className="text-stone-400">Konfidens</span>
                <div className="flex items-center gap-2 mt-0.5">
                  <div className="flex-1 h-1.5 bg-stone-200 rounded-full overflow-hidden max-w-[80px]">
                    <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${selectedEntry.confidence * 100}%` }} />
                  </div>
                  <span className="text-stone-700 font-medium">{Math.round(selectedEntry.confidence * 100)}%</span>
                </div>
              </div>
              <div>
                <span className="text-stone-400">Opprettet</span>
                <p className="text-stone-700 font-medium mt-0.5">{new Date(selectedEntry.createdAt).toLocaleDateString("nb-NO")}</p>
              </div>
              <div>
                <span className="text-stone-400">Oppdatert</span>
                <p className="text-stone-700 font-medium mt-0.5">{new Date(selectedEntry.updatedAt).toLocaleDateString("nb-NO")}</p>
              </div>
            </div>
            {selectedEntry.tags.length > 0 && (
              <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                <Tag size={10} className="text-stone-400" />
                {selectedEntry.tags.map((tag, i) => (
                  <span key={i} className="text-[10px] bg-stone-200 text-stone-600 px-1.5 py-0.5 rounded">{tag}</span>
                ))}
              </div>
            )}
            {selectedEntry.validUntil && (
              <p className="text-[10px] text-stone-400 mt-2">
                Gyldig til: {new Date(selectedEntry.validUntil).toLocaleDateString("nb-NO")}
              </p>
            )}
          </div>

          <div className="p-5 border-t border-stone-100">
            <h4 className="text-xs font-semibold text-stone-700 mb-3 flex items-center gap-1">
              <MessageSquare size={12} />
              Diskusjon
            </h4>
            <div className="flex gap-2">
              <Input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Legg til en kommentar om denne innsikten..."
                className="flex-1 h-8 text-xs"
                data-testid="input-kb-comment"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && commentText.trim()) {
                    const updatedContent = selectedEntry.content + `\n\n---\n💬 Kommentar (${new Date().toLocaleDateString("nb-NO")}): ${commentText.trim()}`;
                    updateMutation.mutate({ id: selectedEntry.id, data: { content: updatedContent } });
                    setCommentText("");
                  }
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!commentText.trim() || updateMutation.isPending}
                onClick={() => {
                  const updatedContent = selectedEntry.content + `\n\n---\n💬 Kommentar (${new Date().toLocaleDateString("nb-NO")}): ${commentText.trim()}`;
                  updateMutation.mutate({ id: selectedEntry.id, data: { content: updatedContent } });
                  setCommentText("");
                }}
                className="h-8 px-2"
                data-testid="button-kb-comment-submit"
              >
                <Send size={12} />
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="kb-section">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("knowledgeBaseSection:soekIKunnskapsbasen")}
            className="pl-8 h-8 text-xs"
            data-testid="input-kb-search"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600">
              <X size={12} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-44 h-8 text-xs" data-testid="select-kb-category-filter">
              <Filter size={10} className="mr-1" />
              <SelectValue placeholder="Kategori" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alle kategorier</SelectItem>
              {KB_CATEGORIES.map(c => (
                <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger className="w-36 h-8 text-xs" data-testid="select-kb-source-filter">
              <SelectValue placeholder="Kilde" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alle kilder</SelectItem>
              {KB_SOURCES.map(s => (
                <SelectItem key={s} value={s}>{s === "internal_data" ? "Intern data" : s === "web_research" ? "Web-research" : s === "manual" ? "Manuell" : "AI-analyse"}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="flex items-center gap-1.5 text-xs text-stone-500 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-stone-300"
              data-testid="checkbox-kb-show-inactive"
            />
            Vis deaktiverte
          </label>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={() => setShowAddForm(!showAddForm)}
          className="h-8 text-xs bg-[#D4AF37] hover:bg-[#B8962E] text-white"
          data-testid="button-kb-add"
        >
          <Plus size={12} className="mr-1" />
          Legg til kunnskap
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handleExport("markdown")}
          className="h-8 text-xs"
          data-testid="button-kb-export-md"
        >
          <Download size={12} className="mr-1" />
          Eksporter MD
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handleExport("json")}
          className="h-8 text-xs"
          data-testid="button-kb-export-json"
        >
          <Download size={12} className="mr-1" />
          Eksporter JSON
        </Button>
        <span className="text-[10px] text-stone-400 ml-auto">
          {t("knowledgeBaseSection:oppforinger", { count: filteredEntries.length })}
        </span>
      </div>

      {showAddForm && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          className="bg-white border border-stone-200 p-4 space-y-3"
          data-testid="form-kb-add"
        >
          <h4 className="text-xs font-semibold text-stone-700">Legg til manuell kunnskap</h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kategori</label>
              <Select value={newEntry.category} onValueChange={(v) => setNewEntry({ ...newEntry, category: v })}>
                <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-new-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KB_CATEGORIES.map(c => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kilde</label>
              <Select value={newEntry.source} onValueChange={(v) => setNewEntry({ ...newEntry, source: v })}>
                <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-new-source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KB_SOURCES.map(s => (
                    <SelectItem key={s} value={s}>{s === "internal_data" ? "Intern data" : s === "web_research" ? "Web-research" : s === "manual" ? "Manuell" : "AI-analyse"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Tittel</label>
            <Input
              value={newEntry.title}
              onChange={(e) => setNewEntry({ ...newEntry, title: e.target.value })}
              placeholder="F.eks. 'Vi vet fra erfaring at...'"
              className="mt-1 h-8 text-xs"
              data-testid="input-kb-new-title"
            />
          </div>
          <div>
            <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Innhold</label>
            <Textarea
              value={newEntry.content}
              onChange={(e) => setNewEntry({ ...newEntry, content: e.target.value })}
              placeholder={t("knowledgeBaseSection:beskrivInnsiktenLaeringenEllerHypotesen")}
              rows={4}
              className="mt-1 text-xs"
              data-testid="input-kb-new-content"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Tags (kommaseparert)</label>
              <Input
                value={newEntry.tags}
                onChange={(e) => setNewEntry({ ...newEntry, tags: e.target.value })}
                placeholder="beta-karoten, konvertering"
                className="mt-1 h-8 text-xs"
                data-testid="input-kb-new-tags"
              />
            </div>
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Konfidens (0-1)</label>
              <Input
                type="number"
                min={0}
                max={1}
                step={0.1}
                value={newEntry.confidence}
                onChange={(e) => setNewEntry({ ...newEntry, confidence: parseFloat(e.target.value) || 0 })}
                className="mt-1 h-8 text-xs"
                data-testid="input-kb-new-confidence"
              />
            </div>
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Kilde-URL (valgfri)</label>
              <Input
                value={newEntry.sourceUrl}
                onChange={(e) => setNewEntry({ ...newEntry, sourceUrl: e.target.value })}
                placeholder="https://..."
                className="mt-1 h-8 text-xs"
                data-testid="input-kb-new-source-url"
              />
            </div>
          </div>
          {(newEntry.category === "hypothesis" || newEntry.category === "theory") && (
            <div>
              <label className="text-[10px] font-medium text-stone-500 uppercase tracking-wider">Hypotese-status</label>
              <Select value={newEntry.hypothesisStatus} onValueChange={(v) => setNewEntry({ ...newEntry, hypothesisStatus: v })}>
                <SelectTrigger className="mt-1 h-8 text-xs" data-testid="select-kb-new-hypothesis">
                  <SelectValue placeholder={t("knowledgeBaseSection:velgStatus")} />
                </SelectTrigger>
                <SelectContent>
                  {HYPOTHESIS_STATUSES.map(s => (
                    <SelectItem key={s} value={s}>{s === "untested" ? "Ikke testet" : s === "testing" ? "Under testing" : s === "confirmed" ? "Bekreftet" : s === "disproven" ? "Motbevist" : "Uavklart"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={() => setShowAddForm(false)} className="h-8 text-xs" data-testid="button-kb-add-cancel">
              {t("knowledgeBaseSection:avbryt")}
            </Button>
            <Button
              size="sm"
              onClick={handleCreate}
              disabled={!newEntry.title.trim() || !newEntry.content.trim() || createMutation.isPending}
              className="h-8 text-xs bg-[#D4AF37] hover:bg-[#B8962E] text-white"
              data-testid="button-kb-add-save"
            >
              {createMutation.isPending ? <Loader2 size={12} className="animate-spin mr-1" /> : <Save size={12} className="mr-1" />}
              {t("knowledgeBaseSection:lagre")}
            </Button>
          </div>
        </motion.div>
      )}

      {(isLoading || isSearchLoading) && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
        </div>
      )}

      {!isLoading && !isSearchLoading && filteredEntries.length === 0 && (
        <div className="text-center py-16" data-testid="empty-kb">
          <BookOpen size={24} className="text-stone-400 mx-auto mb-3" />
          <p className="text-sm text-stone-600 font-medium">
            {isSearching ? "Ingen resultater funnet" : "Kunnskapsbasen er tom"}
          </p>
          <p className="text-xs text-stone-500 mt-1">
            {isSearching ? t("knowledgeBaseSection:proevEtAnnetSoekeord") : "Legg til kunnskap manuelt eller la AI-strategen bygge den opp"}
          </p>
        </div>
      )}

      {!isLoading && !isSearchLoading && filteredEntries.length > 0 && (
        <div className="space-y-4" data-testid="kb-entries-list">
          {Object.entries(groupedEntries).map(([category, items]) => {
            const catMeta = getCategoryMeta(category);
            const CatIcon = catMeta.icon;
            return (
              <div key={category} data-testid={`kb-group-${category}`}>
                <div className="flex items-center gap-2 mb-2">
                  <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded border ${catMeta.color}`}>
                    <CatIcon size={10} />
                    {catMeta.label}
                  </span>
                  <span className="text-[10px] text-stone-400">{items.length}</span>
                </div>
                <div className="space-y-1">
                  {items.map((entry) => (
                    <div
                      key={entry.id}
                      onClick={() => setSelectedEntry(entry)}
                      className={`group flex items-start gap-3 p-3 border cursor-pointer transition-all hover:border-[#D4AF37]/40 hover:bg-stone-50/20 ${
                        entry.isActive ? "border-stone-200 bg-white" : "border-stone-150 bg-stone-50 opacity-60"
                      }`}
                      data-testid={`card-kb-entry-${entry.id}`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs font-semibold text-stone-800 truncate" data-testid={`text-kb-title-${entry.id}`}>
                            {entry.title}
                          </h4>
                          {entry.hypothesisStatus && hypothesisStatusBadge(entry.hypothesisStatus)}
                          {entry.supersededBy && (
                            <span className="text-[9px] text-stone-500 flex items-center gap-0.5">
                              <History size={8} />
                              Erstattet
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 mt-0.5 line-clamp-2">{entry.content}</p>
                        <div className="flex items-center gap-3 mt-1.5">
                          <span className="text-[10px] text-stone-400">{entry.source}</span>
                          <span className="text-[10px] text-stone-400">{new Date(entry.createdAt).toLocaleDateString("nb-NO")}</span>
                          {entry.tags.length > 0 && (
                            <div className="flex items-center gap-1">
                              {entry.tags.slice(0, 3).map((tag, i) => (
                                <span key={i} className="text-[9px] bg-stone-100 text-stone-500 px-1 py-0.5 rounded">{tag}</span>
                              ))}
                              {entry.tags.length > 3 && <span className="text-[9px] text-stone-400">+{entry.tags.length - 3}</span>}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1" title={`Konfidens: ${Math.round(entry.confidence * 100)}%`}>
                          <div className="w-8 h-1 bg-stone-200 rounded-full overflow-hidden">
                            <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${entry.confidence * 100}%` }} />
                          </div>
                          <span className="text-[9px] text-stone-400 tabular-nums">{Math.round(entry.confidence * 100)}%</span>
                        </div>
                        <ChevronRight size={12} className="text-stone-300 group-hover:text-[#D4AF37] transition-colors" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
