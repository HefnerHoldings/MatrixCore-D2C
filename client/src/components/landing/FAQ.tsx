import { productConfig } from "@/lib/productConfig";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { HelpCircle } from "lucide-react";

export function FAQ() {
  return (
    <section className="py-24 bg-[#FDFCF8] border-t border-stone-200" id="faq">
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="flex flex-col md:flex-row gap-12 md:gap-24 max-w-6xl mx-auto">
          {/* Header Section */}
          <div className="md:w-1/3">
            <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Kundeservice</span>
            <h2 className="text-3xl md:text-5xl font-serif text-stone-900 mb-6">Ofte stilte spørsmål</h2>
            <p className="text-stone-600 text-lg font-light leading-relaxed mb-8">
              Lurer du på noe? Her finner du svar på de vanligste spørsmålene om Ditt Produkt.
            </p>
            
            <div className="bg-white p-6 rounded-2xl border border-stone-100 shadow-lg shadow-stone-200/50 inline-flex items-center gap-4">
              <div className="bg-[#D4AF37]/10 p-3 rounded-full text-[#D4AF37]">
                <HelpCircle size={24} />
              </div>
              <div>
                <p className="font-serif text-stone-900 font-medium">Finner du ikke svaret?</p>
                <a href="#" className="text-sm text-stone-500 hover:text-[#D4AF37] transition-colors underline">Kontakt kundeservice</a>
              </div>
            </div>
          </div>

          {/* Accordion Section */}
          <div className="md:w-2/3">
            <Accordion type="single" collapsible className="w-full">
              {productConfig.faq.map((item, idx) => (
                <AccordionItem 
                  key={idx} 
                  value={`item-${idx}`} 
                  className="border-b border-stone-200 last:border-0 data-[state=open]:bg-white/50 transition-colors duration-300"
                >
                  <AccordionTrigger className="text-left font-serif text-xl text-stone-900 hover:no-underline hover:text-[#D4AF37] py-8 transition-colors px-4 group">
                    <span className="group-hover:translate-x-1 transition-transform duration-300">{item.question}</span>
                  </AccordionTrigger>
                  <AccordionContent className="text-stone-600 pb-8 leading-relaxed text-lg font-light px-4 max-w-2xl">
                    {item.answer}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </div>
      </div>
    </section>
  );
}
