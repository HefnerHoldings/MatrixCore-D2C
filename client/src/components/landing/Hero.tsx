import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import { motion } from "framer-motion";
import { ArrowRight, Sparkles, Sun, Zap, Droplets, Gem, ShieldCheck } from "lucide-react";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768358433227.png";
import mobileBottleImage from "@assets/RT_Flaske_2024_PNG_5_1768361390655.png";
import heroVideo from "@assets/generated_videos/golden_summer_beach_slow_motion.mp4";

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
      {/* Looping Background Video */}
      <div className="absolute inset-0 z-0 overflow-hidden">
        <video 
          autoPlay 
          loop 
          muted 
          playsInline
          className="absolute inset-0 w-full h-full object-cover scale-110"
          ref={(el) => { if (el) el.playbackRate = 0.5; }}
        >
          <source src={heroVideo} type="video/mp4" />
        </video>
      </div>
      {/* Overlay for readability - stronger at top */}
      <div className="absolute inset-0 bg-gradient-to-b from-white/80 via-white/60 to-white/75 z-0" />
      
      {/* Background Decor */}
      <div className="absolute top-0 right-0 w-1/2 h-full bg-gradient-to-b from-primary/5 to-transparent z-0 rounded-bl-[200px]" />
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-[100px] z-0" />
      <div className="absolute bottom-0 right-1/4 w-64 h-64 bg-primary/5 rounded-full blur-[80px] z-0" />
      
      <div className="container mx-auto px-4 relative z-10">
        {/* Header Section */}
        <div className="text-center mb-10">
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
            className="text-4xl md:text-6xl font-serif leading-[1.1] text-primary mb-4 max-w-3xl mx-auto drop-shadow-sm"
          >
            <span className="block text-stone-800 text-2xl md:text-3xl font-normal mb-2">Slik får du den</span>
            Solbrun Sommerglød
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-lg text-stone-600 max-w-xl mx-auto"
          >
            Royal Tan kombinerer 21 potente virkestoffer for å gi deg en dypere farge og sunnere hud.
          </motion.p>
        </div>

        {/* Product with Benefits Layout */}
        <div className="relative max-w-6xl mx-auto mb-10">
          <div className="flex flex-col lg:flex-row items-center justify-center gap-6 lg:gap-8">
            
            {/* Left Benefits - vertical on mobile */}
            <motion.div 
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="flex flex-col gap-5 lg:gap-10 order-2 lg:order-1"
            >
              {benefits.slice(0, 2).map((benefit, idx) => (
                <div key={idx} className="flex items-center lg:flex-col lg:items-end gap-4 lg:gap-0 text-left lg:text-right max-w-[220px]">
                  <div className="w-14 h-14 rounded-xl bg-white/80 shadow-lg flex items-center justify-center lg:mb-3 text-primary shrink-0">
                    <benefit.icon size={26} />
                  </div>
                  <div>
                    <h3 className="font-bold text-stone-800 text-sm uppercase tracking-wide mb-1">{benefit.title}</h3>
                    <p className="text-sm text-stone-600 leading-snug">{benefit.description}</p>
                  </div>
                </div>
              ))}
            </motion.div>

            {/* Center Product Image */}
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="relative z-10 w-full max-w-xs lg:max-w-sm order-1 lg:order-2"
            >
              <div className="absolute inset-0 bg-gradient-to-t from-primary/20 to-transparent rounded-full blur-3xl opacity-50" />
              <img 
                src={mobileBottleImage} 
                alt="Royal Tan Bottle" 
                className="object-contain w-full h-auto max-h-[350px] drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] hover:scale-105 transition-transform duration-700 md:hidden block mx-auto"
              />
              <img 
                src={bottleImage} 
                alt="Royal Tan Bottle and Box" 
                className="object-contain w-full h-auto max-h-[400px] drop-shadow-[0_20px_50px_rgba(184,134,11,0.3)] hover:scale-105 transition-transform duration-700 hidden md:block mx-auto"
              />
            </motion.div>

            {/* Right Benefits - vertical on mobile */}
            <motion.div 
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="flex flex-col gap-5 lg:gap-10 order-3"
            >
              {benefits.slice(2, 4).map((benefit, idx) => (
                <div key={idx} className="flex items-center lg:flex-col lg:items-start gap-4 lg:gap-0 text-left max-w-[220px]">
                  <div className="w-14 h-14 rounded-xl bg-white/80 shadow-lg flex items-center justify-center lg:mb-3 text-primary shrink-0">
                    <benefit.icon size={26} />
                  </div>
                  <div>
                    <h3 className="font-bold text-stone-800 text-sm uppercase tracking-wide mb-1">{benefit.title}</h3>
                    <p className="text-sm text-stone-600 leading-snug">{benefit.description}</p>
                  </div>
                </div>
              ))}
            </motion.div>
          </div>
        </div>

        {/* CTA Section */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="flex flex-col items-center justify-center"
        >
          <BuyModal>
            <Button size="lg" className="bg-primary hover:bg-primary/90 text-black font-semibold h-16 px-10 text-lg rounded-full shadow-[0_0_30px_rgba(212,175,55,0.4)] hover:shadow-[0_0_40px_rgba(212,175,55,0.6)] transition-all duration-300 mb-4">
              Bestill prøvepakke - 40% rabatt
              <ArrowRight className="ml-2 w-5 h-5" />
            </Button>
          </BuyModal>
          
          {/* Trust badge */}
          <div className="flex items-center gap-4 text-stone-600 text-sm">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-green-600" />
              <span>30 dagers åpent kjøp</span>
            </div>
            <span className="text-stone-300">|</span>
            <span>Gratis frakt over 499,-</span>
          </div>
          
          <button 
            className="mt-6 text-stone-500 hover:text-stone-700 text-sm underline underline-offset-4 transition-colors"
            onClick={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}
          >
            Les mer om ingrediensene
          </button>
        </motion.div>
      </div>
    </section>
  );
}
