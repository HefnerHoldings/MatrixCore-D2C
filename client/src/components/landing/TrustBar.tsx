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

function TrustItem({ flag }: { flag: { icon: string; label: string } }) {
  const Icon = icons[flag.icon] || CheckCircle;
  return (
    <div className="flex items-center gap-2.5 group shrink-0">
      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#D4AF37] to-[#B8963A] flex items-center justify-center shadow-lg shadow-[#D4AF37]/20 group-hover:shadow-[#D4AF37]/40 transition-shadow duration-300">
        <Icon className="w-4 h-4 text-[#1C1C1C]" />
      </div>
      <span className="text-sm font-medium text-white/90 tracking-wide whitespace-nowrap">{flag.label}</span>
    </div>
  );
}

export function TrustBar() {
  const items = productConfig.dietaryFlags;
  const separator = <span className="text-[#D4AF37]/30 text-lg shrink-0 select-none" aria-hidden>•</span>;

  return (
    <div className="w-full bg-gradient-to-r from-[#1A1A1A] via-[#1C1C1C] to-[#1A1A1A] py-5 relative z-20 overflow-hidden">
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent" />
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#D4AF37]/50 to-transparent" />

      <div className="hidden md:block">
        <div className="container mx-auto px-4 max-w-7xl">
          <div className="flex justify-center items-center gap-6 lg:gap-16">
            {items.map((flag, idx) => (
              <TrustItem key={idx} flag={flag} />
            ))}
          </div>
        </div>
      </div>

      <div className="md:hidden">
        <div className="absolute left-0 top-0 bottom-0 w-16 bg-gradient-to-r from-[#1C1C1C] to-transparent z-10 pointer-events-none" />
        <div className="absolute right-0 top-0 bottom-0 w-16 bg-gradient-to-l from-[#1C1C1C] to-transparent z-10 pointer-events-none" />

        <div className="flex animate-marquee">
          <div className="flex items-center gap-8 shrink-0 pr-8">
            {items.map((flag, idx) => (
              <span key={idx} className="contents">
                <TrustItem flag={flag} />
                {separator}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-8 shrink-0 pr-8">
            {items.map((flag, idx) => (
              <span key={`dup-${idx}`} className="contents">
                <TrustItem flag={flag} />
                {separator}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
