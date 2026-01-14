import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import routineImage from "@assets/_DSC8738_1768364342547.jpg";

export function DailyRoutineCTA() {
  return (
    <section className="py-24 bg-white border-y border-stone-100">
      <div className="container mx-auto px-4">
        <div className="max-w-6xl mx-auto bg-[#FDFCF8] rounded-3xl overflow-hidden shadow-2xl shadow-stone-200/50 border border-stone-100 flex flex-col md:flex-row">
          <div className="w-full md:w-1/2 relative h-[400px] md:h-auto">
            <img 
              src={routineImage} 
              alt="Daily Routine" 
              className="absolute inset-0 w-full h-full object-cover"
            />
          </div>
          
          <div className="w-full md:w-1/2 p-10 md:p-16 flex flex-col justify-center">
            <div className="inline-block px-4 py-1.5 rounded-full bg-[#D4AF37]/10 text-[#D4AF37] font-bold text-xs tracking-widest uppercase mb-6 self-start">
              Din daglige rutine
            </div>
            
            <h2 className="text-3xl md:text-4xl font-serif text-stone-900 mb-6">
              Én tablett om dagen er nok
            </h2>
            
            <p className="text-stone-600 text-lg mb-8 leading-relaxed">Glem klissete selvbruning og skadelig solarium. Royal Tan er utviklet for å passe sømløst inn i din rutine. Ta én til to tabletter med et glass vann, og la ingrediensene jobbe innenfra. Om du til vanlig kan bli uvell av kosttilskudd, ta tablettene rett etter mat. </p>
            
            <BuyModal>
              <Button className="bg-stone-900 hover:bg-stone-800 text-white h-12 px-8 rounded-full self-start shadow-lg shadow-stone-900/20">
                Start abonnement
              </Button>
            </BuyModal>
          </div>
        </div>
      </div>
    </section>
  );
}
