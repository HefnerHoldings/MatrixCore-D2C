import { motion } from "framer-motion";
import { Zap, Heart, Brain, ShieldCheck } from "lucide-react";
import tabletImage from "@assets/_DSC4139_1768375786166.jpg";

export function TabletShowcase() {
  const benefits = [
    {
      title: "Dypere Brunfarge",
      description: "Betakaroten lagres i underhuden og gir en gyllen glød.",
      icon: Zap,
      position: "left-top"
    },
    {
      title: "Hudhelse & Glød",
      description: "Biotin og kobber bidrar til å opprettholde normal hudpigmentering.",
      icon: Heart,
      position: "left-bottom"
    },
    {
      title: "Beskytter cellene",
      description: "Vitamin C og E bidrar til å beskytte cellene mot oksidativt stress.",
      icon: ShieldCheck,
      position: "right-top"
    },
    {
      title: "Kollagenboost",
      description: "Tilsatt 300mg kollagen for økt elastisitet og fuktighet.",
      icon: Brain,
      position: "right-bottom"
    }
  ];

  return (
    <section className="py-24 bg-white overflow-hidden">
      <div className="container mx-auto px-4">
        <div className="text-center mb-16">
          <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Alt i én tablett</span>
          <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C]">4 balanserte effekter</h2>
          <p className="text-stone-600 mt-4 max-w-2xl mx-auto">
            Royal Tan er utviklet for alle som ønsker en dypere brunfarge og sunnere hud, uansett årstid.
          </p>
        </div>

        <div className="relative max-w-5xl mx-auto min-h-[600px] flex items-center justify-center">
          {/* Central Tablet Image */}
          <div className="relative z-10 w-64 h-64 md:w-96 md:h-96 rounded-full bg-stone-50 flex items-center justify-center shadow-2xl shadow-stone-200 overflow-hidden border border-stone-100">
             <img 
               src={tabletImage} 
               alt="Royal Tan Tablet" 
               className="w-full h-full object-cover scale-110"
             />
          </div>

          {/* Benefits Grid - Desktop */}
          <div className="absolute inset-0 hidden md:block">
            {/* Top Left */}
            <motion.div 
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="absolute top-10 left-0 w-72 text-right"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[0].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[0].description}</p>
              <div className="absolute right-0 bottom-0 translate-x-full translate-y-full w-24 h-px bg-[#D4AF37]/30 rotate-45 origin-left" />
            </motion.div>

            {/* Bottom Left */}
            <motion.div 
              initial={{ opacity: 0, x: -50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
              className="absolute bottom-10 left-0 w-72 text-right"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[1].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[1].description}</p>
              <div className="absolute right-0 top-0 translate-x-full -translate-y-full w-24 h-px bg-[#D4AF37]/30 -rotate-45 origin-left" />
            </motion.div>

            {/* Top Right */}
            <motion.div 
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              className="absolute top-10 right-0 w-72 text-left"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[2].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[2].description}</p>
              <div className="absolute left-0 bottom-0 -translate-x-full translate-y-full w-24 h-px bg-[#D4AF37]/30 -rotate-45 origin-right" />
            </motion.div>

            {/* Bottom Right */}
            <motion.div 
              initial={{ opacity: 0, x: 50 }}
              whileInView={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.4 }}
              className="absolute bottom-10 right-0 w-72 text-left"
            >
              <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefits[3].title}</h3>
              <p className="text-stone-600 font-light text-sm">{benefits[3].description}</p>
              <div className="absolute left-0 top-0 -translate-x-full -translate-y-full w-24 h-px bg-[#D4AF37]/30 rotate-45 origin-right" />
            </motion.div>
          </div>

          {/* Mobile View */}
          <div className="grid grid-cols-1 gap-8 mt-8 md:hidden w-full">
            {benefits.map((benefit, idx) => (
              <div key={idx} className="text-center p-6 bg-stone-50 rounded-xl">
                <h3 className="font-bold text-[#1C1C1C] uppercase tracking-wide mb-2">{benefit.title}</h3>
                <p className="text-stone-600 font-light text-sm">{benefit.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
