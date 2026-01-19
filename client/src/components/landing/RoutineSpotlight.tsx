import { motion } from "framer-motion";
import routineImage from "@assets/_DSC8738_1768364342547.jpg";
import { ArrowRight, Droplets, Check } from "lucide-react";

export function RoutineSpotlight() {
  const scrollToOrderForm = () => {
    const orderForm = document.getElementById('order-form');
    if (orderForm) {
      orderForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <section className="bg-white overflow-hidden">
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="grid md:grid-cols-2 min-h-[600px]">
          {/* Text Content - Left */}
          <motion.div 
            initial={{ opacity: 0, x: -50 }}
            whileInView={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-2 md:order-1 flex flex-col justify-center p-8 md:p-20 bg-[#FDFCF8]"
          >
            <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-6 block">Din daglige rutine</span>
            
            <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] mb-6 leading-tight">
              Én til to tabletter<br/>om dagen er nok
            </h2>
            
            <p className="text-stone-600 text-lg font-light leading-relaxed mb-10 max-w-md">
              Glem klissete selvbruning og skadelig solarium. Royal Tan er utviklet for å passe sømløst inn i din rutine.
            </p>

            <div className="space-y-6 mb-12">
              <div className="flex items-start gap-4">
                <div className="bg-[#D4AF37]/10 p-2.5 rounded-full mt-1 shrink-0">
                   <Droplets className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <div>
                  <h4 className="font-serif text-stone-900 font-medium text-lg mb-1">Enkelt inntak</h4>
                  <p className="text-sm text-stone-500 font-light">Ta 1-2 tabletter med et glass vann.</p>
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
              onClick={scrollToOrderForm}
              className="flex items-center gap-2 text-[#1C1C1C] font-medium group cursor-pointer w-fit"
              data-testid="button-spotlight-cta"
            >
              <span className="uppercase tracking-widest text-xs border-b border-[#D4AF37] pb-1 group-hover:border-[#1C1C1C] transition-colors">Start abonnement</span>
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
          </motion.div>

          {/* Image Content - Right */}
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8 }}
            viewport={{ once: true }}
            className="order-1 md:order-2 relative h-full min-h-[400px]"
          >
            <img 
              src={routineImage} 
              alt="Daily Routine" 
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-black/10 mix-blend-multiply" />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
