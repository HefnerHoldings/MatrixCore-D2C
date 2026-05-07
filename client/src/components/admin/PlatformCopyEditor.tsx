import { useState, useCallback } from "react";
import { Copy, Check } from "lucide-react";

import { useTranslation } from "react-i18next";
export type Platform = "vg_native" | "facebook" | "google_display" | "tiktok" | "instagram";

export interface PlatformCopyField {
  key: string;
  label: string;
  maxLength: number;
  value: string;
  multiline?: boolean;
}

export interface PlatformCopyData {
  primaryText: string;
  headline: string;
  description: string;
  callToAction?: string;
}

const PLATFORM_CONFIGS: Record<Platform, { label: string; fields: Omit<PlatformCopyField, "value">[] }> = {
  vg_native: {
    label: "VG Native",
    fields: [
      { key: "headline", label: "Overskrift", maxLength: 50 },
      { key: "primaryText", label: "Ingress", maxLength: 90, multiline: true },
      { key: "description", label: "CTA-knapp", maxLength: 20 },
    ],
  },
  facebook: {
    label: "Facebook",
    fields: [
      { key: "primaryText", label: t("platformCopyEditor:primaertekst"), maxLength: 125, multiline: true },
      { key: "headline", label: "Overskrift", maxLength: 40 },
      { key: "description", label: "Beskrivelse", maxLength: 30 },
    ],
  },
  google_display: {
    label: "Google Display",
    fields: [
      { key: "headline", label: "Overskrift A", maxLength: 30 },
      { key: "description", label: "Overskrift B", maxLength: 30 },
      { key: "primaryText", label: "Beskrivelse", maxLength: 90, multiline: true },
    ],
  },
  tiktok: {
    label: "TikTok",
    fields: [
      { key: "headline", label: "Hook-script (5 sek)", maxLength: 120, multiline: true },
      { key: "primaryText", label: "Tekst-overlay", maxLength: 100 },
    ],
  },
  instagram: {
    label: "Instagram",
    fields: [
      { key: "primaryText", label: t("platformCopyEditor:primaertekst"), maxLength: 125, multiline: true },
      { key: "description", label: "Hashtags", maxLength: 100 },
    ],
  },
};

function CharCounter({ current, max }: { current: number; max: number }) {
  const pct = current / max;
  const color = pct > 1 ? "text-stone-500" : pct > 0.85 ? "text-stone-500" : "text-stone-400";
  return (
    <span className={`text-[10px] tabular-nums ${color}`}>
      {current}/{max}
    </span>
  );
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handle = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button onClick={handle} className="text-stone-400 hover:text-stone-700 transition-colors" data-testid="button-copy-field">
      {copied ? <Check size={12} className="text-[#D4AF37]" /> : <Copy size={12} />}
    </button>
  );
}

interface PlatformCopyEditorProps {
  platform: Platform;
  data: PlatformCopyData;
  onChange: (data: PlatformCopyData) => void;
}

export function PlatformCopyEditor({ platform, data, onChange }: PlatformCopyEditorProps) {
  const config = PLATFORM_CONFIGS[platform];
  if (!config) return null;

  const update = (key: keyof PlatformCopyData, value: string) => {
    onChange({ ...data, [key]: value });
  };

  return (
    <div className="space-y-3" data-testid={`platform-copy-editor-${platform}`}>
      {config.fields.map((field) => {
        const val = (data[field.key as keyof PlatformCopyData] as string) || "";
        const overLimit = val.length > field.maxLength;
        return (
          <div key={field.key}>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-stone-600 uppercase tracking-wide">
                {field.label}
              </label>
              <div className="flex items-center gap-2">
                <CharCounter current={val.length} max={field.maxLength} />
                <CopyBtn text={val} />
              </div>
            </div>
            {field.multiline ? (
              <textarea
                value={val}
                onChange={(e) => update(field.key as keyof PlatformCopyData, e.target.value)}
                rows={3}
                className={`w-full text-sm border px-3 py-2 resize-none focus:outline-none focus:ring-1 ${
                  overLimit
                    ? "border-stone-300 focus:ring-stone-300 bg-stone-50"
                    : "border-stone-200 focus:ring-stone-300 bg-white"
                }`}
                data-testid={`textarea-${field.key}-${platform}`}
              />
            ) : (
              <input
                type="text"
                value={val}
                onChange={(e) => update(field.key as keyof PlatformCopyData, e.target.value)}
                className={`w-full text-sm border px-3 py-2 focus:outline-none focus:ring-1 ${
                  overLimit
                    ? "border-stone-300 focus:ring-stone-300 bg-stone-50"
                    : "border-stone-200 focus:ring-stone-300 bg-white"
                }`}
                data-testid={`input-${field.key}-${platform}`}
              />
            )}
            {overLimit && (
              <p className="text-[10px] text-stone-500 mt-0.5">
                {val.length - field.maxLength} tegn for mye
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export { PLATFORM_CONFIGS };
