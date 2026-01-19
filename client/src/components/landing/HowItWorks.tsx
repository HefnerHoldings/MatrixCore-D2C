import { productConfig } from "@/lib/productConfig";
import { motion } from "framer-motion";
import beachBg from "@assets/generated_images/happy_attractive_couple_sunbathing_on_a_luxury_beach.png";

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
      
      {/* Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/70 to-black/90 z-10" />

      <div className="container mx-auto px-4 max-w-7xl relative z-20">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center max-w-2xl mx-auto mb-16"
        >
          <h2 className="text-3xl md:text-5xl font-serif text-white mb-4">
            Slik fungerer Royal Tan
          </h2>
          <p className="text-white/70 text-lg">
            Ta 2 kapsler daglig og se resultater innen få uker
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto">
          {productConfig.howItWorks.map((step, idx) => (
            <motion.div 
              key={idx}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.1 }}
              className="text-center"
            >
              {/* Step number */}
              <div className="w-16 h-16 rounded-full bg-[#D4AF37] flex items-center justify-center mx-auto mb-5 shadow-lg shadow-[#D4AF37]/30">
                <span className="text-2xl font-bold text-black">{step.step}</span>
              </div>
              
              {/* Content */}
              <h3 className="text-xl font-semibold text-white mb-3">{step.title}</h3>
              <p className="text-white/70 leading-relaxed">{step.description}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
