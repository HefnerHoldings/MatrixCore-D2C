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
    <div className="w-full bg-secondary/30 border-y border-primary/20 py-6">
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap justify-center gap-8 md:gap-16 items-center">
          {productConfig.dietaryFlags.map((flag, idx) => {
            const Icon = icons[flag.icon] || CheckCircle;
            return (
              <div key={idx} className="flex items-center gap-3 text-foreground/80">
                <Icon className="w-5 h-5 text-primary" />
                <span className="text-sm font-serif tracking-wide uppercase text-primary/90">{flag.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
