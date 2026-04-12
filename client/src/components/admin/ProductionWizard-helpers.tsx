import React from "react";
import {
  Sparkles,
  Check,
  Info,
} from "lucide-react";

export function StepHeader({ title, description, onWand, wandApplied, wandLabel }: {
  title: string;
  description: string;
  onWand: () => void;
  wandApplied: boolean;
  wandLabel?: string;
}) {
  return (
    <div className="flex items-start justify-between mb-5">
      <div>
        <h3 className="text-base font-bold text-stone-900">{title}</h3>
        <p className="text-sm text-stone-500 mt-0.5">{description}</p>
      </div>
      <button
        onClick={onWand}
        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition-all ${
          wandApplied
            ? "bg-[#D4AF37]/10 text-[#B8965A] border border-[#D4AF37]/30"
            : "bg-[#D4AF37] text-white hover:bg-[#C4A030] shadow-[0_0_12px_rgba(212,175,55,0.15)]"
        }`}
        data-testid="button-magic-wand"
      >
        {wandApplied ? <Check size={13} /> : <Sparkles size={13} />}
        {wandApplied ? "Fylt inn" : (wandLabel || "AI-fyll fra data")}
      </button>
    </div>
  );
}

export function RecommendationCard({ title, icon: Icon, highlight, children }: {
  title: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  highlight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`border bg-white ${highlight ? "border-[#D4AF37]/40 border-l-2 border-l-[#D4AF37]" : "border-stone-200"}`} data-testid="card-recommendation">
      <div className="px-3 py-2 border-b border-stone-100 flex items-center gap-2">
        {Icon && <Icon size={12} className={highlight ? "text-[#D4AF37]" : "text-stone-400"} />}
        <span className="text-[11px] font-semibold text-stone-600 uppercase tracking-wider">{title}</span>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

export function EmptyRecsPanel({ message }: { message: string }) {
  return (
    <div className="border border-dashed border-stone-200 p-6 text-center">
      <Info size={20} className="mx-auto text-stone-300 mb-2" />
      <p className="text-xs text-stone-400">{message}</p>
    </div>
  );
}

export function SummaryCard({ icon: Icon, title, children }: { icon: React.ComponentType<{ size?: number }>; title: string; children: React.ReactNode }) {
  return (
    <div className="border border-stone-200 p-4">
      <h4 className="text-[10px] font-bold text-stone-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
        <Icon size={11} />
        {title}
      </h4>
      {children}
    </div>
  );
}
