import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import routineImage from "@assets/_DSC8738_1768364342547.jpg";
import { Check, Clock, Droplets, Sun } from "lucide-react";

export function DailyRoutineCTA() {
  return (
    <section className="py-24 bg-white border-y border-stone-100">
      <div className="container mx-auto px-4">
        <div className="max-w-6xl mx-auto bg-[#FDFCF8] rounded-3xl overflow-hidden shadow-2xl shadow-stone-200/50 border border-stone-100 flex flex-col md:flex-row">
          <div className="w-full md:w-1/2 relative min-h-[500px] md:h-auto group">
            <img 
              src={routineImage} 
              alt="Daily Routine" 
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-60" />
            <div className="absolute bottom-8 left-8 right-8 text-white">
              <div className="flex items-center gap-2 mb-2">
                <Sun className="w-5 h-5 text-[#D4AF37]" />
                <span className="font-serif italic text-lg">Morning Ritual</span>
              </div>
              <p className="text-white/80 text-sm max-w-xs">Start dagen med å gi huden din det den trenger for å stråle.</p>
            </div>
          </div>
          
          <div className="w-full md:w-1/2 p-10 md:p-16 flex flex-col justify-center bg-[#FDFCF8] relative">
            <div className="absolute top-0 right-0 p-10 opacity-5 pointer-events-none">
               <Clock className="w-64 h-64 text-[#D4AF37]" />
            </div>

            <div className="inline-block px-4 py-1.5 rounded-full bg-[#D4AF37]/10 text-[#D4AF37] font-bold text-xs tracking-widest uppercase mb-6 self-start relative z-10">
              Din daglige rutine
            </div>
            
            <h2 className="text-3xl md:text-5xl font-serif text-stone-900 mb-6 relative z-10 leading-tight">
              Én til to tabletter <br/>om dagen er nok
            </h2>
            
            <p className="text-stone-600 text-lg mb-8 leading-relaxed relative z-10">
              Glem klissete selvbruning og skadelig solarium. Royal Tan er utviklet for å passe sømløst inn i din rutine.
            </p>

            <div className="space-y-4 mb-10 relative z-10">
              <div className="flex items-start gap-3">
                <div className="bg-[#D4AF37]/10 p-2 rounded-full mt-1">
                   <Droplets className="w-4 h-4 text-[#D4AF37]" />
                </div>
                <div>
                  <h4 className="font-serif text-stone-900 font-medium">Enkelt inntak</h4>
                  <p className="text-sm text-stone-500">Ta 1-2 tabletter med et glass vann.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="bg-[#D4AF37]/10 p-2 rounded-full mt-1">
                   <Check className="w-4 h-4 text-[#D4AF37]" />
                </div>
                <div>
                  <h4 className="font-serif text-stone-900 font-medium">Optimalt opptak</h4>
                  <p className="text-sm text-stone-500">Ta gjerne sammen med et måltid for best effekt.</p>
                </div>
              </div>
            </div>
            
            <BuyModal>
              <Button className="relative z-10 bg-stone-900 hover:bg-stone-800 text-white h-14 px-10 text-lg rounded-full self-start shadow-xl shadow-stone-900/20 transition-all hover:scale-105 active:scale-95">
                Start abonnement
              </Button>
            </BuyModal>
          </div>
        </div>
      </div>
    </section>
  );
}
