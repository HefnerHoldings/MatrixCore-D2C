import { productConfig } from "@/lib/productConfig";
import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import { motion } from "framer-motion";
import { ArrowRight, Star, Trophy, Quote } from "lucide-react";
// Using the provided image asset
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768358433227.png";
import mobileBottleImage from "@assets/RT_Flaske_2024_PNG_5_1768361390655.png";
import heroBg from "@assets/generated_images/woman_holding_black_bottle_with_gold_cap.png";

export function Hero() {
  return (
    <section className="relative pt-32 pb-20 md:pt-48 md:pb-32 overflow-hidden bg-background">
      {/* Background Decor - Luxury Gold Glows */}
      <div 
        className="absolute inset-0 z-0 opacity-40"
        style={{
            backgroundImage: `url(${heroBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center 20%',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-r from-background via-background/80 to-transparent z-0" />
      <div className="absolute top-0 right-0 w-2/3 h-full bg-gradient-to-b from-primary/10 to-transparent -z-10 rounded-bl-[200px] opacity-50" />
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/20 rounded-full blur-[100px] -z-10" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="grid md:grid-cols-1 gap-12 items-center max-w-6xl mx-auto mb-16">
          
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8 }}
            className="relative flex justify-center hidden"
          >
             {/* Product Image Stage */}
            <div className="relative z-10 w-full max-w-lg aspect-square flex items-center justify-center">
               <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent z-20 rounded-full blur-xl opacity-40"></div>
               {/* Mobile Image (Bottle Only) */}
               <img 
                 src={mobileBottleImage} 
                 alt="Royal Tan Bottle" 
                 className="object-contain w-full h-full drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] z-30 hover:scale-105 transition-transform duration-700 md:hidden block"
               />
               {/* Desktop Image (Bottle + Box) */}
               <img 
                 src={bottleImage} 
                 alt="Royal Tan Bottle and Box" 
                 className="object-contain w-full h-full drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] z-30 hover:scale-105 transition-transform duration-700 hidden md:block"
               />
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="flex flex-col md:flex-row gap-8 items-center justify-center"
          >
            <div className="bg-[#1C1C1C]/95 backdrop-blur-xl border border-[#D4AF37]/30 p-8 rounded-2xl relative overflow-hidden order-2 md:order-1 group hover:border-[#D4AF37]/50 transition-all duration-500 max-w-md shadow-2xl shadow-[#D4AF37]/10">
              <div className="absolute top-0 right-0 p-6 opacity-10 text-[#D4AF37] group-hover:opacity-20 transition-opacity">
                <Quote size={80} />
              </div>
              
              <div className="flex flex-col relative z-10">
                <h3 className="text-2xl font-serif text-[#D4AF37] mb-4">"En klasse for seg selv"</h3>
                <p className="text-white/90 text-lg mb-8 italic leading-relaxed font-light">
                  "Mens andre produkter ofte lover mer enn de holder, leverer Royal Tan faktisk den gylne, dype fargen vi alle er ute etter."
                </p>
                
                <div className="flex items-center gap-5 border-t border-white/10 pt-6 mt-auto">
                  <div className="w-16 h-16 bg-gradient-to-br from-[#D4AF37] to-[#B8860B] rounded-lg flex flex-col items-center justify-center text-black shadow-lg shadow-[#D4AF37]/20 relative overflow-hidden group-hover:scale-105 transition-transform duration-300">
                    <div className="absolute inset-0 bg-white/20 skew-x-12 -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
                    <span className="font-serif font-bold text-3xl leading-none">6</span>
                  </div>
                  <div>
                    <p className="font-bold text-[#D4AF37] text-lg uppercase tracking-wide">Terningkast 6</p>
                    <p className="text-sm text-white/50 font-medium">Testpanelet, 2026</p>
                  </div>
                </div>
              </div>
              
              {/* Badge Effect */}
              <div className="absolute -top-12 -left-12 w-24 h-24 bg-[#D4AF37]/10 rounded-full blur-2xl" />
              <div className="absolute -bottom-12 -right-12 w-24 h-24 bg-[#D4AF37]/10 rounded-full blur-2xl" />
            </div>
          </motion.div>

        </div>

        <div className="flex flex-col items-center text-center mt-8 mb-16">
           <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 text-primary border border-primary/40 mb-6 backdrop-blur-sm"
          >
            <Trophy className="w-4 h-4" />
            <span className="text-sm font-bold tracking-widest uppercase">Kåret til Best i Test 2026</span>
          </motion.div>
          
          <h1 className="text-4xl md:text-6xl lg:text-7xl font-serif leading-[1.1] text-primary mb-6 max-w-4xl mx-auto drop-shadow-lg">
            <span className="text-foreground">Vi har testet markedet:</span><br/>
            Her er årets soleklare vinner
          </h1>

          <div className="relative z-10 w-full max-w-lg aspect-square flex items-center justify-center mb-8">
             <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent z-20 rounded-full blur-xl opacity-40"></div>
             {/* Mobile Image (Bottle Only) */}
             <img 
               src={mobileBottleImage} 
               alt="Royal Tan Bottle" 
               className="object-contain w-full h-full drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] z-30 hover:scale-105 transition-transform duration-700 md:hidden block"
             />
             {/* Desktop Image (Bottle + Box) */}
             <img 
               src={bottleImage} 
               alt="Royal Tan Bottle and Box" 
               className="object-contain w-full h-full drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] z-30 hover:scale-105 transition-transform duration-700 hidden md:block"
             />
          </div>

          <p className="text-xl text-muted-foreground leading-relaxed max-w-2xl mx-auto mb-8">
            Etter å ha vurdert effekt, ingredienser og resultat, er det ingen tvil. <span className="text-primary font-medium">Royal Tan</span> fra {productConfig.brandName} leverer den dypeste, mest naturlige gløden.
          </p>

          <div className="flex flex-col sm:flex-row gap-4 items-center">
            <BuyModal>
              <Button size="lg" className="bg-primary hover:bg-primary/90 text-black font-medium h-14 px-8 text-lg rounded-full shadow-[0_0_20px_rgba(184,134,11,0.3)] hover:shadow-[0_0_30px_rgba(184,134,11,0.5)] transition-all duration-300 w-full sm:w-auto">
                Kjøp Testvinneren - {productConfig.price},-
                <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            </BuyModal>

            <Button 
              size="lg" 
              variant="outline"
              className="border-primary/50 text-primary hover:bg-primary/10 hover:text-primary font-medium h-14 px-8 text-lg rounded-full transition-all duration-300 w-full sm:w-auto"
              onClick={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}
            >
              Om Royal Tan
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
