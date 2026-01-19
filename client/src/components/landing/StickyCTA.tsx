import { productConfig } from "@/lib/productConfig";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function StickyCTA() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      // Show after scrolling past hero (approx 500px)
      if (window.scrollY > 500) {
        setIsVisible(true);
      } else {
        setIsVisible(false);
      }
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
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
        "fixed bottom-0 left-0 w-full bg-background/95 backdrop-blur-xl border-t border-primary/20 p-4 shadow-[0_-10px_40px_rgba(0,0,0,0.5)] md:hidden z-50 transition-transform duration-300 ease-in-out",
        isVisible ? "translate-y-0" : "translate-y-full"
      )}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <span className="font-serif font-bold text-primary">{productConfig.productName}</span>
          <span className="text-sm text-muted-foreground">{productConfig.price} {productConfig.currency}</span>
        </div>
        <Button 
          onClick={scrollToOrderForm}
          className="bg-primary hover:bg-primary/90 text-black font-bold shadow-[0_0_15px_rgba(184,134,11,0.4)]"
          data-testid="button-sticky-buy"
        >
          Kjøp nå
        </Button>
      </div>
    </div>
  );
}
