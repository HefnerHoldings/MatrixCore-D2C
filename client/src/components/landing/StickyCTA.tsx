import { productConfig } from "@/lib/productConfig";
import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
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

  return (
    <div 
      className={cn(
        "fixed bottom-0 left-0 w-full bg-white/90 backdrop-blur-md border-t border-border p-4 shadow-lg md:hidden z-50 transition-transform duration-300 ease-in-out",
        isVisible ? "translate-y-0" : "translate-y-full"
      )}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <span className="font-serif font-bold text-foreground">{productConfig.productName}</span>
          <span className="text-sm text-muted-foreground">{productConfig.price} {productConfig.currency}</span>
        </div>
        <BuyModal>
          <Button className="bg-primary hover:bg-primary/90 text-white shadow-sm">
            Kjøp nå
          </Button>
        </BuyModal>
      </div>
    </div>
  );
}
