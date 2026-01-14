import { productConfig } from "@/lib/productConfig";
import { cn } from "@/lib/utils";

export function HowItWorks() {
  return (
    <section className="py-24 bg-gradient-to-b from-background via-secondary/20 to-background border-y border-primary/5">
      <div className="container mx-auto px-4">
        <div className="text-center max-w-2xl mx-auto mb-20">
          <h2 className="text-3xl md:text-4xl font-serif text-primary mb-4">Slik fungerer Royal Tan</h2>
          <p className="text-muted-foreground text-lg">Tre enkle steg til din beste farge noensinne.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-16 relative">
          {/* Connector Line (Desktop) - Gold Gradient */}
          <div className="hidden md:block absolute top-12 left-[16%] right-[16%] h-[1px] bg-gradient-to-r from-transparent via-primary/50 to-transparent z-0" />

          {productConfig.howItWorks.map((step, idx) => (
            <div key={idx} className="relative z-10 flex flex-col items-center text-center group">
              <div className="w-24 h-24 bg-card rounded-full border border-primary/30 flex items-center justify-center mb-8 shadow-[0_0_30px_rgba(184,134,11,0.1)] group-hover:shadow-[0_0_40px_rgba(184,134,11,0.3)] transition-all duration-500">
                <span className="text-4xl font-serif text-primary font-bold">{step.step}</span>
              </div>
              <h3 className="text-xl font-serif font-medium mb-4 text-foreground">{step.title}</h3>
              <p className="text-muted-foreground max-w-xs text-lg">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
