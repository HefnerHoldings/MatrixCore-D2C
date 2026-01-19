import { motion } from "framer-motion";
import tanImage from "@assets/generated_images/golden_tanned_skin_close_up.png";
import { ArrowRight } from "lucide-react";
import { Link } from "wouter";

export function FeatureSpotlight() {
  return (
    <section className="bg-white overflow-hidden pt-16 md:pt-24" id="benefits">
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="grid md:grid-cols-2 min-h-[600px]">
          {/* Text Content - Left */}
          <motion.div 
            initial={{ opacity: 0, x: -50 }}
            whileInView={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-2 md:order-1 flex flex-col justify-center p-8 md:p-20 bg-[#FDFCF8]"
          >
            <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-6 block">Opplev forskjellen</span>
            <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-6 leading-tight">
              Royal Tan er ikke bare betakaroten.
            </h2>
            <p className="text-stone-600 text-lg font-light leading-relaxed mb-8">
              Det er en komplett skjønnhetsprodukt designet for perfeksjon. Den unike formuleringen er designet for å gi en dypere og mer varig glød.
            </p>
            
            <Link href="/teknologi" className="flex items-center gap-2 text-[#1C1C1C] font-medium group cursor-pointer w-fit">
              <span className="uppercase tracking-widest text-xs border-b border-[#D4AF37] pb-1 group-hover:border-[#1C1C1C] transition-colors">Les mer om teknologien</span>
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </Link>
          </motion.div>

          {/* Image Content - Right */}
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-1 md:order-2 relative h-full min-h-[400px]"
          >
            <img 
              src={tanImage} 
              alt="Deep and Golden Tan" 
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-black/10 mix-blend-multiply" />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
