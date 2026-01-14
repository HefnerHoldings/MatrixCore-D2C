import { productConfig } from "@/lib/productConfig";
import { Sun, Shield, Zap } from "lucide-react";
import { motion } from "framer-motion";
import tanImage from "@assets/generated_images/golden_tanned_skin_close_up.png";
import beautyImage from "@assets/generated_images/healthy_hair_and_skin_beauty_portrait.png";
import absorptionImage from "@assets/generated_images/abstract_golden_molecules_absorption.png";

const icons: Record<string, any> = {
  Sun,
  Shield,
  Zap,
};

const featureImages = [tanImage, beautyImage, absorptionImage];

export function Benefits() {
  return (
    <section className="py-24 relative overflow-hidden bg-[#FDFCF8]" id="benefits">
      {/* Decorative background elements */}
      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-[#D4AF37]/20 to-transparent" />
      <div className="absolute -left-64 top-1/2 w-96 h-96 bg-[#D4AF37]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -right-64 bottom-0 w-96 h-96 bg-[#D4AF37]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-20">
          <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Total Skjønnhet</span>
          <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-6">Opplev forskjellen</h2>
          <p className="text-stone-600 text-lg font-light leading-relaxed">Royal Tan er ikke bare betakaroten. Det er en komplett skjønnhetsprodukt designet for perfeksjon.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {productConfig.features.map((feature, idx) => {
            const Icon = icons[feature.icon] || Sun;
            return (
              <motion.div 
                key={idx}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: idx * 0.15 }}
                viewport={{ once: true }}
                className="bg-white rounded-3xl border border-stone-100 shadow-xl shadow-stone-200/50 hover:border-[#D4AF37]/50 transition-all duration-500 group relative overflow-hidden hover:-translate-y-2 flex flex-col"
              >
                {/* Feature Image */}
                <div className="h-64 relative overflow-hidden">
                  <div className="absolute inset-0 bg-stone-200 animate-pulse" /> {/* Placeholder while loading */}
                  <img 
                    src={featureImages[idx]} 
                    alt={feature.title} 
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-transparent opacity-40" />
                </div>

                <div className="p-8 relative z-10 flex-1 flex flex-col">
                  {/* Hover shine effect */}
                  <div className="absolute inset-0 bg-gradient-to-tr from-[#D4AF37]/0 via-[#D4AF37]/5 to-[#D4AF37]/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                  
                  <div className="-mt-16 mb-6 w-16 h-16 bg-[#FDFCF8] rounded-2xl flex items-center justify-center shadow-lg border border-stone-100 group-hover:scale-110 group-hover:border-[#D4AF37] group-hover:bg-[#1C1C1C] transition-all duration-300 relative z-10">
                    <Icon className="w-8 h-8 text-[#D4AF37] group-hover:text-[#D4AF37] transition-colors duration-300" />
                  </div>
                  
                  <h3 className="text-2xl font-serif text-[#1C1C1C] mb-4 relative z-10 group-hover:text-[#D4AF37] transition-colors">{feature.title}</h3>
                  <p className="text-stone-600 leading-relaxed text-lg font-light relative z-10">{feature.description}</p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
