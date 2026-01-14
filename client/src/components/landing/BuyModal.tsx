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
import { Plus, Minus, Check } from "lucide-react";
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
      <DialogContent className="sm:max-w-md bg-white">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl">{productConfig.productName}</DialogTitle>
          <DialogDescription>
            Velg antall pakker. En pakke inneholder {productConfig.servingsPerContainer} dagsdoser.
          </DialogDescription>
        </DialogHeader>

        <div className="py-6">
          <div className="flex items-center justify-between p-4 bg-secondary/20 rounded-lg mb-6 border border-secondary">
            <div className="space-y-1">
              <span className="text-sm font-medium text-muted-foreground block">Din pris</span>
              <span className="text-3xl font-bold text-foreground font-serif">
                {price},-
              </span>
            </div>
            
            <div className="flex items-center gap-4 bg-white rounded-full border border-border px-2 py-1 shadow-sm">
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-8 w-8 rounded-full hover:bg-secondary"
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
              >
                <Minus className="w-4 h-4" />
              </Button>
              <span className="w-8 text-center font-medium tabular-nums">{quantity}</span>
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-8 w-8 rounded-full hover:bg-secondary"
                onClick={() => setQuantity(quantity + 1)}
              >
                <Plus className="w-4 h-4" />
              </Button>
            </div>
          </div>

          <div className="space-y-2">
             <div className={cn(
               "flex items-center gap-2 text-sm p-2 rounded transition-colors",
               isFreeShipping ? "text-green-700 bg-green-50" : "text-muted-foreground"
             )}>
                <div className={cn(
                  "w-4 h-4 rounded-full border flex items-center justify-center",
                  isFreeShipping ? "border-green-600 bg-green-600 text-white" : "border-gray-300"
                )}>
                  {isFreeShipping && <Check className="w-3 h-3" />}
                </div>
                <span>Fri frakt (Kjøp 2 eller flere)</span>
             </div>
             
             <div className="flex items-center gap-2 text-sm text-foreground/80 p-2">
                <div className="w-4 h-4 rounded-full border border-green-600 bg-green-600 text-white flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </div>
                <span>På lager - sendes i dag</span>
             </div>
          </div>
        </div>

        <DialogFooter className="sm:justify-start">
          <Button onClick={handleBuy} className="w-full bg-primary hover:bg-primary/90 text-white text-lg py-6 shadow-md hover:shadow-lg transition-all">
            Gå til kassen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
