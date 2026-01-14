import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import lifestyleImage from "@assets/mira_11_kopi_1768377368456.jpg";
import { Trophy, ShieldCheck, ArrowRight } from "lucide-react";

export function LifestyleCTA() {
  return (
    <section className="py-24 bg-[#FDFCF8] overflow-hidden">
      <div className="container mx-auto px-4">
        <div className="flex flex-col md:flex-row items-center gap-12 md:gap-24">
          
          {/* Image Side */}
          <div className="w-full md:w-1/2 order-2 md:order-1 relative">
            <div className="absolute -left-20 -bottom-20 w-72 h-72 bg-[#D4AF37]/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -right-10 -top-10 w-64 h-64 bg-[#D4AF37]/5 rounded-full blur-3xl pointer-events-none" />
            
            <div className="relative rounded-[2.5rem] overflow-hidden shadow-2xl shadow-stone-200/50 aspect-[4/5] group border border-stone-100/50">
              <img 
                src={lifestyleImage} 
                alt="Sharing Royal Tan" 
                className="w-full h-full object-cover object-top transition-transform duration-1000 group-hover:scale-105"
              />
              
              {/* Overlay with subtle quote */}
              <div className="absolute inset-x-0 bottom-0 p-8 bg-gradient-to-t from-black/80 via-black/20 to-transparent">
                <p className="text-white/90 font-serif italic text-lg text-center leading-relaxed">
                  "Min favoritt for en sunn og naturlig glød året rundt."
                </p>
                <p className="text-[#D4AF37] text-xs font-bold tracking-widest uppercase text-center mt-3">
                  – Mira, Royal Tan ambassadør
                </p>
              </div>
            </div>

            {/* Floating Badge */}
            <div className="absolute -right-6 top-12 bg-white p-4 rounded-2xl shadow-xl shadow-stone-200 animate-in fade-in zoom-in duration-1000 delay-300 hidden md:block">
               <div className="flex items-center gap-3">
                 <div className="bg-green-100 p-2 rounded-full text-green-700">
                   <ShieldCheck size={20} />
                 </div>
                 <div>
                   <p className="text-xs text-stone-500 uppercase tracking-wide font-bold">Trygt kjøp</p>
                   <p className="text-sm font-serif text-[#1C1C1C]">100% Fornøydgaranti</p>
                 </div>
               </div>
            </div>
          </div>
          
          {/* Content Side */}
          <div className="w-full md:w-1/2 order-1 md:order-2">
            <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Bli en av oss</span>
            <h2 className="text-4xl md:text-6xl font-serif text-[#1C1C1C] mb-8 leading-[1.1]">
              Oppdag hemmeligheten bak <span className="italic text-[#D4AF37]">gløden</span>
            </h2>
            
            <p className="text-stone-600 text-lg mb-10 leading-relaxed font-light">
              Ti tusenvis av nordmenn har allerede oppdaget effekten av Royal Tan. Enten du forbereder deg til ferie, bryllup, eller bare ønsker den daglige gløden - vi er her for deg.
            </p>
            
            <div className="space-y-8 mb-12">
              <div className="flex gap-5">
                <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] shrink-0 mt-1">
                  <Trophy size={26} strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="font-serif text-2xl text-[#1C1C1C] mb-2">Best i Test 2026</h3>
                  <p className="text-stone-500 leading-relaxed font-light">Kåret til markedets beste betakaroten for dyp og varig farge av uavhengige eksperter.</p>
                </div>
              </div>
              
              <div className="flex gap-5">
                <div className="w-14 h-14 rounded-full bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] shrink-0 mt-1">
                  <ShieldCheck size={26} strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="font-serif text-2xl text-[#1C1C1C] mb-2">Risikofritt</h3>
                  <p className="text-stone-500 leading-relaxed font-light">Vi er så sikre på effekten at vi gir deg pengene tilbake om du ikke er 100% fornøyd.</p>
                </div>
              </div>
            </div>

            <BuyModal>
              <Button className="h-16 px-10 bg-[#1C1C1C] hover:bg-black text-white text-lg rounded-full shadow-2xl shadow-stone-900/20 group transition-all hover:scale-105">
                <span>Kom i gang nå</span>
                <ArrowRight className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </Button>
            </BuyModal>
          </div>
        </div>
      </div>
    </section>
  );
}
