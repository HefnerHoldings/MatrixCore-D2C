import { useState, useCallback, useRef, useEffect } from "react";
import FilerobotImageEditor, { TABS, TOOLS } from "react-filerobot-image-editor";
import {
  X, Loader2, Wand2, Eraser, Sparkles, Palette,
  Download, Save, Layers, ZoomIn
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface ImageEditorModalProps {
  imageUrl: string;
  imagePath?: string;
  onClose: () => void;
  onSave: (result: { imageUrl: string; imagePath: string }) => void;
}

const CROP_PRESETS = [
  {
    titleKey: "Annonseplattformer",
    groups: [
      {
        titleKey: "Sosiale medier",
        items: [
          {
            titleKey: "Meta Feed (1:1)",
            ratio: 1,
            icon: undefined as undefined,
          },
          {
            titleKey: "Stories / TikTok (9:16)",
            ratio: 9 / 16,
            icon: undefined as undefined,
          },
          {
            titleKey: "Horisontal (16:9)",
            ratio: 16 / 9,
            icon: undefined as undefined,
          },
        ],
      },
      {
        titleKey: "Native / Display",
        items: [
          {
            titleKey: "VG Native (1200×627)",
            width: 1200,
            height: 627,
            ratio: 1200 / 627,
            icon: undefined as undefined,
          },
          {
            titleKey: "Google Display (1200×628)",
            width: 1200,
            height: 628,
            ratio: 1200 / 628,
            icon: undefined as undefined,
          },
        ],
      },
    ],
  },
];

const ROYAL_TAN_THEME = {
  palette: {
    "bg-primary-active": "#D4AF37",
    "bg-primary": "#1C1C1C",
    "bg-secondary": "#2A2A2A",
    "bg-primary-hover": "#333333",
    "txt-primary": "#F5F5F4",
    "txt-secondary": "#A8A29E",
    "txt-primary-invert": "#1C1C1C",
    "accent-primary": "#D4AF37",
    "accent-primary-hover": "#C4A030",
    "accent-primary-active": "#B8962E",
    "icons-primary": "#D6D3D1",
    "icons-secondary": "#A8A29E",
    "btn-primary-text": "#1C1C1C",
    "border-active-bottom": "#D4AF37",
    "borders-secondary": "#44403C",
    "borders-primary": "#57534E",
    "borders-strong": "#78716C",
    "link-primary": "#D4AF37",
    "warning": "#F59E0B",
    "error": "#EF4444",
    "success": "#22C55E",
  },
  typography: {
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
  },
};

type AiAction = "remove-bg" | "upscale" | "harmonize" | null;

export default function ImageEditorModal({
  imageUrl,
  imagePath,
  onClose,
  onSave,
}: ImageEditorModalProps) {
  const [aiLoading, setAiLoading] = useState<AiAction>(null);
  const [aiError, setAiError] = useState("");
  const [currentImageUrl, setCurrentImageUrl] = useState(imageUrl);
  const [currentImagePath, setCurrentImagePath] = useState(imagePath || "");
  const [saving, setSaving] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const { toast } = useToast();

  const handleAiAction = useCallback(async (action: AiAction) => {
    if (!action || aiLoading) return;
    setAiLoading(action);
    setAiError("");

    try {
      const endpoints: Record<string, string> = {
        "remove-bg": "/api/admin/studio/remove-background",
        "upscale": "/api/admin/studio/upscale",
        "harmonize": "/api/admin/studio/harmonize",
      };

      const res = await apiRequest<{ imageUrl: string; imagePath: string }>(
        endpoints[action],
        {
          method: "POST",
          body: JSON.stringify({ imageUrl: currentImageUrl, imagePath: currentImagePath }),
          headers: { "Content-Type": "application/json" },
        }
      );

      if (res.imageUrl) {
        setCurrentImageUrl(res.imageUrl);
        setCurrentImagePath(res.imagePath || "");
        setEditorKey((k) => k + 1);
      }
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "AI-behandling feilet");
      setTimeout(() => setAiError(""), 5000);
    } finally {
      setAiLoading(null);
    }
  }, [aiLoading, currentImageUrl, currentImagePath]);

  const handleSaveFromEditor = useCallback(
    async (savedImageData: any) => {
      setSaving(true);
      setAiError("");
      try {
        const base64 = savedImageData.imageBase64;
        if (!base64) {
          setAiError("Kunne ikke hente bildedata fra editoren");
          setSaving(false);
          return;
        }

        const res = await apiRequest<{ imageUrl: string; imagePath: string }>(
          "/api/admin/studio/save-edited-image",
          {
            method: "POST",
            body: JSON.stringify({
              imageBase64: base64,
              filename: savedImageData.fullName || savedImageData.name || "edited-image",
              mimeType: savedImageData.mimeType || "image/png",
              originalPath: currentImagePath,
            }),
            headers: { "Content-Type": "application/json" },
          }
        );

        if (res.imageUrl) {
          onSave({ imageUrl: res.imageUrl, imagePath: res.imagePath });
        }
      } catch (e) {
        setAiError(e instanceof Error ? e.message : "Lagring feilet");
      } finally {
        setSaving(false);
      }
    },
    [currentImagePath, onSave]
  );

  const handleExportAllFormats = useCallback(async () => {
    setExportingAll(true);
    setAiError("");
    try {
      const res = await apiRequest<{ formats: Array<{ format: string; imageUrl: string }> }>(
        "/api/admin/studio/export-all-formats",
        {
          method: "POST",
          body: JSON.stringify({ imageUrl: currentImageUrl, imagePath: currentImagePath }),
          headers: { "Content-Type": "application/json" },
        }
      );
      if (res.formats && res.formats.length > 0) {
        setAiError("");
        toast({
          title: t("imageEditorModal:eksportFullfoert"),
          description: `${res.formats.length} formater er eksportert til Object Storage.`,
        });
      }
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "Eksport feilet");
    } finally {
      setExportingAll(false);
    }
  }, [currentImageUrl, currentImagePath, toast]);

  return (
    <div
      className="fixed inset-0 z-[100] flex"
      data-testid="modal-image-editor"
    >
      <div className="absolute inset-0 bg-black/80" onClick={onClose} />

      <div className="relative z-10 flex w-full h-full">
        <div className="w-56 bg-[#1C1C1C] border-r border-stone-800 flex flex-col p-3 shrink-0 overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">
              {t("imageEditorModal:aIVerktoey")}
            </h3>
            <button
              onClick={onClose}
              className="p-1 text-stone-400 hover:text-white transition-colors"
              data-testid="button-close-editor"
            >
              <X size={16} />
            </button>
          </div>

          <div className="space-y-2 mb-6">
            <button
              onClick={() => handleAiAction("remove-bg")}
              disabled={!!aiLoading}
              className="w-full flex items-center gap-2 px-3 py-2.5 bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-200 text-xs font-medium transition-colors disabled:opacity-50"
              data-testid="button-ai-remove-bg"
            >
              {aiLoading === "remove-bg" ? (
                <Loader2 size={14} className="animate-spin text-[#D4AF37]" />
              ) : (
                <Eraser size={14} className="text-[#D4AF37]" />
              )}
              Fjern bakgrunn
            </button>

            <button
              onClick={() => handleAiAction("upscale")}
              disabled={!!aiLoading}
              className="w-full flex items-center gap-2 px-3 py-2.5 bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-200 text-xs font-medium transition-colors disabled:opacity-50"
              data-testid="button-ai-upscale"
            >
              {aiLoading === "upscale" ? (
                <Loader2 size={14} className="animate-spin text-[#D4AF37]" />
              ) : (
                <ZoomIn size={14} className="text-[#D4AF37]" />
              )}
              {t("imageEditorModal:oekKvalitet")}
            </button>

            <button
              onClick={() => handleAiAction("harmonize")}
              disabled={!!aiLoading}
              className="w-full flex items-center gap-2 px-3 py-2.5 bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-200 text-xs font-medium transition-colors disabled:opacity-50"
              data-testid="button-ai-harmonize"
            >
              {aiLoading === "harmonize" ? (
                <Loader2 size={14} className="animate-spin text-[#D4AF37]" />
              ) : (
                <Palette size={14} className="text-[#D4AF37]" />
              )}
              AI Harmoniser
            </button>
          </div>

          {aiLoading && (
            <div className="flex items-center gap-2 p-2 bg-stone-800/30 border border-stone-500/50 mb-4">
              <Loader2 size={12} className="animate-spin text-[#D4AF37]" />
              <span className="text-[10px] text-stone-300">
                {aiLoading === "remove-bg" && "Fjerner bakgrunn…"}
                {aiLoading === "upscale" && t("imageEditorModal:oekerKvalitet")}
                {aiLoading === "harmonize" && "Harmoniserer bilde…"}
              </span>
            </div>
          )}

          {aiError && (
            <div className="p-2 bg-stone-800/30 border border-stone-500/50 mb-4">
              <p className="text-[10px] text-stone-400">{aiError}</p>
            </div>
          )}

          <div className="border-t border-stone-700 pt-4 mt-auto">
            <h4 className="text-[10px] font-medium text-stone-500 uppercase tracking-wide mb-3">
              Eksport
            </h4>
            <button
              onClick={handleExportAllFormats}
              disabled={exportingAll || !!aiLoading}
              className="w-full flex items-center gap-2 px-3 py-2.5 bg-[#D4AF37] hover:bg-[#C4A030] text-[#1C1C1C] text-xs font-semibold transition-colors disabled:opacity-50"
              data-testid="button-export-all-formats"
            >
              {exportingAll ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Layers size={14} />
              )}
              Eksportér alle formater
            </button>
            <p className="text-[9px] text-stone-500 mt-1.5 leading-relaxed">
              {t("imageEditorModal:beskjaererOgSkalererTilAlle")}
            </p>
          </div>
        </div>

        <div className="flex-1 bg-[#1C1C1C] relative" data-testid="editor-canvas-area">
          <FilerobotImageEditor
            key={editorKey}
            source={currentImageUrl}
            onSave={handleSaveFromEditor}
            onClose={onClose}
            theme={ROYAL_TAN_THEME as any}
            annotationsCommon={{
              fill: "#D4AF37",
              stroke: "#D4AF37",
              strokeWidth: 2,
            }}
            Text={{
              text: "Royal Tan",
              fontFamily: "Playfair Display",
              fontSize: 28,
              fill: "#D4AF37",
              fonts: [
                { label: "Playfair Display", value: "Playfair Display" },
                { label: "Inter", value: "Inter" },
                { label: "Arial", value: "Arial" },
                { label: "Georgia", value: "Georgia" },
                { label: "Helvetica", value: "Helvetica" },
              ] as any,
            }}
            Crop={{
              presetsItems: CROP_PRESETS as any,
              autoResize: true,
            }}
            tabsIds={[
              TABS.ADJUST,
              TABS.FINETUNE,
              TABS.FILTERS,
              TABS.ANNOTATE,
              TABS.RESIZE,
            ] as any}
            defaultTabId={TABS.ADJUST as any}
            defaultToolId={TOOLS.CROP as any}
            savingPixelRatio={4}
            previewPixelRatio={window.devicePixelRatio}
            showBackButton
            closeAfterSave
          />
        </div>
      </div>
    </div>
  );
}
