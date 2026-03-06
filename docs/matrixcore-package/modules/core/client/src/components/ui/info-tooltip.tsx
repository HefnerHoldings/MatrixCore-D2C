import { Info } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface InfoTooltipProps {
  text: string;
  side?: "top" | "right" | "bottom" | "left";
  size?: number;
  className?: string;
  id?: string;
}

export function InfoTooltip({ text, side = "top", size = 12, className = "", id }: InfoTooltipProps) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className={`inline-flex items-center justify-center text-stone-500 hover:text-stone-600 transition-colors cursor-help ${className}`}
            data-testid={id ? `button-info-tooltip-${id}` : "button-info-tooltip"}
          >
            <Info size={size} />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side={side}
          className="max-w-[240px] bg-stone-900 text-white text-[11px] leading-relaxed px-3 py-2 rounded shadow-lg"
        >
          {text}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
