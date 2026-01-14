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
    <section className="py-24 bg-white relative overflow-hidden border-t border-stone-100">
      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <h2 className="text-3xl md:text-5xl font-serif text-stone-900 mb-6">Opplev forskjellen</h2>
          <p className="text-stone-600 text-lg">Royal Tan er ikke bare betakaroten. Det er en komplett skjønnhetskur.</p>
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
                className="bg-[#FDFCF8] p-10 rounded-2xl border border-stone-200 hover:border-[#D4AF37]/30 transition-all duration-300 hover:shadow-xl hover:shadow-[#D4AF37]/5 group"
              >
                <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mb-8 shadow-sm border border-stone-100 group-hover:scale-110 transition-transform duration-300">
                  <Icon className="w-8 h-8 text-[#D4AF37]" />
                </div>
                <h3 className="text-2xl font-serif text-stone-900 mb-4">{feature.title}</h3>
                <p className="text-stone-600 leading-relaxed text-lg">{feature.description}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
