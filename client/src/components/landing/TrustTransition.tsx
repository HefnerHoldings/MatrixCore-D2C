import { Shield, Users, Clock, RotateCcw, Check, Truck, ArrowDown } from "lucide-react";
import { motion } from "framer-motion";

export function TrustTransition() {
  return (
    <section className="py-20 bg-gradient-to-b from-stone-100 to-white overflow-hidden">
      <div className="container mx-auto px-4 max-w-5xl">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-12"
        >
          <span className="inline-block bg-[#D4AF37]/10 text-[#B8962E] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6 border border-[#D4AF37]/20">
            Begrenset tilbud
          </span>
          <h2 className="font-serif text-3xl md:text-4xl lg:text-5xl text-stone-900 mb-4">
            Klar for en naturlig, <span className="text-[#B8962E]">gyllen glød?</span>
          </h2>
          <p className="text-stone-500 text-lg max-w-2xl mx-auto">
            Start i dag og se resultater innen 3-6 uker. Ingen sol eller solarium nødvendig.
          </p>
        </motion.div>

        <div className="grid lg:grid-cols-2 gap-10 items-start">
          {/* Left: Pricing & Value */}
          <motion.div 
            initial={{ opacity: 0, x: -30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
          >
            <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-lg">
              <div className="flex items-baseline gap-3 mb-2">
                <span className="text-5xl font-bold text-stone-900">179,-</span>
                <span className="text-xl text-stone-400 line-through">299,-</span>
                <span className="bg-[#D4AF37] text-black text-xs font-bold px-2 py-1 rounded">SPAR 40%</span>
              </div>
              <p className="text-stone-500 text-sm mb-6">Første pakke + 49 kr frakt = 228 kr totalt</p>
              
              <div className="space-y-3 mb-8">
                <div className="flex items-center gap-3">
                  <Check className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-stone-700">30 dagers forbruk</span>
                </div>
                <div className="flex items-center gap-3">
                  <Check className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-stone-700">21 aktive ingredienser</span>
                </div>
                <div className="flex items-center gap-3">
                  <Check className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-stone-700">Inkludert Black Carrot-ekstrakt</span>
                </div>
              </div>

              <div className="bg-stone-50 rounded-xl p-4 border border-stone-200">
                <p className="text-stone-600 text-sm">
                  Etter velkomsttilbud: ordinærpris 299,- for 30 dagers forbruk – <span className="font-medium text-stone-900">ingen binding, avslutt når som helst</span>
                </p>
              </div>
            </div>
          </motion.div>

          {/* Right: Guarantees & Objection Busters - Hidden on mobile */}
          <motion.div 
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="space-y-4 hidden lg:block"
          >
            <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-stone-900 mb-1">14 dagers full angrerett</h4>
                <p className="text-stone-500 text-sm">Om du angrerer kan du kansellere kjøpet og få pengene tilbake innen 14 dager fra du mottok første pakke – uten spørsmål.</p>
              </div>
            </div>
            
            <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-stone-900 mb-1">Ingen bindingstid</h4>
                <p className="text-stone-500 text-sm">Du har full kontroll. Si opp eller pause etter avtale.
</p>
              </div>
            </div>
            
            <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <Truck className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-stone-900 mb-1">Rask levering</h4>
                <p className="text-stone-500 text-sm">Sendes innen 1-2 virkedager. Leveres i postkassen.</p>
              </div>
            </div>
            
            <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-stone-900 mb-1">EU-godkjent kvalitet</h4>
                <p className="text-stone-500 text-sm">EFSA-godkjente ingredienser. Utviklet i Norge for norske forhold og behov.</p>
              </div>
            </div>
          </motion.div>
        </div>

        {/* CTA Cue */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mt-14"
        >
          <p className="mb-3 font-bold text-[#222429] text-[22px]">Over 50 000 nordmenn har allerede valgt Ditt Produkt</p>
          <div className="flex items-center justify-center gap-2 text-[#B8962E]">
            <span className="font-medium">Fyll inn mobilnummeret ditt under for å bestille</span>
            <motion.div
              animate={{ y: [0, 5, 0] }}
              transition={{ repeat: Infinity, duration: 1.5 }}
            >
              <ArrowDown className="w-5 h-5" />
            </motion.div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
