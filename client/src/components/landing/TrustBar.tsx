import { productConfig } from "@/lib/productConfig";
import { CheckCircle, Leaf, Sparkles, Trophy, Star, FlaskConical, Zap } from "lucide-react";

const icons: Record<string, any> = {
  CheckCircle,
  Leaf,
  Sparkles,
  Trophy,
  Star,
  FlaskConical,
  Zap
};

export function TrustBar() {
  return (
    <div className="w-full bg-gradient-to-r from-[#1A1A1A] via-[#1C1C1C] to-[#1A1A1A] py-5 relative z-20 overflow-hidden">
      {/* Top gold accent line */}
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent" />
      {/* Bottom gold accent line */}
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#D4AF37]/50 to-transparent" />
      
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="flex justify-center items-center gap-6 md:gap-12 lg:gap-16 flex-wrap">
          {productConfig.dietaryFlags.map((flag, idx) => {
            const Icon = icons[flag.icon] || CheckCircle;
            return (
              <div key={idx} className="flex items-center gap-2.5 group">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#D4AF37] to-[#B8963A] flex items-center justify-center shadow-lg shadow-[#D4AF37]/20 group-hover:shadow-[#D4AF37]/40 transition-shadow duration-300">
                  <Icon className="w-4 h-4 text-[#1C1C1C]" />
                </div>
                <span className="text-sm font-medium text-white/90 tracking-wide whitespace-nowrap">{flag.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
