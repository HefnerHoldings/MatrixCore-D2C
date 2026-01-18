import { productConfig } from "@/lib/productConfig";
import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import { motion } from "framer-motion";
import { ArrowRight, Star, Trophy, Quote, Sparkles } from "lucide-react";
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
        <div className="flex flex-col items-center text-center mt-[-40px] mb-[-40px]">
           <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 text-primary border border-primary/40 mb-6 backdrop-blur-sm"
          >
            <Sparkles className="w-4 h-4" />
            <span className="text-sm font-bold tracking-widest uppercase">Over 50 000 fornøyde kunder</span>
          </motion.div>
          
          <h1 className="text-4xl md:text-6xl lg:text-7xl font-serif leading-[1.1] text-primary mb-6 max-w-4xl mx-auto drop-shadow-lg">
            <span className="block text-foreground text-3xl md:text-4xl font-normal mb-2">Slik får du den</span>
            den gylne sommergløden<br/>
            <span className="text-foreground text-2xl md:text-3xl font-light italic">– hele året</span>
          </h1>

          <div className="relative z-10 w-full max-w-lg aspect-square flex items-center justify-center mb-8">
             <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent z-20 rounded-full blur-xl opacity-40"></div>
             
             {/* Product Image */}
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
            Royal Tan kombinerer 12 potente virkestoffer for å gi deg en dypere farge og sunnere hud. <span className="text-primary font-medium">Optimalisert for opptak</span> og utviklet for varig resultat.
          </p>

          <div className="flex flex-col sm:flex-row gap-4 items-center">
            <BuyModal>
              <Button size="lg" className="bg-primary hover:bg-primary/90 text-black font-medium h-14 px-8 text-lg rounded-full shadow-[0_0_20px_rgba(184,134,11,0.3)] hover:shadow-[0_0_30px_rgba(184,134,11,0.5)] transition-all duration-300 w-full sm:w-auto">
                Bestill prøvepakke - 40% rabatt
                <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            </BuyModal>

            <Button 
              size="lg" 
              variant="outline"
              className="border-primary/50 text-primary hover:bg-primary/10 hover:text-primary font-medium h-14 px-8 text-lg rounded-full transition-all duration-300 w-full sm:w-auto"
              onClick={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}
            >
              Les mer om ingrediensene
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
