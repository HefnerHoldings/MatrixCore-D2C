import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import { motion } from "framer-motion";
import { ArrowRight, Sparkles, Sun, Zap, Droplets, Gem } from "lucide-react";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768358433227.png";
import mobileBottleImage from "@assets/RT_Flaske_2024_PNG_5_1768361390655.png";
import heroBg from "@assets/generated_images/golden_summer_beach_sunset_scene.png";

const benefits = [
  {
    icon: Sun,
    title: "Naturlig Glød",
    description: "Betakaroten gir naturlig brunfarge uten sol"
  },
  {
    icon: Droplets,
    title: "Hudstruktur",
    description: "Kollagen styrker og fuktighetsbalanserer huden"
  },
  {
    icon: Zap,
    title: "Maksimalt Opptak",
    description: "Piperin øker opptaket med opptil 150%"
  },
  {
    icon: Gem,
    title: "Skjønnhet",
    description: "Biotin & Sink for sterkere hår og negler"
  }
];

export function Hero() {
  return (
    <section className="relative pt-32 pb-20 md:pt-40 md:pb-28 overflow-hidden">
      {/* Animated Background Image */}
      <motion.div 
        className="absolute inset-0 z-0"
        animate={{ 
          scale: [1, 1.05, 1],
        }}
        transition={{ 
          duration: 20, 
          repeat: Infinity, 
          ease: "easeInOut" 
        }}
      >
        <div 
          className="absolute inset-0 w-full h-full"
          style={{
            backgroundImage: `url(${heroBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      </motion.div>
      {/* Overlay for readability */}
      <div className="absolute inset-0 bg-gradient-to-b from-white/85 via-white/75 to-white/90 z-0" />
      
      {/* Background Decor */}
      <div className="absolute top-0 right-0 w-1/2 h-full bg-gradient-to-b from-primary/5 to-transparent z-0 rounded-bl-[200px]" />
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-[100px] z-0" />
      <div className="absolute bottom-0 right-1/4 w-64 h-64 bg-primary/5 rounded-full blur-[80px] z-0" />
      
      <div className="container mx-auto px-4 relative z-10">
        {/* Header Section */}
        <div className="text-center mb-12">
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 text-primary border border-primary/30 mb-6"
          >
            <Sparkles className="w-4 h-4" />
            <span className="text-sm font-bold tracking-widest uppercase">Over 50 000 fornøyde kunder</span>
          </motion.div>
          
          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-4xl md:text-6xl font-serif leading-[1.1] text-primary mb-4 max-w-3xl mx-auto"
          >
            <span className="block text-[#1C1C1C] text-2xl md:text-3xl font-normal mb-2">Slik får du den</span>
            Solbrun Sommerglød
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-lg text-stone-500 max-w-xl mx-auto"
          >
            Royal Tan kombinerer 21 potente virkestoffer for å gi deg en dypere farge og sunnere hud.
          </motion.p>
        </div>

        {/* Product with Benefits Layout */}
        <div className="relative max-w-6xl mx-auto mb-12">
          <div className="flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-4">
            
            {/* Left Benefits */}
            <motion.div 
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="flex flex-row lg:flex-col gap-6 lg:gap-8 order-2 lg:order-1"
            >
              {benefits.slice(0, 2).map((benefit, idx) => (
                <div key={idx} className="flex flex-col items-center lg:items-end text-center lg:text-right max-w-[180px]">
                  <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center mb-3 text-primary">
                    <benefit.icon size={24} />
                  </div>
                  <h3 className="font-bold text-[#1C1C1C] text-sm uppercase tracking-wide mb-1">{benefit.title}</h3>
                  <p className="text-xs text-stone-500 leading-relaxed">{benefit.description}</p>
                </div>
              ))}
            </motion.div>

            {/* Center Product Image */}
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="relative z-10 w-full max-w-sm lg:max-w-md order-1 lg:order-2"
            >
              <div className="absolute inset-0 bg-gradient-to-t from-primary/20 to-transparent rounded-full blur-3xl opacity-50" />
              <img 
                src={mobileBottleImage} 
                alt="Royal Tan Bottle" 
                className="object-contain w-full h-auto max-h-[400px] drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] hover:scale-105 transition-transform duration-700 md:hidden block mx-auto"
              />
              <img 
                src={bottleImage} 
                alt="Royal Tan Bottle and Box" 
                className="object-contain w-full h-auto max-h-[450px] drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] hover:scale-105 transition-transform duration-700 hidden md:block mx-auto"
              />
            </motion.div>

            {/* Right Benefits */}
            <motion.div 
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="flex flex-row lg:flex-col gap-6 lg:gap-8 order-3"
            >
              {benefits.slice(2, 4).map((benefit, idx) => (
                <div key={idx} className="flex flex-col items-center lg:items-start text-center lg:text-left max-w-[180px]">
                  <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center mb-3 text-primary">
                    <benefit.icon size={24} />
                  </div>
                  <h3 className="font-bold text-[#1C1C1C] text-sm uppercase tracking-wide mb-1">{benefit.title}</h3>
                  <p className="text-xs text-stone-500 leading-relaxed">{benefit.description}</p>
                </div>
              ))}
            </motion.div>
          </div>
        </div>

        {/* CTA Buttons */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="flex flex-col sm:flex-row gap-4 items-center justify-center"
        >
          <BuyModal>
            <Button size="lg" className="bg-[#1C1C1C] hover:bg-black text-white font-medium h-14 px-8 text-lg rounded-full shadow-xl transition-all duration-300 w-full sm:w-auto">
              Bestill prøvepakke - 40% rabatt
              <ArrowRight className="ml-2 w-5 h-5" />
            </Button>
          </BuyModal>

          <Button 
            size="lg" 
            variant="outline"
            className="border-stone-300 text-[#1C1C1C] hover:bg-stone-100 font-medium h-14 px-8 text-lg rounded-full transition-all duration-300 w-full sm:w-auto"
            onClick={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}
          >
            Les mer om ingrediensene
          </Button>
        </motion.div>
      </div>
    </section>
  );
}
