import { Shield, Users, Clock, RotateCcw } from "lucide-react";
import { motion } from "framer-motion";

export function TrustTransition() {
  return (
    <section className="py-16 bg-white">
      <div className="container mx-auto px-4 max-w-5xl">
        <div className="grid md:grid-cols-3 gap-8 mb-12">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0 }}
            className="text-center"
          >
            <div className="text-4xl font-bold text-[#D4AF37] mb-2">50 000+</div>
            <div className="text-stone-600 text-sm">Fornøyde kunder i Norge</div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="text-center"
          >
            <div className="text-4xl font-bold text-[#D4AF37] mb-2">4.8★</div>
            <div className="text-stone-600 text-sm">Gjennomsnittlig kundevurdering</div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 }}
            className="text-center"
          >
            <div className="text-4xl font-bold text-[#D4AF37] mb-2">7 år</div>
            <div className="text-stone-600 text-sm">På det norske markedet</div>
          </motion.div>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.3 }}
          className="bg-stone-50 rounded-xl p-8 border border-stone-100"
        >
          <div className="grid md:grid-cols-3 gap-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5 text-[#D4AF37]" />
              </div>
              <div>
                <h4 className="font-semibold text-stone-900 mb-1">14 dagers angrerett</h4>
                <p className="text-sm text-stone-500">Full refusjon hvis du ikke er fornøyd. Ingen spørsmål.</p>
              </div>
            </div>
            
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 text-[#D4AF37]" />
              </div>
              <div>
                <h4 className="font-semibold text-stone-900 mb-1">Ingen bindingstid</h4>
                <p className="text-sm text-stone-500">Avslutt når du vil. Du bestemmer selv.</p>
              </div>
            </div>
            
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-full bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5 text-[#D4AF37]" />
              </div>
              <div>
                <h4 className="font-semibold text-stone-900 mb-1">Kvalitetsgaranti</h4>
                <p className="text-sm text-stone-500">Produsert i EU etter strenge standarder.</p>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
