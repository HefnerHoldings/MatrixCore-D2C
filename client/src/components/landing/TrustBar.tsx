import { productConfig } from "@/lib/productConfig";
import { CheckCircle, Leaf, Globe, Beaker } from "lucide-react";

const icons: Record<string, any> = {
  CheckCircle,
  Leaf,
  Globe,
  Beaker,
};

export function TrustBar() {
  return (
    <div className="w-full bg-secondary/50 border-y border-border py-6">
      <div className="container mx-auto px-4">
        <div className="flex flex-wrap justify-center gap-8 md:gap-16 items-center">
          {productConfig.dietaryFlags.map((flag, idx) => {
            const Icon = icons[flag.icon] || CheckCircle;
            return (
              <div key={idx} className="flex items-center gap-3 text-muted-foreground">
                <Icon className="w-5 h-5 text-primary" />
                <span className="text-sm font-medium tracking-wide uppercase text-foreground/80">{flag.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
