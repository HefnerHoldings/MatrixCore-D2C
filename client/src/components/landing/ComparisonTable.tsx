import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Check, X, Sparkles, Droplets, Heart, FlaskConical, Palette, Award, Shield, Gem, Layers } from "lucide-react";
import { motion } from "framer-motion";

const comparisonData = [
  { label: "Betakaroten", royal: "20 mg (høy styrke)", standard: "7-12 mg (lav til moderat)", icon: Sparkles },
  { label: "Kollagen for hudens struktur", royal: true, standard: false, icon: Droplets },
  { label: "Biotin for hår & negler", royal: true, standard: false, icon: Heart },
  { label: "Kobber - normal pigmentering", royal: true, standard: "- (fåtall)", icon: Palette },
  { label: "Piperin for økt opptak", royal: true, standard: false, icon: Award },
  { label: "Vitamin C/E antioksidant", royal: true, standard: "- (fåtall)", icon: Shield },
  { label: "Mineralstøtte for hud/hår/negler", royal: true, standard: "- (fåtall)", icon: Gem },
  { label: "Aktive virkestoffer", royal: "21", standard: "3-6", icon: FlaskConical },
  { label: "Utviklet som hel skjønnhetsblend", royal: true, standard: false, icon: Layers },
];

export function ComparisonTable() {
  return (
    <section className="py-20 md:py-28 relative overflow-hidden bg-gradient-to-b from-white to-[#FDFCF8]" id="comparison">
      <div className="container mx-auto px-0 md:px-4 max-w-7xl relative z-10">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-14"
        >
          <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Sammenligning</span>
          <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-5">Hvorfor velge Ditt Produkt?</h2>
          <p className="text-stone-500 text-lg max-w-xl mx-auto">Se hva som skiller oss fra vanlige betakarotentilskudd.</p>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.1 }}
          className="max-w-4xl mx-auto px-0"
        >
          <div className="bg-white rounded-none md:rounded-2xl shadow-xl border-y md:border border-stone-100 overflow-hidden">
            {/* Header */}
            <div className="grid grid-cols-12 bg-[#1C1C1C]">
              <div className="col-span-6 md:col-span-5 p-5 md:p-6">
                <span className="text-stone-400 text-sm font-medium">Egenskap</span>
              </div>
              <div className="col-span-3 md:col-span-4 p-5 md:p-6 text-center" style={{ boxShadow: 'inset 1px 0 0 rgba(212,175,55,0.12), inset -1px 0 0 rgba(212,175,55,0.12)' }}>
                <div className="flex flex-col items-center">
                  <span className="inline-flex items-center px-2.5 py-1 mb-2 rounded-full text-[9px] uppercase tracking-widest" style={{ border: '1px solid rgba(212,175,55,0.35)', color: '#D4AF37' }}>⭐ Mest komplette formel</span>
                  <span className="text-white font-serif text-lg md:text-xl font-bold">Ditt Produkt</span>
                </div>
              </div>
              <div className="col-span-3 p-5 md:p-6 text-center">
                <span className="text-stone-500 text-sm">Andre</span>
              </div>
            </div>

            {/* Rows */}
            <div className="divide-y divide-stone-100">
              {comparisonData.map((row, idx) => (
                <motion.div 
                  key={idx}
                  initial={{ opacity: 0, x: -10 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: idx * 0.05 }}
                  className="grid grid-cols-12 group hover:bg-stone-50/50 transition-colors"
                >
                  <div className="col-span-6 md:col-span-5 p-5 md:p-6 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                      <row.icon className="w-4 h-4 text-[#D4AF37]" />
                    </div>
                    <span className="text-stone-700 font-medium text-sm md:text-base">{row.label}</span>
                  </div>
                  
                  <div className="col-span-3 md:col-span-4 p-5 md:p-6 flex items-center justify-center" style={{ boxShadow: 'inset 1px 0 0 rgba(212,175,55,0.12), inset -1px 0 0 rgba(212,175,55,0.12)' }}>
                    {typeof row.royal === 'boolean' ? (
                      <Check className="w-6 h-6 text-[#D4AF37] stroke-[3]" />
                    ) : (
                      <span className="text-[#1C1C1C] font-bold md:text-base text-center text-[16px]">{row.royal}</span>
                    )}
                  </div>
                  
                  <div className="col-span-3 p-5 md:p-6 flex items-center justify-center">
                    {typeof row.standard === 'boolean' ? (
                      row.standard ? (
                        <Check className="w-5 h-5 text-stone-400" />
                      ) : (
                        <X className="w-5 h-5 text-stone-300" />
                      )
                    ) : (
                      <span className="text-stone-400 text-sm text-center">{row.standard}</span>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>

            {/* Bottom CTA row */}
            <div className="grid grid-cols-12 bg-gradient-to-r from-[#1C1C1C] to-[#2A2A2A]">
              <div className="col-span-6 md:col-span-5 p-5 md:p-6">
                <span className="text-stone-400 text-sm">Vår anbefaling</span>
              </div>
              <div className="col-span-3 md:col-span-4 p-5 md:p-6 flex items-center justify-center" style={{ boxShadow: 'inset 1px 0 0 rgba(212,175,55,0.12), inset -1px 0 0 rgba(212,175,55,0.12)' }}>
                <div className="flex items-center gap-2">
                  <Award className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-white font-bold text-sm md:text-base">Best i test</span>
                </div>
              </div>
              <div className="col-span-3 p-5 md:p-6 flex items-center justify-center">
                <span className="text-stone-500 text-sm">—</span>
              </div>
            </div>
          </div>
        </motion.div>
        
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.2 }}
          className="text-center mt-10"
        >
          <a 
            href="https://royaltan.no" 
            className="inline-flex items-center gap-2 text-[#D4AF37] font-semibold hover:underline"
          >
            Bestill betakaroten direkte fra produsenten →
          </a>
        </motion.div>
      </div>
    </section>
  );
}
