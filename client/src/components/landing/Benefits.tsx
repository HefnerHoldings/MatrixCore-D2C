import { productConfig } from "@/lib/productConfig";
import { Sun, Shield, Zap } from "lucide-react";
import { motion } from "framer-motion";
import skinBg from "@assets/generated_images/tanned_skin_with_water_droplets_golden_hour.png";

const icons: Record<string, any> = {
  Sun,
  Shield,
  Zap,
};

export function Benefits() {
  return (
    <section className="py-24 bg-background relative overflow-hidden border-t border-primary/10">
      {/* Background with skin texture overlay */}
      <div 
        className="absolute inset-0 z-0 opacity-25 mix-blend-overlay"
        style={{
            backgroundImage: `url(${skinBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center 30%',
        }}
      />
      {/* Gradient Overlay for Readability */}
      <div className="absolute inset-0 bg-gradient-to-b from-background via-background/90 to-background z-0" />
      
      {/* Subtle gold glow */}
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[radial-gradient(circle_at_center,rgba(184,134,11,0.15),transparent_70%)] pointer-events-none blur-3xl" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <h2 className="text-3xl md:text-5xl font-serif text-primary mb-6">Opplev forskjellen</h2>
          <p className="text-muted-foreground text-lg">Royal Tan er ikke bare betakaroten. Det er en komplett skjønnhetskur.</p>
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
                className="bg-black/40 backdrop-blur-md p-8 rounded-xl border border-primary/10 hover:border-primary/40 transition-all duration-300 hover:bg-black/60 group shadow-lg"
              >
                <div className="w-16 h-16 bg-gradient-to-br from-primary/20 to-transparent rounded-full flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300 border border-primary/20">
                  <Icon className="w-8 h-8 text-primary drop-shadow-[0_0_10px_rgba(184,134,11,0.5)]" />
                </div>
                <h3 className="text-2xl font-serif text-foreground mb-4">{feature.title}</h3>
                <p className="text-muted-foreground leading-relaxed text-lg">{feature.description}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
