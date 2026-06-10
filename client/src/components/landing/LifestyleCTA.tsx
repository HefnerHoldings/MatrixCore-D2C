import { Button } from "@/components/ui/button";
import lifestyleImage from "@assets/mira_11_kopi_1768377368456.jpg";
import { Trophy, FlaskConical, ArrowRight, ShieldCheck } from "lucide-react";
import { trackCTA } from "@/hooks/useEnhancedTracking";

export function LifestyleCTA() {
  return (
    <section className="py-24 bg-gradient-to-b from-[#FDFCF8] via-white to-[#FDFCF8] overflow-hidden relative">
      {/* Decorative gold lines */}
      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-[#D4AF37]/30 to-transparent" />
      <div className="absolute bottom-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-[#D4AF37]/30 to-transparent" />
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="flex flex-col lg:flex-row items-center gap-12 lg:gap-20">
          
          {/* Image Side */}
          <div className="w-full lg:w-1/2 order-2 lg:order-1 relative">
            {/* Gold glow effects */}
            <div className="absolute -left-20 -bottom-20 w-80 h-80 bg-[#D4AF37]/10 rounded-full blur-[100px] pointer-events-none" />
            <div className="absolute -right-10 -top-10 w-64 h-64 bg-[#D4AF37]/5 rounded-full blur-[80px] pointer-events-none" />
            
            <div className="relative rounded-2xl overflow-hidden shadow-2xl shadow-stone-300/50 aspect-[4/5] group border-2 border-[#D4AF37]/20">
              {/* Corner decorations */}
              <div className="absolute top-0 left-0 w-16 h-16 border-t-2 border-l-2 border-[#D4AF37]/40 rounded-tl-2xl z-20" />
              <div className="absolute top-0 right-0 w-16 h-16 border-t-2 border-r-2 border-[#D4AF37]/40 rounded-tr-2xl z-20" />
              <div className="absolute bottom-0 left-0 w-16 h-16 border-b-2 border-l-2 border-[#D4AF37]/40 rounded-bl-2xl z-20" />
              <div className="absolute bottom-0 right-0 w-16 h-16 border-b-2 border-r-2 border-[#D4AF37]/40 rounded-br-2xl z-20" />
              
              <img 
                src={lifestyleImage} 
                alt="Sharing Ditt Produkt" 
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover object-top transition-transform duration-1000 group-hover:scale-105"
              />
              
              {/* Overlay with subtle quote */}
              <div className="absolute inset-x-0 bottom-0 p-8 bg-gradient-to-t from-black/90 via-black/50 to-transparent">
                <p className="text-white/90 font-serif italic text-lg text-center leading-relaxed">
                  "Min favoritt for en sunn og naturlig glød året rundt."
                </p>
                <p className="text-[#D4AF37] text-xs font-bold tracking-widest uppercase text-center mt-3">
                  – Mira, Ditt Produkt ambassadør
                </p>
              </div>
            </div>

            {/* Floating Badge - Light theme */}
            <div className="absolute -right-4 lg:-right-6 top-12 bg-white p-4 rounded-2xl shadow-xl shadow-stone-200/80 border border-[#D4AF37]/20 hidden md:block">
               <div className="flex items-center gap-3">
                 <div className="bg-gradient-to-br from-[#D4AF37] to-[#B8963C] p-2 rounded-full shadow-sm">
                   <ShieldCheck size={20} className="text-white" />
                 </div>
                 <div>
                   <p className="text-xs text-[#D4AF37] uppercase tracking-wide font-bold">EU-kvalitet</p>
                   <p className="text-sm font-serif text-[#1C1C1C]">GMP-sertifisert</p>
                 </div>
               </div>
            </div>
          </div>
          
          {/* Content Side */}
          <div className="w-full lg:w-1/2 order-1 lg:order-2">
            <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Bli en av oss</span>
            <h2 className="text-4xl md:text-5xl lg:text-6xl font-serif text-[#1C1C1C] mb-8 leading-[1.1]">
              Oppdag hemmeligheten bak <span className="italic text-[#D4AF37]">gløden</span>
            </h2>
            
            <p className="text-stone-600 text-lg mb-10 leading-relaxed">Over 50 tusen nordmenn har allerede oppdaget effekten av Ditt Produkt. Enten du forbereder deg til ferie, bryllup, eller bare ønsker den daglige gløden - Ditt Produkt er der for deg.</p>
            
            <div className="space-y-5 mb-12">
              <div className="group flex gap-5 p-5 rounded-xl bg-white border border-stone-100 hover:border-[#D4AF37]/30 hover:shadow-lg hover:shadow-[#D4AF37]/10 transition-all duration-300">
                <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#B8963C] flex items-center justify-center shrink-0 shadow-lg shadow-[#D4AF37]/20">
                  <Trophy size={26} strokeWidth={1.5} className="text-white" />
                </div>
                <div>
                  <h3 className="font-serif text-xl text-[#1C1C1C] mb-1 group-hover:text-[#D4AF37] transition-colors">Best i Test 2026</h3>
                  <p className="text-stone-500 leading-relaxed text-sm">Kåret til markedets beste betakaroten for dyp og varig farge av uavhengige eksperter.</p>
                </div>
              </div>
              
              <div className="group flex gap-5 p-5 rounded-xl bg-white border border-stone-100 hover:border-[#D4AF37]/30 hover:shadow-lg hover:shadow-[#D4AF37]/10 transition-all duration-300">
                <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#B8963C] flex items-center justify-center shrink-0 shadow-lg shadow-[#D4AF37]/20">
                  <FlaskConical size={26} strokeWidth={1.5} className="text-white" />
                </div>
                <div>
                  <h3 className="font-serif text-xl text-[#1C1C1C] mb-1 group-hover:text-[#D4AF37] transition-colors">Vitenskapelig formulert</h3>
                  <p className="text-stone-500 leading-relaxed text-sm">Alle 21 virkestoffer har dokumentert effekt. Nøye utvalgt basert på forskning og EFSA godkjente helsepåstander.</p>
                </div>
              </div>
            </div>

            <Button 
              onClick={() => { trackCTA('lifestyle_cta'); document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' }); }}
              className="h-16 px-10 bg-[#1C1C1C] hover:bg-black hover:shadow-lg text-white text-lg font-bold rounded-full group transition-all hover:scale-105"
            >
              <span>Kom i gang nå</span>
              <ArrowRight className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
