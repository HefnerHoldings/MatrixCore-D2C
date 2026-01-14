import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import lifestyleImage from "@assets/_DSC4688_1768364192863.jpg";
import { Trophy, ShieldCheck } from "lucide-react";

export function LifestyleCTA() {
  return (
    <section className="py-24 bg-[#FDFCF8]">
      <div className="container mx-auto px-4">
        <div className="flex flex-col md:flex-row items-center gap-12 md:gap-20">
          <div className="w-full md:w-1/2 order-2 md:order-1">
            <div className="relative rounded-2xl overflow-hidden shadow-2xl aspect-[4/5] md:aspect-square group">
              <img 
                src={lifestyleImage} 
                alt="Sharing Royal Tan" 
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
            </div>
          </div>
          
          <div className="w-full md:w-1/2 order-1 md:order-2">
            <h2 className="text-3xl md:text-5xl font-serif text-stone-900 mb-6">Oppdag hemmeligheten, prøv i dag!</h2>
            <p className="text-stone-600 text-lg mb-8 leading-relaxed">
              Ti tusenvis av nordmenn har allerede oppdaget effekten av Royal Tan. Enten du forbereder deg til ferie, bryllup, eller bare ønsker den daglige gløden - vi er her for deg.
            </p>
            
            <div className="space-y-6">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-full bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] shrink-0">
                  <Trophy size={20} />
                </div>
                <div>
                  <h3 className="font-serif text-xl text-stone-900 mb-1">Best i Test 2026</h3>
                  <p className="text-stone-500">Kåret til markedets beste betakaroten for dyp og varig farge.</p>
                </div>
              </div>
              
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-full bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] shrink-0">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <h3 className="font-serif text-xl text-stone-900 mb-1">Prøv helt risikofritt</h3>
                  <p className="text-stone-500">Vi gir deg pengene tilbake om du ikke er 100% fornøyd med resultatet.</p>
                </div>
              </div>
            </div>

            <div className="mt-10">
              <BuyModal>
                <Button variant="outline" size="lg" className="border-stone-300 text-stone-700 hover:bg-stone-50 hover:text-stone-900 h-14 px-8 text-lg rounded-full border-2">
                  Kom i gang nå
                </Button>
              </BuyModal>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
