import { motion } from "framer-motion";
import { Zap, Heart, Brain, ShieldCheck, Sun, Star } from "lucide-react";
import tabletImage from "@assets/_DSC4139_1768375786166.jpg";

export function TabletShowcase() {
  const benefits = [
    {
      title: "Dypere Brunfarge",
      description: "Betakaroten lagres i underhuden og gir en gyllen glød.",
      icon: Zap,
    },
    {
      title: "Hudhelse & Glød",
      description: "Biotin og kobber bidrar til å opprettholde normal hudpigmentering.",
      icon: Heart,
    },
    {
      title: "Jevnere farge",
      description: "Hjelper deg å oppnå en jevnere og mer varig brunfarge.",
      icon: Star,
    },
    {
      title: "Beskytter cellene",
      description: "Vitamin C og E bidrar til å beskytte cellene mot oksidativt stress.",
      icon: ShieldCheck,
    },
    {
      title: "Kollagenboost",
      description: "Tilsatt 300mg kollagen for økt elastisitet og fuktighet.",
      icon: Brain,
    },
    {
      title: "Hår & Negler",
      description: "Sink og selen bidrar til å opprettholde normalt hår og negler.",
      icon: Sun,
    }
  ];

  return (
    <section className="py-24 bg-white overflow-hidden">
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="text-center mb-16">
          <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Alt i én tablett</span>
          <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C]">6 balanserte effekter</h2>
          <p className="text-stone-600 mt-4 max-w-2xl mx-auto">
            Ditt Produkt er utviklet for alle som ønsker en dypere brunfarge og sunnere hud, uansett årstid.
          </p>
        </div>

        <div className="relative max-w-6xl mx-auto min-h-[700px] flex items-center justify-center">
          {/* Central Tablet Image */}
          <div className="relative z-10 w-64 h-64 md:w-80 md:h-80 rounded-full bg-stone-50 flex items-center justify-center shadow-2xl shadow-stone-200 overflow-hidden border border-stone-100">
             <img 
               src={tabletImage} 
               alt="Ditt Produkt Tablet" 
               loading="lazy"
               decoding="async"
               className="w-full h-full object-cover scale-110"
             />
          </div>

          {/* Benefits Grid - Desktop */}
          <div className="absolute inset-0 hidden md:block">
            {/* Left Side (3 Items) */}
            <motion.div 
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="absolute top-0 left-0 w-80 text-right"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[0].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[0].description}</p>
              <div className="absolute right-0 bottom-0 translate-x-12 translate-y-12 w-32 h-px bg-[#D4AF37]/30 rotate-[30deg] origin-left" />
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
              className="absolute top-1/2 -translate-y-1/2 left-[-2rem] w-80 text-right"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[1].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[1].description}</p>
              <div className="absolute right-0 top-1/2 translate-x-16 w-24 h-px bg-[#D4AF37]/30" />
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="absolute bottom-0 left-0 w-80 text-right"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[2].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[2].description}</p>
              <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-32 h-px bg-[#D4AF37]/30 -rotate-[30deg] origin-left" />
            </motion.div>

            {/* Right Side (3 Items) */}
            <motion.div 
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="absolute top-0 right-0 w-80 text-left"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[3].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[3].description}</p>
              <div className="absolute left-0 bottom-0 -translate-x-12 translate-y-12 w-32 h-px bg-[#D4AF37]/30 -rotate-[30deg] origin-right" />
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
              className="absolute top-1/2 -translate-y-1/2 right-[-2rem] w-80 text-left"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[4].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[4].description}</p>
              <div className="absolute left-0 top-1/2 -translate-x-16 w-24 h-px bg-[#D4AF37]/30" />
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="absolute bottom-0 right-0 w-80 text-left"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[5].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[5].description}</p>
              <div className="absolute left-0 top-0 -translate-x-12 -translate-y-12 w-32 h-px bg-[#D4AF37]/30 rotate-[30deg] origin-right" />
            </motion.div>
          </div>

          {/* Mobile View */}
          <div className="grid grid-cols-1 gap-8 mt-12 md:hidden w-full px-4">
            {benefits.map((benefit, idx) => (
              <div key={idx} className="text-center p-6 bg-stone-50 rounded-xl shadow-sm">
                <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#D4AF37]/10 text-[#D4AF37] mb-3">
                  <benefit.icon size={20} />
                </div>
                <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2 text-sm">{benefit.title}</h3>
                <p className="text-stone-600 font-light text-sm">{benefit.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
