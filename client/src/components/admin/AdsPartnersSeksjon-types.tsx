import React, { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUpRight, ArrowDownRight, Minus, Check, Copy
} from "lucide-react";

export type AdsPartnersSection = "oversikt" | "partnere-kampanjer" | "url-builder" | "sporingsrapporter" | "ai-analyse" | "variant-requests";

export const sectionMap: Record<string, AdsPartnersSection> = {
  {t("adsPartnersSeksjonTypes:oversiktTAdspartnersseksjontypesOversikt")}
  {t("adsPartnersSeksjonTypes:tAdspartnersseksjontypesPartnerekampanje")}
  partnere: t("adsPartnersSeksjonTypes:partnereKampanjer"),
  "url-builder": "url-builder",
  sporingsrapporter: "sporingsrapporter",
  "ai-analyse": "ai-analyse",
  "variant-requests": "variant-requests",
};

export interface AdsPartnersSeksjonProps {
  initialSection?: string;
}


export function CopyBtn({ text, label }: { text: string; label?: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button onClick={handleCopy} className="inline-flex items-center gap-1 text-[10px] text-stone-400 hover:text-[#D4AF37] transition-colors" data-testid={`button-copy-${label || "text"}`}>
      {copied ? <Check size={10} className="text-[#B8941F]" /> : <Copy size={10} />}
      {copied ? "Kopiert!" : "Kopier"}
    </button>
  );
}

export function KPICard({ icon: Icon, label, value, sub, trend }: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; value: string; sub?: string; trend?: number }) {
  return (
    <div className="bg-white border border-stone-200 p-4" data-testid={`kpi-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="w-7 h-7 flex items-center justify-center text-stone-400"><Icon size={14} /></div>
        {trend !== undefined && (
          <span className={`flex items-center gap-0.5 text-[10px] font-medium ${trend > 0 ? "text-[#B8941F]" : trend < 0 ? "text-stone-600" : "text-stone-500"}`}>
            {trend > 0 ? <ArrowUpRight size={10} /> : trend < 0 ? <ArrowDownRight size={10} /> : <Minus size={10} />}
            {Math.abs(trend)}%
          </span>
        )}
      </div>
      <p className="text-xl font-bold text-stone-800">{value}</p>
      <p className="text-[10px] text-stone-500 mt-1">{label}</p>
      {sub && <p className="text-[9px] text-stone-400 mt-0.5">{sub}</p>}
    </div>
  );
}
