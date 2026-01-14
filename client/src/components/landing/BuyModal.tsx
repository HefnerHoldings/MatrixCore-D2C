import { useState } from "react";
import { productConfig } from "@/lib/productConfig";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Plus, Minus, Check, ShieldCheck, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

export function BuyModal({ children, className }: { children: React.ReactNode; className?: string }) {
  const [quantity, setQuantity] = useState(1);
  const [isOpen, setIsOpen] = useState(false);
  const { toast } = useToast();

  const handleBuy = () => {
    setIsOpen(false);
    toast({
      title: "Lagt i handlekurv",
      description: `${quantity}x ${productConfig.productName} er lagt til.`,
    });
  };

  const price = productConfig.price * quantity;
  const isFreeShipping = quantity >= 2;

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <span className={className}>{children}</span>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md bg-card border border-primary/20 shadow-2xl shadow-primary/10">
        <DialogHeader>
          <DialogTitle className="font-serif text-3xl text-primary">{productConfig.productName}</DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Velg antall pakker. Én pakke inneholder {productConfig.servingsPerContainer} dagsdoser for maksimal effekt.
          </DialogDescription>
        </DialogHeader>

        <div className="py-6">
          <div className="flex items-center justify-between p-6 bg-secondary/50 rounded-xl mb-6 border border-primary/10">
            <div className="space-y-1">
              <span className="text-sm font-medium text-muted-foreground block uppercase tracking-wider">Din Total</span>
              <span className="text-4xl font-serif text-foreground">
                {price},-
              </span>
            </div>
            
            <div className="flex items-center gap-4 bg-background rounded-full border border-primary/20 px-3 py-2 shadow-inner">
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-8 w-8 rounded-full hover:bg-primary/20 text-foreground"
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
              >
                <Minus className="w-4 h-4" />
              </Button>
              <span className="w-8 text-center font-bold tabular-nums text-lg text-primary">{quantity}</span>
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-8 w-8 rounded-full hover:bg-primary/20 text-foreground"
                onClick={() => setQuantity(quantity + 1)}
              >
                <Plus className="w-4 h-4" />
              </Button>
            </div>
          </div>

          <div className="space-y-3">
             <div className={cn(
               "flex items-center gap-3 text-sm p-3 rounded-lg transition-colors border",
               isFreeShipping 
                 ? "text-foreground bg-primary/10 border-primary/30" 
                 : "text-muted-foreground border-transparent"
             )}>
                <div className={cn(
                  "w-5 h-5 rounded-full border flex items-center justify-center",
                  isFreeShipping ? "border-primary bg-primary text-black" : "border-gray-500"
                )}>
                  {isFreeShipping && <Check className="w-3 h-3" />}
                </div>
                <span className="font-medium">Fri frakt (Kjøp 2 eller flere)</span>
             </div>
             
             <div className="flex items-center gap-3 text-sm text-foreground/80 p-2">
                <Truck className="w-5 h-5 text-primary" />
                <span>Lynrask levering: 1-3 dager</span>
             </div>
             <div className="flex items-center gap-3 text-sm text-foreground/80 p-2">
                <ShieldCheck className="w-5 h-5 text-primary" />
                <span>30 dagers åpent kjøp</span>
             </div>
          </div>
        </div>

        <DialogFooter className="sm:justify-start">
          <Button onClick={handleBuy} className="w-full bg-primary hover:bg-primary/90 text-black font-bold text-lg py-7 shadow-[0_0_20px_rgba(184,134,11,0.3)] hover:shadow-[0_0_30px_rgba(184,134,11,0.5)] transition-all rounded-lg uppercase tracking-wide">
            Gå til kassen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
