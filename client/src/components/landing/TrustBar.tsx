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
    <div className="w-full bg-[#FDFCF8] border-b border-stone-200 py-8 relative z-20">
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap justify-center gap-x-12 gap-y-6 items-center">
          {productConfig.dietaryFlags.map((flag, idx) => {
            const Icon = icons[flag.icon] || CheckCircle;
            return (
              <div key={idx} className="flex items-center gap-3 group">
                <div className="p-2 bg-stone-100 rounded-full group-hover:bg-[#D4AF37]/10 transition-colors duration-300">
                  <Icon className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <span className="text-sm font-sans font-medium tracking-wide uppercase text-stone-700">{flag.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
