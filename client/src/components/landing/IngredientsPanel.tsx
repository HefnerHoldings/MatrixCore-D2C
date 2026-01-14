import { productConfig } from "@/lib/productConfig";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import ingredientsImage from "@assets/_DSC8867_1768362468566.jpg";

export function IngredientsPanel() {
  return (
    <section className="py-24 bg-[#FDFCF8] relative" id="ingredients">
      <div className="container mx-auto px-4">
        <div className="max-w-5xl mx-auto">
          <div className="grid md:grid-cols-2 gap-16 items-start">
            <div>
              <h2 className="text-4xl font-serif text-stone-900 mb-6">Premium Innhold</h2>
              <p className="text-stone-600 mb-8 text-lg">
                Sammensatt av markedets reneste ingredienser for maksimal effekt på hud, hår og negler.
              </p>

              <div className="mb-8 rounded-xl overflow-hidden shadow-2xl border border-stone-200 aspect-[4/5] relative group">
                 <img 
                    src={ingredientsImage} 
                    alt="Royal Tan Tablets" 
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                 />
                 <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-8">
                    <div>
                        <p className="text-[#D4AF37] font-serif italic text-xl mb-2">"60 høykonsentrerte tabletter"</p>
                        <p className="text-white/90 text-sm">Nok til 2 måneders forbruk</p>
                    </div>
                 </div>
              </div>
              
              <Card className="overflow-hidden border border-stone-200 shadow-xl shadow-stone-200/50 bg-white">
                <Table>
                  <TableHeader className="bg-stone-100/50">
                    <TableRow className="hover:bg-transparent border-b-stone-100">
                      <TableHead className="w-[60%] font-serif text-lg text-stone-800 py-4">Aktiv Ingrediens</TableHead>
                      <TableHead className="font-serif text-lg text-stone-800 text-right py-4">Mengde</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {productConfig.activeIngredients.map((ing, idx) => (
                      <TableRow key={idx} className="hover:bg-stone-50 border-b-stone-100 transition-colors">
                        <TableCell className="font-medium text-stone-700 text-base py-4">{ing.name}</TableCell>
                        <TableCell className="text-right font-mono text-stone-600 text-sm py-4">{ing.amount}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="p-4 bg-stone-50 text-xs text-stone-500 border-t border-stone-100 font-mono">
                  * % av referanseinntak
                </div>
              </Card>
            </div>
            
            <div className="space-y-10">
              <div className="bg-white p-8 rounded-xl border border-stone-200 shadow-xl shadow-stone-200/50">
                <h3 className="text-xl font-serif text-stone-900 mb-4">Ingredienser</h3>
                <p className="text-stone-600 text-sm leading-relaxed pl-4 border-l-2 border-[#D4AF37]/40">
                  {productConfig.otherIngredients}
                </p>
              </div>
              
              <div className="bg-white p-8 rounded-xl border border-stone-200 shadow-xl shadow-stone-200/50">
                <h3 className="text-xl font-serif text-stone-900 mb-4">Allergi & Trygghet</h3>
                <p className="text-stone-600 text-sm">
                  Royal Tan er fri for gluten, laktose og sukker. Produktet er produsert under streng GMP-standard i EU.
                </p>
              </div>
              
              <div className="bg-stone-100 p-8 rounded-xl border border-stone-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-20 h-20 bg-[#D4AF37]/10 blur-2xl rounded-full -mr-10 -mt-10" />
                <h3 className="text-xl font-serif text-[#D4AF37] mb-3">Anbefalt dosering</h3>
                <p className="text-stone-800 font-medium">{productConfig.dosageText}. <span className="text-stone-500 font-normal">Svelges hel med vann, gjerne i forbindelse med et måltid for best opptak.</span></p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
