import { productConfig } from "@/lib/productConfig";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Sparkles, ArrowRight } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const ctaTexts = [
  "Få din glow nå",
  "40% rabatt i dag",
  "Bestill nå",
];

export function StickyCTA() {
  const [isVisible, setIsVisible] = useState(false);
  const [textIndex, setTextIndex] = useState(0);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 500) {
        setIsVisible(true);
      } else {
        setIsVisible(false);
      }
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      setTextIndex((prev) => (prev + 1) % ctaTexts.length);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  const scrollToOrderForm = () => {
    const orderForm = document.getElementById('order-form');
    if (orderForm) {
      orderForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div 
      className={cn(
        "fixed bottom-0 left-0 w-full bg-gradient-to-t from-[#1C1C1C] via-[#1C1C1C]/98 to-[#1C1C1C]/95 backdrop-blur-xl border-t border-[#D4AF37]/30 p-4 shadow-[0_-10px_40px_rgba(0,0,0,0.6)] md:hidden z-50 transition-transform duration-300 ease-in-out",
        isVisible ? "translate-y-0" : "translate-y-full"
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="font-serif font-bold text-white text-lg">{productConfig.productName}</span>
            <span className="bg-[#D4AF37] text-black text-[10px] font-bold px-1.5 py-0.5 rounded">-40%</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#D4AF37] font-bold">kr 179,-</span>
            <span className="text-stone-500 text-sm line-through">299,-</span>
          </div>
        </div>
        <Button 
          onClick={scrollToOrderForm}
          className="relative overflow-hidden bg-gradient-to-r from-[#D4AF37] via-[#E5C76B] to-[#D4AF37] hover:from-[#C9A432] hover:via-[#DAB85C] hover:to-[#C9A432] text-black font-bold px-6 h-12 rounded-full shadow-[0_0_20px_rgba(212,175,55,0.5)] animate-pulse group"
          data-testid="button-sticky-buy"
        >
          <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
          <Sparkles className="w-4 h-4 mr-2 relative z-10" />
          <AnimatePresence mode="wait">
            <motion.span
              key={textIndex}
              initial={{ y: 10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -10, opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="relative z-10"
            >
              {ctaTexts[textIndex]}
            </motion.span>
          </AnimatePresence>
          <ArrowRight className="w-4 h-4 ml-2 relative z-10 group-hover:translate-x-1 transition-transform" />
        </Button>
      </div>
    </div>
  );
}
