import { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { useTranslation } from "react-i18next";
interface FullScreenHeaderProps {
  title: string;
  icon?: ReactNode;
  onBack: () => void;
  actions?: ReactNode;
}

export function FullScreenHeader({ title, icon, onBack, actions }: FullScreenHeaderProps) {
  return (
    <div className="flex items-center justify-between mb-5 pb-3 border-b border-stone-200">
      <div className="flex items-center gap-3">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-[12px] font-medium text-stone-500 hover:text-stone-900 transition-colors"
          data-testid="btn-back-to-overview"
        >
          <ArrowLeft size={14} />
          {t("fullScreenHeader:tilbakeTilOversikt")}
        </button>
        <div className="w-px h-5 bg-stone-200" />
        <div className="flex items-center gap-2">
          {icon && <div className="text-[#D4AF37]">{icon}</div>}
          <span className="text-[15px] font-semibold text-stone-900">{title}</span>
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
