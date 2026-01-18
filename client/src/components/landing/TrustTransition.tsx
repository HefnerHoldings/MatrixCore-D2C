import { Shield, Users, Clock, RotateCcw, Check } from "lucide-react";
import { motion } from "framer-motion";

export function TrustTransition() {
  return (
    <section className="py-20 bg-gradient-to-b from-stone-100 to-white">
      <div className="container mx-auto px-4 max-w-6xl">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-14"
        >
          <h2 className="font-serif text-3xl lg:text-4xl text-stone-900 mb-3">
            Hvorfor velge Royal Tan?
          </h2>
          <p className="text-stone-500 max-w-xl mx-auto">
            Trygt, enkelt og effektivt – med full garanti
          </p>
        </motion.div>

        <div className="grid md:grid-cols-2 gap-6 max-w-4xl mx-auto">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0 }}
            className="flex items-start gap-5 bg-white rounded-2xl p-6 shadow-sm border border-stone-100"
          >
            <div className="w-12 h-12 rounded-xl bg-[#D4AF37] flex items-center justify-center shrink-0">
              <Users className="w-6 h-6 text-black" />
            </div>
            <div>
              <h3 className="font-semibold text-stone-900 text-lg mb-1">50 000+ fornøyde kunder</h3>
              <p className="text-stone-500 text-sm">Norges mest populære betakaroten-tilskudd med tusenvis av fornøyde brukere.</p>
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="flex items-start gap-5 bg-white rounded-2xl p-6 shadow-sm border border-stone-100"
          >
            <div className="w-12 h-12 rounded-xl bg-[#D4AF37] flex items-center justify-center shrink-0">
              <RotateCcw className="w-6 h-6 text-black" />
            </div>
            <div>
              <h3 className="font-semibold text-stone-900 text-lg mb-1">14 dagers full angrerett</h3>
              <p className="text-stone-500 text-sm">Ikke fornøyd? Du får pengene tilbake – uten spørsmål eller diskusjon.</p>
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 }}
            className="flex items-start gap-5 bg-white rounded-2xl p-6 shadow-sm border border-stone-100"
          >
            <div className="w-12 h-12 rounded-xl bg-[#D4AF37] flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6 text-black" />
            </div>
            <div>
              <h3 className="font-semibold text-stone-900 text-lg mb-1">Ingen bindingstid</h3>
              <p className="text-stone-500 text-sm">Si opp når som helst. Du har full kontroll over ditt abonnement.</p>
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.3 }}
            className="flex items-start gap-5 bg-white rounded-2xl p-6 shadow-sm border border-stone-100"
          >
            <div className="w-12 h-12 rounded-xl bg-[#D4AF37] flex items-center justify-center shrink-0">
              <Shield className="w-6 h-6 text-black" />
            </div>
            <div>
              <h3 className="font-semibold text-stone-900 text-lg mb-1">EU-godkjent kvalitet</h3>
              <p className="text-stone-500 text-sm">Produsert i EU etter strenge kvalitetskrav med EFSA-godkjente ingredienser.</p>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
