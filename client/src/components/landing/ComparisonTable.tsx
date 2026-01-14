import { productConfig } from "@/lib/productConfig";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Check, X, ShieldCheck, Zap, Leaf } from "lucide-react";
import { motion } from "framer-motion";

export function ComparisonTable() {
  return (
    <section className="py-24 relative overflow-hidden bg-[#FDFCF8]" id="comparison">
      {/* Decor elements */}
      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-[#D4AF37]/20 to-transparent" />
      <div className="absolute -left-64 top-1/2 w-96 h-96 bg-[#D4AF37]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -right-64 bottom-0 w-96 h-96 bg-[#D4AF37]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center mb-16">
          <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Et første klasse valg til fornuftig pris</span>
          <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-6">Derfor vinner Royal Tan</h2>
          <p className="text-stone-600 text-lg max-w-2xl mx-auto font-light leading-relaxed">Vi har sammenlignet Royal Tan med markedets populære betakarotenprodukter. Forskjellen er ikke bare synlig – den er vitenskapelig.</p>
        </div>

        <div className="max-w-5xl mx-auto">
          <div className="max-w-5xl mx-auto">
            {/* Card wrapper for the whole table to make it solid */}
            <div className="bg-white shadow-2xl border border-stone-200 relative rounded-xl overflow-hidden">
              
              {/* Highlight column background */}
              <div className="absolute top-0 bottom-0 left-[35%] w-[35%] bg-[#F9F7F0] border-x border-[#D4AF37]/10 pointer-events-none z-0" />

              <Table className="relative z-10 border-collapse">
                <TableHeader>
                  <TableRow className="bg-[#1C1C1C] hover:bg-[#1C1C1C] border-none">
                    <TableHead className="w-[35%] text-[#D4AF37] font-serif text-xl pl-8 py-8 border-none">Egenskaper</TableHead>
                    <TableHead className="w-[35%] text-center py-8 border-none bg-[#2A2A2A] relative overflow-hidden">
                       <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent opacity-50" />
                       <div className="flex flex-col items-center gap-1 relative z-10">
                         <div className="flex items-center gap-2 justify-center">
                           <span className="text-2xl font-serif text-white font-bold">Royal Tan</span>
                           <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
                         </div>
                         <span className="text-[#D4AF37] text-[10px] font-bold uppercase tracking-wider">Best i Test 2026</span>
                      </div>
                    </TableHead>
                    <TableHead className="w-[30%] text-center text-stone-400 font-serif text-xl py-8 border-none">Standard</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[
                    { label: "Betakaroten kilde", royal: "Naturlig & Potent", standard: "Ofte syntetisk", highlight: true },
                    { label: "Tilsatt Biotin (Hår)", royal: true, standard: false },
                    { label: "Tilsatt Sink (Hud)", royal: true, standard: false },
                    { label: "Deep & Golden Tan™ effekt", royal: true, standard: false, icon: Zap },
                    { label: "Vegansk & Cruelty Free", royal: true, standard: "Varierende", icon: Leaf },
                    { label: "Opptak i kroppen", royal: "Høy biotilgjengelighet", standard: "Lav/Middels" },
                    { label: "Terningkast", royal: "6", standard: "3-4", isRating: true },
                  ].map((row, idx) => (
                    <TableRow 
                      key={idx} 
                      className="border-b border-stone-100 hover:bg-stone-50 transition-colors duration-200 group"
                    >
                      <TableCell className="font-medium text-stone-700 text-lg pl-8 py-6 border-r border-stone-100">
                        <div className="flex items-center gap-3">
                          {row.icon && <row.icon className="w-5 h-5 text-[#D4AF37]" />}
                          {row.label}
                        </div>
                      </TableCell>
                      
                      {/* Royal Tan Column */}
                      <TableCell className="text-center py-6 bg-[#D4AF37]/5 border-x border-[#D4AF37]/10 group-hover:bg-[#D4AF37]/10 transition-colors">
                        {typeof row.royal === 'boolean' ? (
                          <div className="flex justify-center">
                            <div className="w-8 h-8 rounded-full bg-[#1C1C1C] flex items-center justify-center shadow-md transform group-hover:scale-110 transition-transform duration-300">
                              <Check className="w-5 h-5 text-[#D4AF37]" />
                            </div>
                          </div>
                        ) : (
                          <span className={`font-bold ${row.isRating ? "text-4xl text-[#1C1C1C] font-serif" : "text-[#1C1C1C] text-lg"}`}>
                            {row.royal}
                          </span>
                        )}
                      </TableCell>
                      
                      {/* Standard Column */}
                      <TableCell className="text-center py-6 border-l border-stone-100">
                        {typeof row.standard === 'boolean' ? (
                          row.standard ? (
                            <Check className="mx-auto w-6 h-6 text-stone-400" />
                          ) : (
                            <X className="mx-auto w-6 h-6 text-red-300/70" />
                          )
                        ) : (
                          <span className="text-stone-400 font-light text-lg">{row.standard}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
        </div>
        </div>
      </div>
    </section>
  );
}
