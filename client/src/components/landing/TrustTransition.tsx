import { Shield, Users, Clock, RotateCcw, Calendar } from "lucide-react";
import { motion } from "framer-motion";

export function TrustTransition() {
  return (
    <section className="py-20 bg-white">
      <div className="container mx-auto px-4 max-w-5xl">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-12"
        >
          <h2 className="font-serif text-3xl lg:text-4xl text-stone-900 mb-3">
            Tusenvis av nordmenn stoler på Royal Tan
          </h2>
          <p className="text-stone-500 max-w-2xl mx-auto">
            Vi har hjulpet over 50 000 kunder med å oppnå en naturlig, sunn glød – helt uten sol.
          </p>
        </motion.div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6 mb-14">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0 }}
            className="text-center bg-stone-50 rounded-xl p-6 border border-stone-100"
          >
            <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
              <Users className="w-6 h-6 text-[#D4AF37]" />
            </div>
            <div className="text-3xl font-bold text-stone-900 mb-1">50 000+</div>
            <div className="text-stone-500 text-sm">Fornøyde kunder i hele Norge</div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="text-center bg-stone-50 rounded-xl p-6 border border-stone-100"
          >
            <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
              <RotateCcw className="w-6 h-6 text-[#D4AF37]" />
            </div>
            <div className="text-lg font-bold text-stone-900 mb-1">14 dagers angrerett</div>
            <div className="text-stone-500 text-sm">Ikke fornøyd? Pengene tilbake uten spørsmål.</div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 }}
            className="text-center bg-stone-50 rounded-xl p-6 border border-stone-100"
          >
            <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
              <Calendar className="w-6 h-6 text-[#D4AF37]" />
            </div>
            <div className="text-3xl font-bold text-stone-900 mb-1">7 år</div>
            <div className="text-stone-500 text-sm">Erfaring på det norske markedet</div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.3 }}
            className="text-center bg-stone-50 rounded-xl p-6 border border-stone-100"
          >
            <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-4">
              <Shield className="w-6 h-6 text-[#D4AF37]" />
            </div>
            <div className="text-lg font-bold text-stone-900 mb-1">EU-godkjent kvalitet</div>
            <div className="text-stone-500 text-sm">Produsert i EU etter strenge kvalitetskrav og EFSA-godkjente ingredienser.</div>
          </motion.div>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.3 }}
          className="bg-gradient-to-br from-stone-900 to-stone-800 rounded-2xl p-8 md:p-10"
        >
          <h3 className="text-white font-serif text-xl md:text-2xl text-center mb-8">
            Prøv helt risikofritt
          </h3>
          <div className="grid md:grid-cols-3 gap-8">
            <div className="text-center md:text-left">
              <div className="w-12 h-12 rounded-full bg-[#D4AF37] flex items-center justify-center mx-auto md:mx-0 mb-4">
                <RotateCcw className="w-5 h-5 text-stone-900" />
              </div>
              <h4 className="font-semibold text-white mb-2">14 dagers full angrerett</h4>
              <p className="text-sm text-stone-400">Ikke fornøyd? Du får pengene tilbake – uten spørsmål eller diskusjon.</p>
            </div>
            
            <div className="text-center md:text-left">
              <div className="w-12 h-12 rounded-full bg-[#D4AF37] flex items-center justify-center mx-auto md:mx-0 mb-4">
                <Clock className="w-5 h-5 text-stone-900" />
              </div>
              <h4 className="font-semibold text-white mb-2">Ingen bindingstid</h4>
              <p className="text-sm text-stone-400">Si opp når som helst. Du har full kontroll over ditt abonnement.</p>
            </div>
            
            <div className="text-center md:text-left">
              <div className="w-12 h-12 rounded-full bg-[#D4AF37] flex items-center justify-center mx-auto md:mx-0 mb-4">
                <Shield className="w-5 h-5 text-stone-900" />
              </div>
              <h4 className="font-semibold text-white mb-2">EU-godkjent kvalitet</h4>
              <p className="text-sm text-stone-400">Produsert i EU etter strenge kvalitetskrav og EFSA-godkjente ingredienser.</p>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
