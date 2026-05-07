import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import {
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Calendar,
  X,
  AlertCircle,
  Eye,
} from "lucide-react";
import type { ContentPlanItem, BulkPlanSlot, Category } from "./ContentPlanTab-types";
import { intentLabels } from "./ContentPlanTab-types";

import { useTranslation } from "react-i18next";
interface BulkPlanModalProps {
  onClose: () => void;
}

export function BulkPlanModal({ onClose }: BulkPlanModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const today = new Date().toISOString().split("T")[0];
  const threeMonthsLater = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const [bulkStartDate, setBulkStartDate] = useState(today);
  const [bulkEndDate, setBulkEndDate] = useState(threeMonthsLater);
  const [bulkPreviewSlots, setBulkPreviewSlots] = useState<BulkPlanSlot[] | null>(null);
  const [bulkPreviewLoading, setBulkPreviewLoading] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkExpandedSlot, setBulkExpandedSlot] = useState<string | null>(null);

  const handleBulkPreview = async () => {
    if (!bulkStartDate || !bulkEndDate) return;
    setBulkPreviewLoading(true);
    setBulkPreviewSlots(null);
    try {
      const res = await fetch("/api/admin/content-plans/bulk-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ startDate: bulkStartDate, endDate: bulkEndDate, preview: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ukjent feil");
      setBulkPreviewSlots(data.slots || []);
    } catch (err: any) {
      toast({ title: t("contentPlanTabDialogs:feilVedForhaandsvisning"), description: err.message, variant: "destructive" });
    } finally {
      setBulkPreviewLoading(false);
    }
  };

  const handleBulkSave = async () => {
    if (!bulkPreviewSlots?.length) return;
    setBulkSaving(true);
    try {
      const res = await fetch("/api/admin/content-plans/bulk-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ startDate: bulkStartDate, endDate: bulkEndDate, preview: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ukjent feil");
      queryClient.invalidateQueries({ queryKey: ["admin-content-plans"] });
      onClose();
      toast({ title: "Kalender fylt", description: `${data.totalSlots} artikkelslots er planlagt og klar for godkjenning.` });
    } catch (err: any) {
      toast({ title: "Feil ved lagring", description: err.message, variant: "destructive" });
    } finally {
      setBulkSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center overflow-y-auto py-8" data-testid="modal-bulk-plan">
      <div className="bg-white w-full max-w-3xl mx-4">
        <div className="flex items-center justify-between p-5 border-b border-stone-200">
          <div>
            <h3 className="text-lg font-serif text-[#1C1C1C]">Fyll kalender med AI</h3>
            <p className="text-sm text-stone-500 mt-0.5">AI planlegger innhold, brief og interne lenker for hele perioden</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-600" data-testid="button-close-bulk-plan">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-stone-700 block mb-1.5">Startdato</label>
              <input
                type="date"
                value={bulkStartDate}
                onChange={(e) => { setBulkStartDate(e.target.value); setBulkPreviewSlots(null); }}
                className="w-full px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-bulk-start-date"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-stone-700 block mb-1.5">Sluttdato</label>
              <input
                type="date"
                value={bulkEndDate}
                onChange={(e) => { setBulkEndDate(e.target.value); setBulkPreviewSlots(null); }}
                className="w-full px-3 py-2 text-sm border border-stone-200 focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-bulk-end-date"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleBulkPreview}
              disabled={bulkPreviewLoading || !bulkStartDate || !bulkEndDate}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-stone-100 text-stone-700 hover:bg-stone-200 disabled:opacity-50 transition-colors"
              data-testid="button-bulk-preview"
            >
              {bulkPreviewLoading ? <RefreshCw size={14} className="animate-spin" /> : <Eye size={14} />}
              {bulkPreviewLoading ? "Genererer plan..." : t("contentPlanTabDialogs:forhaandsvisPlan")}
            </button>
            {bulkPreviewLoading && (
              <p className="text-xs text-stone-500 self-center">AI planlegger alle slots — dette tar 30–60 sekunder...</p>
            )}
          </div>

          {bulkPreviewSlots && bulkPreviewSlots.length > 0 && (
            <div data-testid="panel-bulk-preview-slots">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-semibold text-stone-800">
                  {bulkPreviewSlots.length} planlagte artikler
                </h4>
                <span className="text-xs text-stone-500">{bulkPreviewSlots.filter(s => s.similarityWarning).length} advarsel(er)</span>
              </div>
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {bulkPreviewSlots.map((slot, i) => (
                  <div
                    key={slot.date}
                    className={`border ${slot.similarityWarning ? "border-stone-200 bg-stone-50" : "border-stone-200 bg-stone-50"} p-3`}
                    data-testid={`slot-bulk-${i}`}
                  >
                    <button
                      className="w-full flex items-center justify-between text-left"
                      onClick={() => setBulkExpandedSlot(bulkExpandedSlot === slot.date ? null : slot.date)}
                      data-testid={`button-expand-slot-${i}`}
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <span className="text-xs font-mono text-stone-500 flex-shrink-0">{slot.date}</span>
                        <span className="text-sm font-medium text-stone-900 truncate">{slot.searchPhrase}</span>
                        {slot.searchIntent && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-stone-200 text-stone-600 flex-shrink-0">{intentLabels[slot.searchIntent] || slot.searchIntent}</span>
                        )}
                        {slot.similarityWarning && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-stone-200 text-stone-600 flex-shrink-0 flex items-center gap-1">
                            <AlertCircle size={10} />
                            Ligner eksisterende
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {slot.estimatedVolume && <span className="text-xs text-stone-500">{slot.estimatedVolume.toLocaleString("nb-NO")} {t("contentPlanTabDialogs:soekPerMaaned")}</span>}
                        {bulkExpandedSlot === slot.date ? <ChevronUp size={14} className="text-stone-400" /> : <ChevronDown size={14} className="text-stone-400" />}
                      </div>
                    </button>
                    {bulkExpandedSlot === slot.date && (
                      <div className="mt-3 space-y-2 pt-3 border-t border-stone-200">
                        {slot.contentBrief && (
                          <div>
                            <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Innholdsbrief</p>
                            <p className="text-xs text-stone-700">{slot.contentBrief}</p>
                          </div>
                        )}
                        {slot.llmFocus && (
                          <div>
                            <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">LLM-fokus</p>
                            <p className="text-xs text-stone-600 italic">{slot.llmFocus}</p>
                          </div>
                        )}
                        {slot.plannedInternalLinks && slot.plannedInternalLinks.length > 0 && (
                          <div>
                            <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wide mb-1">Planlagte interne lenker</p>
                            <ul className="space-y-0.5">
                              {slot.plannedInternalLinks.map((l, li) => (
                                <li key={li} className="text-xs text-stone-700 flex items-center gap-1">
                                  <span className="w-1 h-1 rounded-full bg-stone-500 flex-shrink-0" />
                                  {l.title} <span className="text-stone-400">({l.slug})</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {slot.similarityWarning && (
                          <div className="bg-stone-100 text-stone-700 text-xs p-2 flex items-start gap-1.5">
                            <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
                            <span>{slot.similarityWarning}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-2 p-5 border-t border-stone-100">
          {bulkPreviewSlots && bulkPreviewSlots.length > 0 ? (
            <>
              <button
                onClick={handleBulkSave}
                disabled={bulkSaving}
                className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-white hover:bg-[#C4A030] transition-colors disabled:opacity-60"
                data-testid="button-bulk-save"
              >
                {bulkSaving ? <RefreshCw size={14} className="animate-spin" /> : <Calendar size={14} />}
                {bulkSaving ? "Lagrer plan..." : t("contentPlanTabDialogs:lagreBulkpreviewslotslengArtikkelslots", { bulkPreviewSlotsleng: bulkPreviewSlots.length })}
              </button>
              <button
                onClick={() => setBulkPreviewSlots(null)}
                disabled={bulkSaving}
                className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
                data-testid="button-bulk-repreview"
              >
                Endre periode
              </button>
            </>
          ) : (
            <button
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-medium text-stone-600 border border-stone-300 hover:bg-stone-50 transition-colors"
              data-testid="button-bulk-cancel"
            >
              {t("contentPlanTabDialogs:avbryt")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface EditItemDialogProps {
  item: ContentPlanItem;
  categories: Category[];
  onClose: () => void;
  onSave: (id: string, data: Partial<ContentPlanItem>) => void;
  isSaving: boolean;
}

export function EditItemDialog({ item, categories, onClose, onSave, isSaving }: EditItemDialogProps) {
  const [editForm, setEditForm] = useState({
    searchPhrase: item.searchPhrase,
    publishDate: item.publishDate?.split("T")[0] || "",
    categoryId: item.categoryId || "",
    notes: item.notes || "",
  });

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" data-testid="dialog-edit-item">
      <div className="bg-white border border-stone-200 w-full max-w-md p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-serif text-[#1C1C1C]">{t("contentPlanTabDialogs:redigerElement")}</h3>
          <button
            onClick={onClose}
            className="text-stone-500 hover:text-stone-600"
            data-testid="button-close-edit-dialog"
          >
            <X size={20} />
          </button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-sm font-medium text-stone-700 block mb-1">{t("contentPlanTabDialogs:soekeord")}</label>
            <input
              type="text"
              value={editForm.searchPhrase}
              onChange={(e) => setEditForm({ ...editForm, searchPhrase: e.target.value })}
              className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
              data-testid="input-edit-search-phrase"
            />
          </div>
          <div>
            <label className="text-sm font-medium text-stone-700 block mb-1">Publiseringsdato</label>
            <input
              type="date"
              value={editForm.publishDate}
              onChange={(e) => setEditForm({ ...editForm, publishDate: e.target.value })}
              className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
              data-testid="input-edit-publish-date"
            />
          </div>
          <div>
            <label className="text-sm font-medium text-stone-700 block mb-1">Kategori</label>
            <select
              value={editForm.categoryId}
              onChange={(e) => setEditForm({ ...editForm, categoryId: e.target.value })}
              className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
              data-testid="select-edit-category"
            >
              <option value="">Ingen kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-sm font-medium text-stone-700 block mb-1">Notater</label>
            <textarea
              value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
              rows={3}
              className="w-full border border-stone-200 rounded-none px-3 py-2 text-sm"
              data-testid="textarea-edit-notes"
            />
          </div>
        </div>
        <div className="flex gap-2 mt-6">
          <button
            onClick={() =>
              onSave(item.id, {
                searchPhrase: editForm.searchPhrase,
                publishDate: editForm.publishDate,
                categoryId: editForm.categoryId || null,
                notes: editForm.notes || null,
              })
            }
            disabled={isSaving}
            className="bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#c4a030] rounded-none px-4 py-2 text-sm font-medium flex items-center gap-2"
            data-testid="button-save-edit-item"
          >
            {isSaving && <RefreshCw size={14} className="animate-spin" />}
            {t("contentPlanTabDialogs:lagre")}
          </button>
          <button
            onClick={onClose}
            className="bg-stone-100 text-stone-700 hover:bg-stone-200 rounded-none px-4 py-2 text-sm font-medium"
            data-testid="button-cancel-edit-item"
          >
            {t("contentPlanTabDialogs:avbryt")}
          </button>
        </div>
      </div>
    </div>
  );
}
