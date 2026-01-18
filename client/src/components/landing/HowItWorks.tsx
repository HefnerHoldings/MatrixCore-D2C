import { productConfig } from "@/lib/productConfig";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { Sun, Sparkles, Heart, ArrowRight } from "lucide-react";
import beachBg from "@assets/generated_images/happy_attractive_couple_sunbathing_on_a_luxury_beach.png";

const stepIcons = [Sun, Sparkles, Heart];

export function HowItWorks() {
  return (
    <section className="py-24 relative overflow-hidden" id="how-it-works">
      {/* Background Image */}
      <div 
        className="absolute inset-0 z-0"
        style={{
            backgroundImage: `url(${beachBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center 40%',
        }}
      />
      
      {/* Gradient Overlay for text readability */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/60 to-black/90 z-10" />

      <div className="container mx-auto px-4 relative z-20">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center max-w-2xl mx-auto mb-16"
        >
          <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
            Kun 3 enkle steg
          </span>
          <h2 className="text-3xl md:text-5xl font-serif text-white mb-4">
            Slik får du din <span className="text-[#D4AF37]">drømmefarge</span>
          </h2>
          <p className="text-white/70 text-lg">
            Ingen sol nødvendig. Bare ta 2 kapsler daglig og la naturen gjøre resten.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 max-w-5xl mx-auto">
          {productConfig.howItWorks.map((step, idx) => {
            const Icon = stepIcons[idx];
            return (
              <motion.div 
                key={idx}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: idx * 0.15 }}
                className="relative group"
              >
                {/* Arrow connector for desktop */}
                {idx < 2 && (
                  <div className="hidden md:flex absolute top-16 -right-4 lg:-right-5 z-30">
                    <ArrowRight className="w-6 h-6 text-[#D4AF37]/50" />
                  </div>
                )}
                
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-8 border border-white/10 hover:border-[#D4AF37]/40 hover:bg-white/15 transition-all duration-500 h-full">
                  {/* Step number badge */}
                  <div className="absolute -top-3 left-8 bg-[#D4AF37] text-black text-xs font-bold px-3 py-1 rounded-full">
                    Steg {step.step}
                  </div>
                  
                  {/* Icon */}
                  <div className="w-16 h-16 bg-gradient-to-br from-[#D4AF37] to-[#B8962E] rounded-xl flex items-center justify-center mb-6 shadow-lg shadow-[#D4AF37]/20 group-hover:scale-110 transition-transform duration-500">
                    <Icon className="w-8 h-8 text-black" />
                  </div>
                  
                  <h3 className="text-xl font-serif font-semibold mb-3 text-white">{step.title}</h3>
                  <p className="text-white/70 leading-relaxed">{step.description}</p>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Bottom callout */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.5 }}
          className="text-center mt-12"
        >
          <p className="text-white/60 text-sm">
            De fleste ser resultater etter <span className="text-[#D4AF37] font-semibold">2-4 uker</span> med daglig bruk
          </p>
        </motion.div>
      </div>
    </section>
  );
}
