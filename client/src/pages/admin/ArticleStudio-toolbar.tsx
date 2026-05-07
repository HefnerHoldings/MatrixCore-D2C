import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft, Save, Eye, Send,
  RefreshCw, Undo, Redo, Trash2, Calendar,
  PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen,
  Maximize, Minimize, Keyboard,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface StudioToolbarProps {
  onClose: () => void;
  status: string;
  setStatus: (s: string) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  historyIndex: number;
  contentHistoryLength: number;
  hasUnsavedChanges: boolean;
  lastSaved: Date | null;
  isSaving: boolean;
  showLeftPanel: boolean;
  setShowLeftPanel: (v: boolean) => void;
  showRightPanel: boolean;
  setShowRightPanel: (v: boolean) => void;
  articleId?: string;
  slug: string;
  toast: (opts: { title: string; description: string; variant?: "default" | "destructive" | null }) => void;
  handleSave: (newStatus?: string) => void;
  setShowDeleteDialog: (v: boolean) => void;
  focusMode: boolean;
  setFocusMode: (v: boolean) => void;
  setShowScheduleDialog: (v: boolean) => void;
  setShowKeyboardHelp: (v: boolean) => void;
  wordCount: number;
}

export function StudioToolbar({
  onClose, status, setStatus, handleUndo, handleRedo,
  historyIndex, contentHistoryLength, hasUnsavedChanges, lastSaved, isSaving,
  showLeftPanel, setShowLeftPanel, showRightPanel, setShowRightPanel,
  articleId, slug, toast, handleSave, setShowDeleteDialog,
  focusMode, setFocusMode, setShowScheduleDialog, setShowKeyboardHelp,
  wordCount,
}: StudioToolbarProps) {
  const { t } = useTranslation();
  return (
    <>
      <AnimatePresence>
      {!focusMode && (
      <motion.div
        initial={{ height: 48, opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={{ duration: 0.2 }}
      >
      <div className="h-12 bg-[#1C1C1C] text-white flex items-center justify-between px-3 shrink-0">
        <div className="flex items-center gap-2">
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={onClose}
            className="text-white hover:bg-white/10 h-8 px-2"
            data-testid="button-back-to-articles"
          >
            <ArrowLeft size={16} className="mr-1" />
            <span className="text-sm">{t("articleStudio.toolbar.back", "Tilbake")}</span>
          </Button>
          
          <div className="w-px h-5 bg-white/20" />

          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-28 h-8 bg-white/10 border-white/20 text-white text-xs" data-testid="select-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="draft">{t("articleStudio.toolbar.status.draft", "Utkast")}</SelectItem>
              <SelectItem value="in_review">{t("articleStudio.toolbar.status.inReview", "Til godkjenning")}</SelectItem>
              <SelectItem value="scheduled">{t("articleStudio.toolbar.status.scheduled", "Planlagt")}</SelectItem>
              <SelectItem value="published">{t("articleStudio.toolbar.status.published", "Publisert")}</SelectItem>
              <SelectItem value="archived">{t("articleStudio.toolbar.status.archived", "Arkivert")}</SelectItem>
            </SelectContent>
          </Select>

          <div className="flex items-center gap-0.5 ml-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              className="text-white hover:bg-white/10 h-8 w-8 p-0"
              data-testid="button-undo"
              title={t("articleStudio.toolbar.undo", "Angre")}
            >
              <Undo size={14} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRedo}
              disabled={historyIndex >= contentHistoryLength - 1}
              className="text-white hover:bg-white/10 h-8 w-8 p-0"
              data-testid="button-redo"
              title={t("articleStudio.toolbar.redo", t("articleStudioToolbar:gjoerOm"))}
            >
              <Redo size={14} />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-stone-500">
          {hasUnsavedChanges && <span className="text-stone-400 text-xs">{t("articleStudio.toolbar.unsaved", "Ulagret")}</span>}
          {lastSaved && (
            <span className="text-xs">{t("articleStudio.toolbar.savedAt", "Lagret {{time}}", { time: lastSaved.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }) })}</span>
          )}
          {isSaving && (
            <span className="flex items-center gap-1 text-xs">
              <RefreshCw size={12} className="animate-spin" />
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowLeftPanel(!showLeftPanel)}
            className="text-white hover:bg-white/10 h-8 w-8 p-0"
            title={showLeftPanel ? t("articleStudio.toolbar.hideBlocks", "Skjul blokker") : t("articleStudio.toolbar.showBlocks", "Vis blokker")}
          >
            {showLeftPanel ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowRightPanel(!showRightPanel)}
            className="text-white hover:bg-white/10 h-8 w-8 p-0"
            title={showRightPanel ? t("articleStudio.toolbar.hidePanel", "Skjul panel") : t("articleStudio.toolbar.showPanel", "Vis panel")}
          >
            {showRightPanel ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </Button>

          <div className="w-px h-5 bg-white/20" />

          {articleId && (
            <Button 
              variant="ghost" 
              size="sm"
              className="text-stone-400 hover:bg-stone-500/10 hover:text-stone-300 h-8 w-8 p-0"
              onClick={() => setShowDeleteDialog(true)}
              data-testid="button-delete-article"
            >
              <Trash2 size={14} />
            </Button>
          )}
          
          <Button 
            variant="ghost" 
            size="sm"
            className="text-white hover:bg-white/10 h-8 px-2 text-xs"
            onClick={() => {
              if (status === "published" || articleId) {
                window.open(`/${slug}`, "_blank");
              } else {
                toast({ title: t("articleStudio.toolbar.previewUnavailable", "Ikke tilgjengelig"), description: t("articleStudio.toolbar.previewSaveFirst", t("articleStudioToolbar:lagreArtikkelenFoerstForAa")) });
              }
            }}
            data-testid="button-preview"
          >
            <Eye size={14} className="mr-1" />
            {t("articleStudio.toolbar.preview", "Vis")}
          </Button>
          
          <Button 
            variant="outline" 
            size="sm"
            onClick={() => handleSave()}
            disabled={isSaving}
            className="border-white/20 text-white hover:bg-white/10 h-8 px-3 text-xs"
            data-testid="button-save-draft"
          >
            <Save size={14} className="mr-1" />
            {t("articleStudio.toolbar.save", "Lagre")}
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setShowScheduleDialog(true)}
            className="border-white/20 text-white hover:bg-white/10 h-8 w-8 p-0"
            data-testid="button-schedule"
            title={t("articleStudio.toolbar.schedule", "Planlegg")}
          >
            <Calendar size={14} />
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setFocusMode(!focusMode)}
            className={`border-white/20 text-white hover:bg-white/10 h-8 w-8 p-0 ${focusMode ? "bg-[#D4AF37]/20 border-[#D4AF37]" : ""}`}
            data-testid="button-focus-mode"
            title={t("articleStudio.toolbar.focusMode", "Fokus-modus (Ctrl+Shift+F)")}
          >
            {focusMode ? <Minimize size={14} /> : <Maximize size={14} />}
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setShowKeyboardHelp(true)}
            className="border-white/20 text-white hover:bg-white/10 h-8 w-8 p-0"
            data-testid="button-keyboard-help"
            title={t("articleStudio.toolbar.keyboardShortcuts", "Tastatursnarveier")}
          >
            <Keyboard size={14} />
          </Button>

          
          <Button 
            size="sm"
            onClick={() => handleSave("published")}
            disabled={isSaving}
            className="bg-[#D4AF37] hover:bg-[#C4A030] text-black h-8 px-3 text-xs font-medium"
            data-testid="button-publish"
          >
            <Send size={14} className="mr-1" />
            {t("articleStudio.toolbar.publish", "Publiser")}
          </Button>
        </div>
      </div>
      </motion.div>
      )}
      </AnimatePresence>

      {focusMode && (
        <div className="h-10 bg-white border-b border-stone-100 flex items-center justify-between px-4 shrink-0">
          <button onClick={() => setFocusMode(false)} className="text-xs text-stone-400 hover:text-stone-600 transition-colors flex items-center gap-1" data-testid="button-exit-focus">
            <Minimize size={12} />
            {t("articleStudio.toolbar.exitFocus", "Avslutt fokus (Esc)")}
          </button>
          <div className="flex items-center gap-3 text-xs text-stone-400">
            <span>{t("articleStudio.toolbar.wordCount", "{{count}} ord", { count: wordCount })}</span>
            <span>{t("articleStudio.toolbar.readingTime", "{{count}} min lesing", { count: Math.max(1, Math.ceil(wordCount / 200)) })}</span>
            {hasUnsavedChanges && <span className="text-stone-400">{t("articleStudio.toolbar.unsaved", "Ulagret")}</span>}
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => handleSave()} disabled={isSaving} className="h-7 px-2 text-xs text-stone-500">
              <Save size={12} className="mr-1" />{t("articleStudio.toolbar.save", "Lagre")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
