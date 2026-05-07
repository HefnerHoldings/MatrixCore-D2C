import { useState, useRef, useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Loader2,
  ClipboardPaste,
  Camera,
  Edit3,
  CheckCircle,
  AlertCircle,
  Trash2,
  Upload,
  X,
  Sparkles,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { platformLabel } from "./MarketingTab-types";

import { useTranslation } from "react-i18next";
type InputMode = "manual" | "paste" | "screenshot";

interface ParsedRow {
  campaign: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  date?: string;
  platform?: string;
  isEstimated?: boolean;
}

interface PlatformFreshness {
  platform: string;
  lastDataDate: string | null;
  daysSinceUpdate: number | null;
  status: "fresh" | "stale" | "critical" | "no_data";
}

function freshnessColor(status: string) {
  switch (status) {
    case "fresh": return "bg-emerald-500";
    case "stale": return "bg-amber-500";
    case "critical": return "bg-red-500";
    default: return "bg-stone-300";
  }
}

function freshnessLabel(status: string) {
  switch (status) {
    case "fresh": return "Oppdatert";
    case "stale": return "3+ dager";
    case "critical": return "7+ dager";
    default: return "Ingen data";
  }
}

export function PlatformFreshnessBar() {
  const { data: freshness } = useQuery<PlatformFreshness[]>({
    queryKey: ["platform-freshness"],
    queryFn: () => apiRequest<PlatformFreshness[]>("/api/marketing/platform-freshness"),
    refetchInterval: 60000,
  });

  if (!freshness || freshness.length === 0) return null;

  const hasData = freshness.some(f => f.status !== "no_data");
  if (!hasData) return null;

  return (
    <div className="flex items-center gap-3 flex-wrap" data-testid="panel-platform-freshness">
      <span className="text-[11px] text-stone-500 font-medium">Sist oppdatert:</span>
      {freshness.filter(f => f.status !== "no_data").map(f => (
        <div key={f.platform} className="flex items-center gap-1.5" data-testid={`freshness-${f.platform}`}>
          <span className={`w-2 h-2 rounded-full ${freshnessColor(f.status)}`} />
          <span className="text-[11px] text-stone-600">
            {platformLabel(f.platform)}
          </span>
          <span className="text-[10px] text-stone-400">
            {f.lastDataDate
              ? format(new Date(f.lastDataDate), "d. MMM", { locale: nb })
              : "—"}
          </span>
          <span className={`text-[10px] ${f.status === "critical" ? "text-red-500" : f.status === "stale" ? "text-amber-600" : "text-emerald-600"}`}>
            ({freshnessLabel(f.status)})
          </span>
        </div>
      ))}
    </div>
  );
}

export function SmartReportingPanel({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<InputMode>("manual");
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [platform, setPlatform] = useState("meta");
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [interpolate, setInterpolate] = useState(false);
  const [manualRows, setManualRows] = useState<ParsedRow[]>([
    { campaign: "", impressions: 0, clicks: 0, spend: 0, conversions: 0 },
  ]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const parsePasteMutation = useMutation({
    mutationFn: (text: string) =>
      apiRequest<{ success: boolean; rows: ParsedRow[]; errors: string[]; detectedFormat: string }>("/api/marketing/parse-paste", {
        method: "POST",
        body: JSON.stringify({ text }),
      }),
    onSuccess: (data) => {
      if (data.success && data.rows.length > 0) {
        setParsedRows(data.rows);
        setShowPreview(true);
      }
    },
  });

  const parseScreenshotMutation = useMutation({
    mutationFn: (file: File) => {
      const formData = new FormData();
      formData.append("screenshot", file);
      return fetch("/api/marketing/parse-screenshot", {
        method: "POST",
        body: formData,
        credentials: "include",
      }).then(r => r.json());
    },
    onSuccess: (data: { success: boolean; rows: ParsedRow[]; errors: string[] }) => {
      if (data.success && data.rows.length > 0) {
        setParsedRows(data.rows);
        setShowPreview(true);
      }
    },
  });

  const saveBulkMutation = useMutation({
    mutationFn: (entries: Array<{ platform: string; campaignName: string; date: string; spend: number; impressions: number; clicks: number; conversions: number; isEstimated?: boolean }>) =>
      apiRequest<{ success: boolean; imported: number; updated: number; errored: number }>("/api/marketing/ad-spend/bulk", {
        method: "POST",
        body: JSON.stringify({ entries, interpolate }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marketing-ad-spend"] });
      queryClient.invalidateQueries({ queryKey: ["platform-freshness"] });
      setParsedRows([]);
      setShowPreview(false);
      onClose();
    },
  });

  const handlePaste = () => {
    if (pasteText.trim().length < 5) return;
    parsePasteMutation.mutate(pasteText);
  };

  const handleScreenshotUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    parseScreenshotMutation.mutate(file);
  }, []);

  const handleSave = () => {
    const entries = (showPreview ? parsedRows : manualRows.filter(r => r.campaign.trim()))
      .map(row => ({
        platform: (row.platform || platform) as any,
        campaignName: row.campaign,
        date: row.date || date,
        spend: row.spend,
        impressions: row.impressions,
        clicks: row.clicks,
        conversions: row.conversions,
        isEstimated: row.isEstimated || false,
      }));
    if (entries.length === 0) return;
    saveBulkMutation.mutate(entries);
  };

  const updateParsedRow = (index: number, field: keyof ParsedRow, value: string | number) => {
    setParsedRows(prev => prev.map((r, i) => i === index ? { ...r, [field]: value } : r));
  };

  const removeRow = (index: number) => {
    setParsedRows(prev => prev.filter((_, i) => i !== index));
  };

  const addManualRow = () => {
    setManualRows(prev => [...prev, { campaign: "", impressions: 0, clicks: 0, spend: 0, conversions: 0 }]);
  };

  const updateManualRow = (index: number, field: keyof ParsedRow, value: string | number) => {
    setManualRows(prev => prev.map((r, i) => i === index ? { ...r, [field]: value } : r));
  };

  const removeManualRow = (index: number) => {
    setManualRows(prev => prev.filter((_, i) => i !== index));
  };

  const modes: { id: InputMode; label: string; icon: React.ReactNode; desc: string }[] = [
    { id: "manual", label: "Manuell", icon: <Edit3 className="w-4 h-4" />, desc: "Skriv inn tall direkte" },
    { id: "paste", label: "Lim inn", icon: <ClipboardPaste className="w-4 h-4" />, desc: "Kopier fra annonseplattform" },
    { id: "screenshot", label: "Skjermbilde", icon: <Camera className="w-4 h-4" />, desc: "AI leser tallene" },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      className="border border-stone-200 bg-white mb-6 overflow-hidden"
      data-testid="panel-smart-reporting"
    >
      <div className="border-b border-stone-200 px-5 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-[#D4AF37]" />
          <h3 className="text-sm font-semibold text-stone-900">Smart rapportering</h3>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} className="h-7 w-7 p-0" data-testid="button-close-reporting">
          <X className="w-4 h-4" />
        </Button>
      </div>

      {!showPreview && (
        <>
          <div className="flex border-b border-stone-200">
            {modes.map(m => (
              <button
                key={m.id}
                onClick={() => setMode(m.id)}
                className={`flex-1 px-4 py-3 text-xs font-medium border-b-2 transition-colors flex items-center justify-center gap-2 ${
                  mode === m.id ? "border-[#D4AF37] text-stone-900 bg-stone-50" : "border-transparent text-stone-500 hover:text-stone-700"
                }`}
                data-testid={`tab-mode-${m.id}`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </div>

          <div className="p-5">
            <div className="flex gap-3 mb-4">
              <div className="flex-1">
                <label className="text-[11px] text-stone-500 block mb-1">Plattform</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                  data-testid="select-report-platform"
                >
                  <option value="meta">Meta Ads</option>
                  <option value="google">Google Ads</option>
                  <option value="tiktok">TikTok Ads</option>
                  <option value="snapchat">Snapchat Ads</option>
                </select>
              </div>
              <div className="flex-1">
                <label className="text-[11px] text-stone-500 block mb-1">Dato (standard)</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                  data-testid="input-report-date"
                />
              </div>
            </div>

            <AnimatePresence mode="wait">
              {mode === "manual" && (
                <motion.div key="manual" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <div className="space-y-2">
                    {manualRows.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-6 gap-2 items-end" data-testid={`row-manual-${idx}`}>
                        <div>
                          <label className="text-[10px] text-stone-400 block mb-0.5">{idx === 0 ? "Kampanje" : ""}</label>
                          <input
                            type="text"
                            value={row.campaign}
                            onChange={(e) => updateManualRow(idx, "campaign", e.target.value)}
                            placeholder="Kampanjenavn"
                            className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                            data-testid={`input-manual-campaign-${idx}`}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-stone-400 block mb-0.5">{idx === 0 ? "Kostnad (kr)" : ""}</label>
                          <input
                            type="number"
                            step="0.01"
                            value={row.spend === 0 ? "" : row.spend / 100}
                            onChange={(e) => updateManualRow(idx, "spend", Math.round(parseFloat(e.target.value || "0") * 100))}
                            placeholder="0.00"
                            className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                            data-testid={`input-manual-spend-${idx}`}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-stone-400 block mb-0.5">{idx === 0 ? "Visninger" : ""}</label>
                          <input
                            type="number"
                            value={row.impressions || ""}
                            onChange={(e) => updateManualRow(idx, "impressions", parseInt(e.target.value || "0"))}
                            placeholder="0"
                            className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                            data-testid={`input-manual-impressions-${idx}`}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-stone-400 block mb-0.5">{idx === 0 ? "Klikk" : ""}</label>
                          <input
                            type="number"
                            value={row.clicks || ""}
                            onChange={(e) => updateManualRow(idx, "clicks", parseInt(e.target.value || "0"))}
                            placeholder="0"
                            className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                            data-testid={`input-manual-clicks-${idx}`}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-stone-400 block mb-0.5">{idx === 0 ? "Konv." : ""}</label>
                          <input
                            type="number"
                            value={row.conversions || ""}
                            onChange={(e) => updateManualRow(idx, "conversions", parseInt(e.target.value || "0"))}
                            placeholder="0"
                            className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                            data-testid={`input-manual-conversions-${idx}`}
                          />
                        </div>
                        <div className="flex items-end gap-1">
                          {manualRows.length > 1 && (
                            <Button variant="ghost" size="sm" onClick={() => removeManualRow(idx)} className="h-7 w-7 p-0 text-stone-400">
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 mt-3">
                    <Button variant="outline" size="sm" onClick={addManualRow} className="text-xs h-7" data-testid="button-add-manual-row">
                      + Legg til rad
                    </Button>
                    <label className="flex items-center gap-1.5 text-[11px] text-stone-500 cursor-pointer ml-auto">
                      <input
                        type="checkbox"
                        checked={interpolate}
                        onChange={(e) => setInterpolate(e.target.checked)}
                        className="rounded border-stone-300"
                        data-testid="checkbox-interpolate"
                      />
                      Estimer mellomliggende dager
                    </label>
                  </div>
                  <div className="flex justify-end mt-4 gap-2">
                    <Button variant="ghost" size="sm" onClick={onClose} className="text-xs" data-testid="button-cancel-manual">{t("smartReportingPanel:avbryt")}<//Button>
                    <Button
                      size="sm"
                      onClick={handleSave}
                      disabled={saveBulkMutation.isPending || !manualRows.some(r => r.campaign.trim())}
                      className="text-xs bg-stone-900 text-white hover:bg-stone-800"
                      data-testid="button-save-manual"
                    >
                      {saveBulkMutation.isPending && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
                      {t("smartReportingPanel:lagre")}
                    </Button>
                  </div>
                </motion.div>
              )}

              {mode === "paste" && (
                <motion.div key="paste" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <div className="mb-3">
                    <div className="flex items-start gap-2 p-2 bg-stone-50 border border-stone-200 mb-3">
                      <Info className="w-4 h-4 text-stone-400 flex-shrink-0 mt-0.5" />
                      <p className="text-[11px] text-stone-500">
                        Kopier en tabell fra Facebook Ads Manager, Google Ads, eller lignende. 
                        {t("smartReportingPanel:systemetGjenkjennerKolonnerAutomatiskKam")}
                        {t("smartReportingPanel:stoetterTabSeparertKommaSeparert")}
                      </p>
                    </div>
                    <textarea
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={"Kampanje\tVisninger\tKlikk\tKostnad\tKonv.\nSommerkampanje\t12 500\t430\t2 150,50\t12\nVinterkampanje\t8 300\t210\t1 400,00\t7"}
                      className="w-full h-36 text-xs font-mono border border-stone-200 bg-white px-3 py-2 resize-none"
                      data-testid="textarea-paste"
                    />
                  </div>
                  {parsePasteMutation.isError && (
                    <div className="flex items-center gap-2 p-2 bg-red-50 border border-red-200 mb-3">
                      <AlertCircle className="w-4 h-4 text-red-500" />
                      <p className="text-xs text-red-600">{t("smartReportingPanel:kunneIkkeParseDataSjekk")}</p>
                    </div>
                  )}
                  {parsePasteMutation.data && !parsePasteMutation.data.success && (
                    <div className="flex items-center gap-2 p-2 bg-amber-50 border border-amber-200 mb-3">
                      <AlertCircle className="w-4 h-4 text-amber-500" />
                      <p className="text-xs text-amber-700">{parsePasteMutation.data.errors.join(". ")}</p>
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={onClose} className="text-xs">{t("smartReportingPanel:avbryt")}<//Button>
                    <Button
                      size="sm"
                      onClick={handlePaste}
                      disabled={parsePasteMutation.isPending || pasteText.trim().length < 5}
                      className="text-xs bg-stone-900 text-white hover:bg-stone-800"
                      data-testid="button-parse-paste"
                    >
                      {parsePasteMutation.isPending && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
                      Analyser data
                    </Button>
                  </div>
                </motion.div>
              )}

              {mode === "screenshot" && (
                <motion.div key="screenshot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <div className="flex items-start gap-2 p-2 bg-stone-50 border border-stone-200 mb-3">
                    <Info className="w-4 h-4 text-stone-400 flex-shrink-0 mt-0.5" />
                    <p className="text-[11px] text-stone-500">
                      Last opp et skjermbilde fra Facebook Ads Manager, Google Ads, eller lignende. 
                      {t("smartReportingPanel:aILeserTalleneAutomatiskOg")}
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleScreenshotUpload}
                    className="hidden"
                    data-testid="input-screenshot-file"
                  />
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-stone-200 hover:border-stone-300 p-8 text-center cursor-pointer transition-colors"
                    data-testid="dropzone-screenshot"
                  >
                    {parseScreenshotMutation.isPending ? (
                      <div className="flex flex-col items-center gap-2">
                        <Loader2 className="w-8 h-8 animate-spin text-[#D4AF37]" />
                        <p className="text-xs text-stone-500">AI analyserer skjermbildet...</p>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2">
                        <Upload className="w-8 h-8 text-stone-300" />
                        <p className="text-xs text-stone-500">{t("smartReportingPanel:klikkForAaLasteOpp")}</p>
                        <p className="text-[10px] text-stone-400">PNG, JPEG, WebP eller GIF (maks 10 MB)</p>
                      </div>
                    )}
                  </div>
                  {parseScreenshotMutation.isError && (
                    <div className="flex items-center gap-2 p-2 bg-red-50 border border-red-200 mt-3">
                      <AlertCircle className="w-4 h-4 text-red-500" />
                      <p className="text-xs text-red-600">{t("smartReportingPanel:kunneIkkeAnalysereSkjermbildetProev")}</p>
                    </div>
                  )}
                  {parseScreenshotMutation.data && !parseScreenshotMutation.data.success && (
                    <div className="flex items-center gap-2 p-2 bg-amber-50 border border-amber-200 mt-3">
                      <AlertCircle className="w-4 h-4 text-amber-500" />
                      <p className="text-xs text-amber-700">{parseScreenshotMutation.data.errors?.join(". ")}</p>
                    </div>
                  )}
                  <div className="flex justify-end mt-4">
                    <Button variant="ghost" size="sm" onClick={onClose} className="text-xs">{t("smartReportingPanel:avbryt")}<//Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </>
      )}

      {showPreview && parsedRows.length > 0 && (
        <div className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-500" />
              <h4 className="text-sm font-semibold text-stone-900">
                {parsedRows.length} rad{parsedRows.length !== 1 ? "er" : ""} funnet
              </h4>
              {mode === "screenshot" && (
                <span className="text-[10px] bg-stone-100 text-stone-500 px-2 py-0.5">{t("smartReportingPanel:aIForslagRedigerOmNoedvendig")}</span>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={() => { setShowPreview(false); setParsedRows([]); }} className="text-xs" data-testid="button-back-to-input">
              {t("smartReportingPanel:tilbake")}
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-stone-500 border-b border-stone-200">
                  <th className="text-left py-2 font-medium">{t("smartReportingPanel:kampanje")}</th>
                  <th className="text-left py-2 font-medium w-24">Plattform</th>
                  <th className="text-left py-2 font-medium w-28">Dato</th>
                  <th className="text-right py-2 font-medium w-24">Kostnad (kr)</th>
                  <th className="text-right py-2 font-medium w-20">Visninger</th>
                  <th className="text-right py-2 font-medium w-16">Klikk</th>
                  <th className="text-right py-2 font-medium w-14">Konv.</th>
                  <th className="w-8"></th>
                </tr>
              </thead>
              <tbody>
                {parsedRows.map((row, idx) => (
                  <tr key={idx} className={`border-b border-stone-100 ${row.isEstimated ? "bg-amber-50/50" : ""}`} data-testid={`row-preview-${idx}`}>
                    <td className="py-1.5">
                      <input
                        type="text"
                        value={row.campaign}
                        onChange={(e) => updateParsedRow(idx, "campaign", e.target.value)}
                        className="w-full text-xs border border-transparent hover:border-stone-200 focus:border-stone-300 bg-transparent px-1 py-0.5"
                        data-testid={`input-preview-campaign-${idx}`}
                      />
                    </td>
                    <td className="py-1.5">
                      <select
                        value={row.platform || platform}
                        onChange={(e) => updateParsedRow(idx, "platform", e.target.value)}
                        className="w-full text-xs border border-transparent hover:border-stone-200 focus:border-stone-300 bg-transparent px-1 py-0.5"
                        data-testid={`select-preview-platform-${idx}`}
                      >
                        <option value="meta">Meta</option>
                        <option value="google">Google</option>
                        <option value="tiktok">TikTok</option>
                        <option value="snapchat">Snapchat</option>
                      </select>
                    </td>
                    <td className="py-1.5">
                      <input
                        type="date"
                        value={row.date || date}
                        onChange={(e) => updateParsedRow(idx, "date", e.target.value)}
                        className="w-full text-xs border border-transparent hover:border-stone-200 focus:border-stone-300 bg-transparent px-1 py-0.5"
                        data-testid={`input-preview-date-${idx}`}
                      />
                    </td>
                    <td className="py-1.5 text-right">
                      <input
                        type="number"
                        step="0.01"
                        value={row.spend / 100}
                        onChange={(e) => updateParsedRow(idx, "spend", Math.round(parseFloat(e.target.value || "0") * 100))}
                        className="w-full text-xs border border-transparent hover:border-stone-200 focus:border-stone-300 bg-transparent px-1 py-0.5 text-right"
                        data-testid={`input-preview-spend-${idx}`}
                      />
                    </td>
                    <td className="py-1.5 text-right">
                      <input
                        type="number"
                        value={row.impressions}
                        onChange={(e) => updateParsedRow(idx, "impressions", parseInt(e.target.value || "0"))}
                        className="w-full text-xs border border-transparent hover:border-stone-200 focus:border-stone-300 bg-transparent px-1 py-0.5 text-right"
                        data-testid={`input-preview-impressions-${idx}`}
                      />
                    </td>
                    <td className="py-1.5 text-right">
                      <input
                        type="number"
                        value={row.clicks}
                        onChange={(e) => updateParsedRow(idx, "clicks", parseInt(e.target.value || "0"))}
                        className="w-full text-xs border border-transparent hover:border-stone-200 focus:border-stone-300 bg-transparent px-1 py-0.5 text-right"
                        data-testid={`input-preview-clicks-${idx}`}
                      />
                    </td>
                    <td className="py-1.5 text-right">
                      <input
                        type="number"
                        value={row.conversions}
                        onChange={(e) => updateParsedRow(idx, "conversions", parseInt(e.target.value || "0"))}
                        className="w-full text-xs border border-transparent hover:border-stone-200 focus:border-stone-300 bg-transparent px-1 py-0.5 text-right"
                        data-testid={`input-preview-conversions-${idx}`}
                      />
                    </td>
                    <td className="py-1.5">
                      <button onClick={() => removeRow(idx)} className="text-stone-400 hover:text-stone-600 p-0.5" data-testid={`button-remove-row-${idx}`}>
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {parsedRows.some(r => r.isEstimated) && (
            <div className="flex items-center gap-2 mt-3 p-2 bg-amber-50 border border-amber-200">
              <Info className="w-4 h-4 text-amber-500" />
              <p className="text-[11px] text-amber-700">{t("smartReportingPanel:raderMedGulBakgrunnEr")}</p>
            </div>
          )}

          <div className="flex items-center justify-between mt-4 pt-3 border-t border-stone-100">
            <label className="flex items-center gap-1.5 text-[11px] text-stone-500 cursor-pointer">
              <input
                type="checkbox"
                checked={interpolate}
                onChange={(e) => setInterpolate(e.target.checked)}
                className="rounded border-stone-300"
                data-testid="checkbox-interpolate-preview"
              />
              Estimer mellomliggende dager automatisk
            </label>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setShowPreview(false); setParsedRows([]); }} className="text-xs" data-testid="button-cancel-preview">
                {t("smartReportingPanel:avbryt")}
              </Button>
              <Button
                size="sm"
                onClick={handleSave}
                disabled={saveBulkMutation.isPending || parsedRows.length === 0}
                className="text-xs bg-stone-900 text-white hover:bg-stone-800"
                data-testid="button-confirm-save"
              >
                {saveBulkMutation.isPending && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
                Bekreft og lagre {parsedRows.length} rad{parsedRows.length !== 1 ? "er" : ""}
              </Button>
            </div>
          </div>

          {saveBulkMutation.isSuccess && (
            <div className="flex items-center gap-2 mt-3 p-2 bg-emerald-50 border border-emerald-200">
              <CheckCircle className="w-4 h-4 text-emerald-500" />
              <p className="text-xs text-emerald-700">Data lagret!</p>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
