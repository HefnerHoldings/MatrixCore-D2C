import { productConfig } from "@/lib/productConfig";
import { Sun, Shield, Clock } from "lucide-react";
import { motion } from "framer-motion";

const icons: Record<string, any> = {
  Sun,
  Shield,
  Clock,
};

export function Benefits() {
  return (
    <section className="py-20 bg-background relative overflow-hidden">
      {/* Subtle background decoration */}
      <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(circle_at_top_right,rgba(232,106,51,0.05),transparent_40%)] pointer-events-none" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <h2 className="text-3xl md:text-4xl font-serif text-foreground mb-4">Hvorfor velge {productConfig.brandName}?</h2>
          <p className="text-muted-foreground text-lg">Utviklet for å gi deg de beste forutsetningene for en sunn og glødende hud.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {productConfig.features.map((feature, idx) => {
            const Icon = icons[feature.icon] || Sun;
            return (
              <motion.div 
                key={idx}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: idx * 0.1 }}
                viewport={{ once: true }}
                className="bg-card p-8 rounded-2xl border border-border/50 shadow-sm hover:shadow-md transition-all hover:border-primary/20 group"
              >
                <div className="w-14 h-14 bg-primary/10 rounded-full flex items-center justify-center mb-6 group-hover:bg-primary/20 transition-colors">
                  <Icon className="w-7 h-7 text-primary" />
                </div>
                <h3 className="text-xl font-serif text-foreground mb-3">{feature.title}</h3>
                <p className="text-muted-foreground leading-relaxed">{feature.description}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
