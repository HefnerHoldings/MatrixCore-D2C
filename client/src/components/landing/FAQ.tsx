import { productConfig } from "@/lib/productConfig";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

export function FAQ() {
  return (
    <section className="py-20 bg-secondary/30">
      <div className="container mx-auto px-4">
        <div className="max-w-2xl mx-auto">
          <h2 className="text-3xl font-serif text-foreground mb-8 text-center">Ofte stilte spørsmål</h2>
          
          <Accordion type="single" collapsible className="w-full space-y-4">
            {productConfig.faq.map((item, idx) => (
              <AccordionItem key={idx} value={`item-${idx}`} className="bg-background border border-border/50 rounded-lg px-4 shadow-sm data-[state=open]:border-primary/30 transition-all">
                <AccordionTrigger className="text-left font-medium text-foreground hover:no-underline py-4">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground pb-4 leading-relaxed">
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
