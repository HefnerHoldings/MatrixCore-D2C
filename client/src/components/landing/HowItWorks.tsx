import { productConfig } from "@/lib/productConfig";
import { cn } from "@/lib/utils";

export function HowItWorks() {
  return (
    <section className="py-20 bg-secondary/30">
      <div className="container mx-auto px-4">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <h2 className="text-3xl md:text-4xl font-serif text-foreground mb-4">Slik fungerer det</h2>
          <p className="text-muted-foreground text-lg">En enkel rutine for varige resultater.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-12 relative">
          {/* Connector Line (Desktop) */}
          <div className="hidden md:block absolute top-12 left-[16%] right-[16%] h-[2px] bg-border z-0" />

          {productConfig.howItWorks.map((step, idx) => (
            <div key={idx} className="relative z-10 flex flex-col items-center text-center">
              <div className="w-24 h-24 bg-background rounded-full border-2 border-primary/20 flex items-center justify-center mb-6 shadow-sm">
                <span className="text-3xl font-serif text-primary font-bold">{step.step}</span>
              </div>
              <h3 className="text-xl font-medium mb-3 text-foreground">{step.title}</h3>
              <p className="text-muted-foreground max-w-xs">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
