import { motion } from "framer-motion";
import tanImage from "@assets/generated_images/golden_tanned_skin_close_up.png";

export function FeatureSpotlight() {
  return (
    <section className="py-24 bg-white overflow-hidden" id="benefits">
      <div className="container mx-auto px-4">
        <div className="grid md:grid-cols-2 gap-16 items-center">
          <motion.div 
            initial={{ opacity: 0, x: -50 }}
            whileInView={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-2 md:order-1"
          >
            <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Opplev forskjellen</span>
            <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-6">
              Royal Tan er ikke bare betakaroten.
            </h2>
            <p className="text-stone-600 text-lg font-light leading-relaxed mb-8">
              Det er en komplett skjønnhetsprodukt designet for perfeksjon.
            </p>

            <div className="bg-[#FDFCF8] border border-stone-100 p-8 rounded-2xl shadow-lg relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-32 h-32 bg-[#D4AF37]/5 rounded-full -mr-16 -mt-16 blur-3xl group-hover:bg-[#D4AF37]/10 transition-colors" />
              
              <h3 className="text-2xl font-serif text-[#1C1C1C] mb-4">Deep & Golden Tan</h3>
              <p className="text-stone-600 leading-relaxed font-light">
                Den unike formuleringen i Royal Tan er designet for å gi en dypere og mer varig glød enn tradisjonelle betakaroten-tilskudd.
              </p>
            </div>
          </motion.div>

          <motion.div 
            initial={{ opacity: 0, scale: 0.9 }}
            whileInView={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-1 md:order-2 relative"
          >
            <div className="aspect-[4/5] rounded-2xl overflow-hidden shadow-2xl relative">
              <img 
                src={tanImage} 
                alt="Deep and Golden Tan" 
                className="w-full h-full object-cover hover:scale-105 transition-transform duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent" />
            </div>
            
            {/* Decorative element */}
            <div className="absolute -bottom-10 -right-10 w-64 h-64 bg-[#D4AF37]/10 rounded-full blur-3xl -z-10" />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
