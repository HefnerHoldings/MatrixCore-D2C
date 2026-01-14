import { productConfig } from "@/lib/productConfig";
import { CheckCircle, Leaf, Sparkles, Trophy, Star } from "lucide-react";

const icons: Record<string, any> = {
  CheckCircle,
  Leaf,
  Sparkles,
  Trophy,
  Star
};

export function TrustBar() {
  return (
    <div className="w-full bg-[#1C1C1C] border-y border-[#D4AF37]/20 py-6 relative z-20 overflow-hidden">
      {/* Background sheen effect */}
      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#D4AF37]/5 to-transparent skew-x-12 translate-x-[-100%] animate-[shimmer_8s_infinite]" />
      
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap justify-between items-center max-w-6xl mx-auto">
          {productConfig.dietaryFlags.map((flag, idx) => {
            const Icon = icons[flag.icon] || CheckCircle;
            return (
              <div key={idx} className="flex items-center gap-4 group relative px-6 py-2">
                 {/* Divider lines between items, hidden on mobile and last item */}
                 {idx !== 0 && (
                   <div className="hidden md:block absolute left-0 top-1/2 -translate-y-1/2 w-px h-8 bg-gradient-to-b from-transparent via-white/20 to-transparent" />
                 )}
                 
                <div className="p-2.5 bg-white/5 rounded-full border border-white/10 group-hover:border-[#D4AF37]/50 group-hover:bg-[#D4AF37]/10 transition-all duration-300 shadow-inner shadow-black/50">
                  <Icon className="w-5 h-5 text-[#D4AF37] group-hover:text-white transition-colors duration-300" />
                </div>
                <div className="flex flex-col">
                   <span className="text-[10px] text-white/40 uppercase tracking-[0.2em] leading-none mb-1">Feature</span>
                   <span className="text-sm font-serif text-[#FDFCF8] tracking-wide whitespace-nowrap group-hover:text-[#D4AF37] transition-colors duration-300">{flag.label}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
