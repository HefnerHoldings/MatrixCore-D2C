import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Copy, Check, X, ChevronDown, ChevronUp,
  type LucideIcon,
} from "lucide-react";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { STATUS_COLORS } from "./AdsManagerTab-types";

import { useTranslation } from "react-i18next";
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [text]);
  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-[#D4AF37] transition-colors"
      data-testid={`button-copy-${label || 'text'}`}
    >
      {copied ? <Check size={12} className="text-[#D4AF37]" /> : <Copy size={12} />}
      {copied ? "Kopiert!" : (label || "Kopier")}
    </button>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    draft: "Utkast", active: "Aktiv", paused: "Pauset",
    completed: t("adsManagerTabHelpers:fullfoert"), archived: "Arkivert", winner: "Vinner", loser: "Taper",
  };
  return (
    <span className={`px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[status] || "bg-stone-100 text-stone-600"}`}>
      {labels[status] || status}
    </span>
  );
}

export function KPICard({ icon: Icon, label, value, sub, tooltip }: {
  icon: LucideIcon; label: string; value: string; sub?: string; color?: string; tooltip?: string
}) {
  return (
    <div className="bg-white p-4 border border-stone-200" data-testid={`kpi-${label}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="w-8 h-8 flex items-center justify-center text-stone-500">
          <Icon size={16} />
        </div>
        {tooltip && <InfoTooltip text={tooltip} id={`ads-${label}`} />}
      </div>
      <p className="text-2xl font-bold text-[#1C1C1C]">{value}</p>
      <p className="text-xs text-stone-500 mt-1">{label}</p>
      {sub && <p className="text-[10px] text-stone-500 mt-0.5">{sub}</p>}
    </div>
  );
}

export function SectionPanel({ title, icon: Icon, sectionKey, expanded, onToggle, badge, children }: {
  title: string; icon: LucideIcon; sectionKey: string; expanded: boolean; onToggle: (key: string) => void; badge?: string; children: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-stone-200 overflow-hidden">
      <button onClick={() => onToggle(sectionKey)} className="w-full flex items-center justify-between px-4 py-3 hover:bg-stone-50 transition-colors" data-testid={`section-toggle-${sectionKey}`}>
        <div className="flex items-center gap-2">
          <Icon size={16} className="text-[#D4AF37]" />
          <span className="text-sm font-medium text-[#1C1C1C]">{title}</span>
          {badge && <span className="px-2 py-0.5 text-[10px] bg-[#D4AF37]/10 text-[#D4AF37] font-medium">{badge}</span>}
        </div>
        {expanded ? <ChevronUp size={16} className="text-stone-400" /> : <ChevronDown size={16} className="text-stone-400" />}
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
            <div className="px-4 pb-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function TagInput({ value, onChange, placeholder, highlight, ...props }: {
  value: string[]; onChange: (v: string[]) => void; placeholder: string; highlight?: boolean; [key: string]: unknown;
}) {
  const [input, setInput] = useState("");
  const addTag = () => {
    const tag = input.trim();
    if (tag && !value.includes(tag)) {
      onChange([...value, tag]);
      setInput("");
    }
  };
  const removeTag = (tag: string) => onChange(value.filter(t => t !== tag));
  return (
    <div className={`border rounded-none p-2 ${highlight ? "border-[#D4AF37] ring-1 ring-[#D4AF37]/30" : "border-stone-300"} transition-all`}>
      <div className="flex flex-wrap gap-1.5 mb-1.5">
        {value.map(tag => (
          <span key={tag} className="inline-flex items-center gap-1 px-2 py-0.5 bg-stone-100 text-stone-700 rounded-sm text-xs">
            {tag}
            <button onClick={() => removeTag(tag)} className="text-stone-400 hover:text-stone-500"><X size={10} /></button>
          </span>
        ))}
      </div>
      <input
        value={input}
        onChange={e => setInput(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
        placeholder={placeholder}
        className="w-full text-sm outline-none bg-transparent"
        {...props}
      />
    </div>
  );
}

export function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center">
      <p className="text-xs font-medium text-[#1C1C1C]">{value}</p>
      <p className="text-[10px] text-stone-500">{label}</p>
    </div>
  );
}

export function CopyAllButton({ onClick }: { onClick: () => void }) {
  const [copied, setCopied] = useState(false);
  const handleClick = () => {
    onClick();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button onClick={handleClick} className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#D4AF37]/10 text-[#D4AF37] rounded-none hover:bg-[#D4AF37]/20 font-medium transition-colors" data-testid="button-copy-all">
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? "Kopiert!" : "Kopier for Facebook"}
    </button>
  );
}
