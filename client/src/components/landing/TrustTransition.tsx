import { Shield, Users, Clock, RotateCcw, Check, Truck, ArrowDown } from "lucide-react";
import { motion } from "framer-motion";

export function TrustTransition() {
  return (
    <section className="py-20 bg-gradient-to-b from-[#1C1C1C] to-[#151515] text-white overflow-hidden">
      <div className="container mx-auto px-4 max-w-5xl">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-12"
        >
          <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
            Begrenset tilbud
          </span>
          <h2 className="font-serif text-3xl md:text-4xl lg:text-5xl mb-4">
            Klar for en naturlig, <span className="text-[#D4AF37]">gyllen glød?</span>
          </h2>
          <p className="text-stone-400 text-lg max-w-2xl mx-auto">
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
            <div className="bg-white/5 backdrop-blur-sm rounded-2xl p-8 border border-white/10">
              <div className="flex items-baseline gap-3 mb-2">
                <span className="text-5xl font-bold text-white">179,-</span>
                <span className="text-xl text-stone-500 line-through">299,-</span>
                <span className="bg-[#D4AF37] text-black text-xs font-bold px-2 py-1 rounded">SPAR 40%</span>
              </div>
              <p className="text-stone-400 text-sm mb-6">Første pakke + 49 kr frakt = 228 kr totalt</p>
              
              <div className="space-y-3 mb-8">
                <div className="flex items-center gap-3">
                  <Check className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-stone-300">30 dagers forbruk</span>
                </div>
                <div className="flex items-center gap-3">
                  <Check className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-stone-300">21 aktive ingredienser</span>
                </div>
                <div className="flex items-center gap-3">
                  <Check className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-stone-300">Inkludert Black Carrot-ekstrakt</span>
                </div>
              </div>

              <div className="bg-[#D4AF37]/10 rounded-xl p-4 border border-[#D4AF37]/20">
                <p className="text-[#D4AF37] text-sm font-medium">
                  Etter intro: 299,-/mnd – ingen binding, avslutt når som helst
                </p>
              </div>
            </div>
          </motion.div>

          {/* Right: Guarantees & Objection Busters */}
          <motion.div 
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="space-y-4"
          >
            <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10 flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-white mb-1">14 dagers full angrerett</h4>
                <p className="text-stone-400 text-sm">Ikke fornøyd? Du får pengene tilbake – uten spørsmål.</p>
              </div>
            </div>
            
            <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10 flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-white mb-1">Ingen bindingstid</h4>
                <p className="text-stone-400 text-sm">Du har full kontroll. Si opp eller pause når du vil.</p>
              </div>
            </div>
            
            <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10 flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <Truck className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-white mb-1">Rask levering</h4>
                <p className="text-stone-400 text-sm">Sendes innen 1-2 virkedager. Leveres i postkassen.</p>
              </div>
            </div>
            
            <div className="bg-white/5 backdrop-blur-sm rounded-xl p-5 border border-white/10 flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5 text-black" />
              </div>
              <div>
                <h4 className="font-semibold text-white mb-1">EU-godkjent kvalitet</h4>
                <p className="text-stone-400 text-sm">EFSA-godkjente ingredienser. Produsert i EU.</p>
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
          <p className="text-stone-400 mb-3">Over 50 000 nordmenn har allerede valgt Royal Tan</p>
          <div className="flex items-center justify-center gap-2 text-[#D4AF37]">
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
