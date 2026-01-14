import { productConfig } from "@/lib/productConfig";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

export function FAQ() {
  return (
    <section className="py-24 bg-background">
      <div className="container mx-auto px-4">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-3xl md:text-4xl font-serif text-primary mb-10 text-center">Spørsmål & Svar</h2>
          
          <Accordion type="single" collapsible className="w-full space-y-4">
            {productConfig.faq.map((item, idx) => (
              <AccordionItem key={idx} value={`item-${idx}`} className="bg-card border border-primary/10 rounded-xl px-6 shadow-sm data-[state=open]:border-primary/40 transition-all duration-300 hover:border-primary/30">
                <AccordionTrigger className="text-left font-serif text-lg text-foreground hover:no-underline hover:text-primary py-6 transition-colors">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground pb-6 leading-relaxed text-base">
                  {item.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </section>
  );
}
