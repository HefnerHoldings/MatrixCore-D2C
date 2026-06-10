import { Button } from "@/components/ui/button";
import routineImage from "@assets/_DSC8738_1768364342547.jpg";
import { Check, Clock, Droplets, Sun, ArrowRight } from "lucide-react";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { motion } from "framer-motion";

export function DailyRoutineCTA() {
  const scrollToOrderForm = () => {
    const orderForm = document.getElementById('order-form');
    if (orderForm) {
      orderForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="bg-white overflow-hidden pb-24">
      <div className="container mx-auto px-4 pt-[50px] pb-[50px]">
        <div className="grid md:grid-cols-2 min-h-[600px]">
          {/* Image Content - Left */}
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-1 relative h-full min-h-[500px]"
          >
            <img 
              src={routineImage} 
              alt="Daily Routine" 
              loading="lazy"
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-black/10 mix-blend-multiply" />
            <div className="absolute bottom-12 left-12 text-white z-10">
              <div className="flex items-center gap-2 mb-3">
                <Sun className="w-5 h-5 text-[#D4AF37]" />
                <span className="font-serif italic text-xl">Morning Ritual</span>
              </div>
              <p className="text-white/90 text-sm max-w-xs leading-relaxed">Start dagen med å gi huden din det den trenger for å stråle.</p>
            </div>
          </motion.div>
          
          {/* Text Content - Right */}
          <motion.div 
            initial={{ opacity: 0, x: 50 }}
            whileInView={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-2 p-10 md:p-20 flex flex-col justify-center bg-[#FDFCF8] relative"
          >
            <div className="absolute top-10 right-10 opacity-[0.03] pointer-events-none">
               <Clock className="w-48 h-48" />
            </div>

            <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-6 block">Din daglige rutine</span>
            
            <h2 className="text-3xl md:text-5xl font-serif text-stone-900 mb-6 leading-tight">
              To tabletter daglig<br/>med mat
            </h2>
            
            <p className="text-stone-600 text-lg font-light leading-relaxed mb-10 max-w-md">
              Glem klissete selvbruning og skadelig solarium. Ditt Produkt er utviklet for å passe sømløst inn i din rutine.
            </p>

            <div className="space-y-6 mb-12 relative z-10">
              <div className="flex items-start gap-4">
                <div className="bg-[#D4AF37]/10 p-2.5 rounded-full mt-1 shrink-0">
                   <Droplets className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <div>
                  <h4 className="font-serif text-stone-900 font-medium text-lg mb-1">Enkelt inntak</h4>
                  <p className="text-sm text-stone-500 font-light">Ta 2 tabletter daglig med mat.</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <div className="bg-[#D4AF37]/10 p-2.5 rounded-full mt-1 shrink-0">
                   <Check className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <div>
                  <h4 className="font-serif text-stone-900 font-medium text-lg mb-1">Optimalt opptak</h4>
                  <p className="text-sm text-stone-500 font-light">Ta gjerne sammen med et måltid for best effekt.</p>
                </div>
              </div>
            </div>
            
            <button 
              onClick={() => { trackCTA('daily_routine_cta'); scrollToOrderForm(); }}
              className="flex items-center gap-2 text-[#1C1C1C] font-medium group cursor-pointer w-fit"
              data-testid="button-routine-cta"
            >
              <span className="uppercase tracking-widest text-xs border-b border-[#D4AF37] pb-1 group-hover:border-[#1C1C1C] transition-colors">Start abonnement</span>
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
