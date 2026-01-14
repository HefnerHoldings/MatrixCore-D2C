import { productConfig } from "@/lib/productConfig";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Check, X } from "lucide-react";
import sandBg from "@assets/_DSC8700_1768362384400.jpg";

export function ComparisonTable() {
  return (
    <section className="py-24 relative overflow-hidden bg-[#FDFCF8]" id="comparison">
      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-5xl font-serif text-stone-900 mb-6">Derfor vinner Royal Tan</h2>
          <p className="text-stone-600 text-lg max-w-2xl mx-auto">
            Vi har sammenlignet Royal Tan med markedets standard betakaroten. Forskjellen er tydelig.
          </p>
        </div>

        <div className="max-w-4xl mx-auto overflow-hidden rounded-2xl border border-stone-200 shadow-xl shadow-stone-200/50 bg-white">
          <Table>
            <TableHeader className="bg-stone-50">
              <TableRow className="border-b-stone-200 hover:bg-transparent">
                <TableHead className="w-[40%] text-stone-900 font-serif text-xl pl-8 py-6">Egenskaper</TableHead>
                <TableHead className="text-center text-[#D4AF37] font-bold text-xl bg-[#D4AF37]/5 border-x border-[#D4AF37]/10 py-6">Royal Tan</TableHead>
                <TableHead className="text-center text-stone-500 font-serif text-xl py-6">Standard</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="border-b-stone-100 hover:bg-stone-50/50 transition-colors">
                <TableCell className="font-medium text-stone-700 text-lg pl-8 py-5">Betakaroten kilde</TableCell>
                <TableCell className="text-center bg-[#D4AF37]/5 border-x border-[#D4AF37]/10 font-bold text-[#D4AF37] text-lg py-5">Naturlig & Potent</TableCell>
                <TableCell className="text-center text-stone-500 py-5">Ofte syntetisk</TableCell>
              </TableRow>
              <TableRow className="border-b-stone-100 hover:bg-stone-50/50 transition-colors">
                <TableCell className="font-medium text-stone-700 text-lg pl-8 py-5">Tilsatt Biotin (Hår)</TableCell>
                <TableCell className="text-center bg-[#D4AF37]/5 border-x border-[#D4AF37]/10 text-[#D4AF37] py-5"><Check className="mx-auto w-6 h-6" /></TableCell>
                <TableCell className="text-center text-stone-400 py-5"><X className="mx-auto w-6 h-6 opacity-50" /></TableCell>
              </TableRow>
              <TableRow className="border-b-stone-100 hover:bg-stone-50/50 transition-colors">
                <TableCell className="font-medium text-stone-700 text-lg pl-8 py-5">Tilsatt Sink (Hud)</TableCell>
                <TableCell className="text-center bg-[#D4AF37]/5 border-x border-[#D4AF37]/10 text-[#D4AF37] py-5"><Check className="mx-auto w-6 h-6" /></TableCell>
                <TableCell className="text-center text-stone-400 py-5"><X className="mx-auto w-6 h-6 opacity-50" /></TableCell>
              </TableRow>
              <TableRow className="border-b-stone-100 hover:bg-stone-50/50 transition-colors">
                <TableCell className="font-medium text-stone-700 text-lg pl-8 py-5">Deep & Golden Tan™ effekt</TableCell>
                <TableCell className="text-center bg-[#D4AF37]/5 border-x border-[#D4AF37]/10 text-[#D4AF37] py-5"><Check className="mx-auto w-6 h-6" /></TableCell>
                <TableCell className="text-center text-stone-500 py-5">Varierende</TableCell>
              </TableRow>
              <TableRow className="hover:bg-transparent border-none">
                <TableCell className="font-medium text-stone-900 text-xl pl-8 py-6">Terningkast</TableCell>
                <TableCell className="text-center bg-[#D4AF37]/5 border-x border-[#D4AF37]/10 font-bold text-2xl text-[#D4AF37] py-6">6</TableCell>
                <TableCell className="text-center text-stone-400 font-medium text-xl py-6">3-4</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </div>
    </section>
  );
}
