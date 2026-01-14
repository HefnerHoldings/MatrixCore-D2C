import { productConfig } from "@/lib/productConfig";
import { Sun, Shield, Zap } from "lucide-react";
import { motion } from "framer-motion";
import skinBg from "@assets/generated_images/close_up_of_tanned_skin_with_water_droplets_in_golden_hour.png";

const icons: Record<string, any> = {
  Sun,
  Shield,
  Zap,
};

export function Benefits() {
  return (
    <section className="py-24 relative overflow-hidden bg-stone-900" id="benefits">
      {/* Background with overlay */}
      <div 
        className="absolute inset-0 z-0 opacity-40"
        style={{
            backgroundImage: `url(${skinBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C] via-[#1C1C1C]/90 to-[#1C1C1C] z-0" />
      
      {/* Decorative gold glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-4xl h-full max-h-[800px] bg-[#D4AF37]/10 blur-[120px] rounded-full z-0 pointer-events-none" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-20">
          <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Total Skjønnhet</span>
          <h2 className="text-3xl md:text-5xl font-serif text-white mb-6">Opplev forskjellen</h2>
          <p className="text-white/70 text-lg font-light leading-relaxed">Royal Tan er ikke bare betakaroten. Det er en komplett skjønnhetskur designet for perfeksjon.</p>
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
                className="bg-white/5 backdrop-blur-md p-10 rounded-3xl border border-white/10 hover:border-[#D4AF37]/50 transition-all duration-500 group relative overflow-hidden hover:-translate-y-2"
              >
                {/* Hover shine effect */}
                <div className="absolute inset-0 bg-gradient-to-tr from-[#D4AF37]/0 via-[#D4AF37]/5 to-[#D4AF37]/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                
                <div className="w-16 h-16 bg-[#1C1C1C] rounded-2xl flex items-center justify-center mb-8 shadow-lg border border-[#D4AF37]/20 group-hover:scale-110 group-hover:border-[#D4AF37] transition-all duration-300 relative z-10">
                  <Icon className="w-8 h-8 text-[#D4AF37] group-hover:text-white transition-colors duration-300" />
                </div>
                
                <h3 className="text-2xl font-serif text-white mb-4 relative z-10 group-hover:text-[#D4AF37] transition-colors">{feature.title}</h3>
                <p className="text-white/70 leading-relaxed text-lg font-light relative z-10">{feature.description}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
