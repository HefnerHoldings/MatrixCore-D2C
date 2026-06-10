import React from 'react';
import { ArrowDown, ChevronRight, Star } from 'lucide-react';

export default function VisualJourney() {
  const scrollToOrder = () => {
    document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' });
  };

  const scrollToJourney = () => {
    document.getElementById('journey')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#0F0F0F] text-white pb-24 font-['Inter',sans-serif] selection:bg-[#D4AF37] selection:text-black">
      <style dangerouslySetInnerHTML={{__html: `
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Inter:wght@300;400;500;600&display=swap');
        
        .font-cormorant {
          font-family: 'Cormorant Garamond', serif;
        }
        
        .hide-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .hide-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}} />

      {/* 1. HEADER */}
      <header className="sticky top-0 z-50 w-full bg-[#0F0F0F]/90 backdrop-blur-md border-b border-[#D4AF37]/20 px-4 py-3 flex justify-between items-center">
        <div className="bg-white/10 text-white/70 text-[10px] font-medium tracking-widest px-2 py-1 rounded-sm uppercase">
          Annonsørinnhold
        </div>
        <div className="font-cormorant text-[#D4AF37] text-xl font-bold tracking-[0.2em] uppercase">
          Ditt Produkt
        </div>
      </header>

      {/* 2. HERO */}
      <section className="relative w-full">
        <div className="flex w-full h-[65vh] max-h-[600px]">
          <div className="relative w-1/2 h-full">
            <img 
              src="/__mockup/images/marianne.png" 
              alt="Før" 
              className="w-full h-full object-cover filter grayscale brightness-75"
            />
            <div className="absolute top-6 left-1/2 -translate-x-1/2 bg-black/40 backdrop-blur-sm px-4 py-1.5 rounded-full border border-white/20">
              <span className="text-white text-xs font-semibold tracking-widest uppercase">Før</span>
            </div>
          </div>
          <div className="relative w-1/2 h-full border-l border-[#D4AF37]/30">
            <img 
              src="/__mockup/images/lene.png" 
              alt="Etter" 
              className="w-full h-full object-cover brightness-110 saturate-110"
            />
            <div className="absolute top-6 left-1/2 -translate-x-1/2 bg-[#D4AF37]/20 backdrop-blur-sm px-4 py-1.5 rounded-full border border-[#D4AF37]/50 shadow-[0_0_15px_rgba(212,175,55,0.3)]">
              <span className="text-[#D4AF37] text-xs font-bold tracking-widest uppercase text-shadow-sm">Etter 8 Uker</span>
            </div>
          </div>
        </div>
        
        {/* Absolute center gradient to blend bottom into next section */}
        <div className="absolute bottom-0 left-0 right-0 h-32 bg-gradient-to-t from-[#0F0F0F] to-transparent z-10 pointer-events-none"></div>

        <div className="absolute -bottom-6 left-0 w-full flex justify-center z-20 px-6">
          <button 
            onClick={scrollToJourney}
            className="w-full max-w-sm bg-gradient-to-r from-[#B8860B] via-[#D4AF37] to-[#B8860B] text-black font-semibold py-4 rounded-none shadow-[0_4px_20px_rgba(212,175,55,0.25)] flex items-center justify-center gap-2 transition-transform active:scale-95"
          >
            <span className="text-sm tracking-widest uppercase">Se min reise</span>
            <ArrowDown size={18} />
          </button>
        </div>
      </section>

      {/* Spacer for the absolute button */}
      <div className="h-16"></div>

      {/* 3. WEEK CHAPTERS */}
      <section id="journey" className="pt-12 pb-16 px-4">
        <div className="text-center mb-12">
          <h2 className="font-cormorant text-4xl text-[#D4AF37] italic">Den 8-ukers reisen</h2>
          <div className="w-12 h-[1px] bg-[#D4AF37]/50 mx-auto mt-6"></div>
        </div>

        <div className="space-y-6">
          {/* Chapter Uke 1-2 */}
          <div className="relative h-[450px] w-full rounded-xl overflow-hidden group">
            <img src="/__mockup/images/hero.png" alt="Uke 1-2" className="absolute inset-0 w-full h-full object-cover brightness-[0.4]" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0F0F0F] via-transparent to-transparent"></div>
            <div className="absolute inset-0 p-6 flex flex-col justify-end">
              <div className="bg-[#D4AF37] text-black text-xs font-bold tracking-widest uppercase px-3 py-1 self-start mb-4 rounded-sm">Uke 1–2</div>
              <h3 className="font-cormorant text-3xl mb-3 text-white leading-tight">Betakaroten lagres i huden. Det er stille.</h3>
              <p className="text-[#D4AF37] text-sm tracking-widest uppercase opacity-90">20mg betakaroten · Piperin · Kobber</p>
            </div>
          </div>

          {/* Chapter Uke 3-4 */}
          <div className="relative w-full rounded-xl overflow-hidden border border-[#D4AF37]/10 bg-[#1A1510] p-8">
            <div className="absolute top-0 right-0 w-32 h-32 bg-[#D4AF37]/10 rounded-full blur-[50px]"></div>
            <div className="relative z-10">
              <div className="text-white/40 text-xs font-bold tracking-widest uppercase mb-4">Uke 3–4</div>
              <h3 className="font-cormorant text-3xl mb-4 text-[#FFF5E1] leading-tight">Melaninproduksjonen øker.<br/><span className="text-[#D4AF37] italic">En subtil glød begynner.</span></h3>
              <div className="inline-flex items-center gap-2 border border-[#D4AF37]/30 px-3 py-1.5 rounded-full">
                <div className="w-2 h-2 rounded-full bg-[#D4AF37] animate-pulse"></div>
                <p className="text-[#D4AF37] text-xs tracking-wider uppercase">Tyrosinase aktivert av kobber</p>
              </div>
            </div>
          </div>

          {/* Chapter Uke 5-6 */}
          <div className="relative w-full rounded-xl overflow-hidden bg-gradient-to-br from-[#2A2015] to-[#1A1510] p-8 border border-[#D4AF37]/20">
            <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-[0.03]"></div>
            <div className="relative z-10">
              <div className="text-white/50 text-xs font-bold tracking-widest uppercase mb-4">Uke 5–6</div>
              <h3 className="font-cormorant text-3xl mb-4 text-white leading-tight">Ekte farge vises.<br/>Venner spør.</h3>
              <p className="text-[#D4AF37] text-sm tracking-widest uppercase opacity-90">Kollagen + Biotin styrker hud og hår</p>
            </div>
          </div>

          {/* Chapter Uke 7-8 */}
          <div className="relative h-[550px] w-full rounded-xl overflow-hidden bg-[#0F0F0F] border border-[#D4AF37]/40 shadow-[0_0_30px_rgba(212,175,55,0.15)] flex flex-col items-center justify-center p-8 text-center">
            <div className="absolute inset-0 bg-gradient-to-b from-[#D4AF37]/5 to-[#D4AF37]/20"></div>
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[250px] h-[250px] bg-[#D4AF37]/30 rounded-full blur-[80px]"></div>
            
            <div className="relative z-10 w-full flex flex-col items-center">
              <div className="bg-black/50 backdrop-blur-md text-white border border-[#D4AF37]/50 text-xs font-bold tracking-widest uppercase px-4 py-1.5 rounded-full mb-8">Uke 7–8</div>
              
              <h3 className="font-cormorant text-[3.5rem] leading-none mb-4 text-[#D4AF37] text-shadow-[0_2px_10px_rgba(212,175,55,0.5)]">Resultatet.</h3>
              <p className="font-cormorant text-2xl text-white italic tracking-wide mb-10">Brunt. Naturlig. Ekte.</p>
              
              <div className="relative w-32 h-48 drop-shadow-[0_10px_20px_rgba(0,0,0,0.8)]">
                <img src="/__mockup/images/bottle.png" alt="Ditt Produkt Bottle" className="w-full h-full object-contain" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. SCIENCE AS VISUAL */}
      <section className="py-16 px-4 bg-gradient-to-b from-[#0F0F0F] via-[#1A1510] to-[#0F0F0F] border-y border-[#D4AF37]/10">
        <h2 className="font-cormorant text-center text-3xl text-white mb-12">Hvordan det fungerer</h2>
        
        <div className="flex flex-col items-center justify-center space-y-4 max-w-xs mx-auto">
          <div className="w-full flex items-center justify-between">
            <div className="flex flex-col items-center text-center w-24">
              <div className="w-12 h-12 rounded-full border border-[#D4AF37] bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] mb-2">
                <span className="font-cormorant text-xl font-bold">β</span>
              </div>
              <span className="text-xs text-white/80 uppercase tracking-wider">β-Karoten</span>
            </div>
            
            <div className="flex-1 flex justify-center">
              <ChevronRight className="text-[#D4AF37]/50" size={24} />
            </div>

            <div className="flex flex-col items-center text-center w-24">
              <div className="w-12 h-12 rounded-full border border-[#D4AF37] bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] mb-2">
                <span className="text-xl">☀️</span>
              </div>
              <span className="text-xs text-white/80 uppercase tracking-wider">Sollys</span>
            </div>
          </div>
          
          <div className="w-full flex justify-center py-2">
            <ArrowDown className="text-[#D4AF37]/50" size={24} />
          </div>

          <div className="w-full border border-[#D4AF37]/30 bg-[#0F0F0F] p-4 rounded-lg text-center">
            <span className="block text-[#D4AF37] text-sm font-semibold tracking-widest uppercase mb-1">Tyrosinase + Cu²⁺</span>
            <span className="block text-white/60 text-xs">Akselerert prosess</span>
          </div>

          <div className="w-full flex justify-center py-2">
            <ArrowDown className="text-[#D4AF37]/50" size={24} />
          </div>

          <div className="w-full flex items-center justify-between">
            <div className="flex flex-col items-center text-center w-24">
              <div className="w-12 h-12 rounded-full border border-[#D4AF37] bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] mb-2">
                <div className="w-6 h-6 rounded-full bg-[#5C3A21]"></div>
              </div>
              <span className="text-xs text-white/80 uppercase tracking-wider">Melanin</span>
            </div>
            
            <div className="flex-1 flex justify-center">
              <ChevronRight className="text-[#D4AF37]" size={24} />
            </div>

            <div className="flex flex-col items-center text-center w-24">
              <div className="w-16 h-16 rounded-full shadow-[0_0_20px_rgba(212,175,55,0.4)] border border-[#D4AF37] bg-gradient-to-br from-[#D4AF37] to-[#8B6508] flex items-center justify-center mb-2">
                <span className="text-2xl">🌟</span>
              </div>
              <span className="text-xs text-[#D4AF37] font-bold uppercase tracking-wider">Gyllen hud</span>
            </div>
          </div>
        </div>
      </section>

      {/* 5. INGREDIENTS CAROUSEL */}
      <section className="py-20 overflow-hidden">
        <div className="px-4 mb-8 flex justify-between items-end">
          <h2 className="font-cormorant text-3xl text-white">Ren Næring</h2>
          <span className="text-white/40 text-xs tracking-widest uppercase">Sveip &rarr;</span>
        </div>
        
        <div className="flex overflow-x-auto hide-scrollbar snap-x snap-mandatory px-4 pb-8 space-x-4">
          {[
            { name: 'Betakaroten', amount: '20mg', desc: 'Settes i hudvevet for en dyp, varig fargetone.' },
            { name: 'Kollagen', amount: '', desc: 'Glatter ut og støtter hudens struktur fra innsiden.' },
            { name: 'Biotin', amount: '5000mcg', desc: 'Essensiell næring for glansfullt hår og sterk hud.' },
            { name: 'Kobber', amount: '', desc: 'Aktiverer kroppens egen melaninproduksjon.' },
            { name: 'Vitamin C', amount: '', desc: 'Kraftig antioksidant som støtter kollagenopptaket.' },
          ].map((ing, i) => (
            <div key={i} className="snap-center shrink-0 w-[260px] h-[320px] bg-[#141414] border border-white/5 rounded-xl p-8 flex flex-col justify-between relative group">
              <div className="absolute top-0 right-0 w-24 h-24 bg-[#D4AF37]/5 rounded-bl-full transition-colors group-hover:bg-[#D4AF37]/10"></div>
              <div>
                <span className="text-[#D4AF37] font-mono text-sm">0{i+1}</span>
                <h3 className="font-cormorant text-3xl text-white mt-4">{ing.name}</h3>
                {ing.amount && <span className="inline-block mt-2 text-[#D4AF37] text-xs font-bold tracking-widest uppercase border border-[#D4AF37]/30 px-2 py-1">{ing.amount}</span>}
              </div>
              <p className="text-white/60 text-sm leading-relaxed">{ing.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 6. TESTIMONIALS */}
      <section className="py-16 px-4">
        <div className="max-w-sm mx-auto text-center">
          <div className="relative w-32 h-32 mx-auto mb-8">
            <div className="absolute inset-0 rounded-full border-2 border-[#D4AF37] translate-x-2 translate-y-2 opacity-50"></div>
            <img src="/__mockup/images/lene.png" alt="Lene" className="relative w-full h-full object-cover rounded-full border-2 border-white/10 grayscale-[0.2]" />
            <div className="absolute -bottom-3 -right-3 w-10 h-10 bg-[#D4AF37] rounded-full flex items-center justify-center text-black">
              <Star size={18} fill="currentColor" />
            </div>
          </div>
          
          <blockquote className="font-cormorant text-2xl text-white italic leading-relaxed mb-6">
            "Ditt Produkt er det første betakaroten-produktet som faktisk virket på meg."
          </blockquote>
          <p className="text-[#D4AF37] text-sm font-bold tracking-widest uppercase">— Lene A.</p>
        </div>
      </section>

      {/* 8. ORDER SECTION */}
      <section id="order" className="pt-20 pb-32 px-4 bg-gradient-to-t from-[#0a0a0a] to-[#0F0F0F] relative">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/30 to-transparent"></div>
        
        <div className="max-w-md mx-auto">
          <div className="text-center mb-10">
            <h2 className="font-cormorant text-5xl text-[#D4AF37] mb-4">Bestill Ditt Produkt</h2>
            <p className="text-white/60 text-sm tracking-widest uppercase">Start din 8-ukers reise i dag</p>
          </div>

          <div className="flex justify-center mb-10 relative">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-48 h-48 bg-[#D4AF37]/20 blur-[60px] rounded-full"></div>
            <img src="/__mockup/images/bottle.png" alt="Ditt Produkt" className="w-48 relative z-10 drop-shadow-2xl" />
          </div>

          <div className="bg-[#141414] border border-[#D4AF37]/30 rounded-xl p-6 mb-6">
            <div className="flex justify-between items-center mb-6 pb-6 border-b border-white/5">
              <div>
                <h4 className="font-cormorant text-2xl text-white">Ditt Produkt Abonnement</h4>
                <p className="text-white/50 text-xs mt-1">Ingen bindingstid. Levert hjem.</p>
              </div>
              <div className="text-right">
                <span className="block text-3xl font-cormorant text-[#D4AF37]">249,-</span>
                <span className="block text-[10px] text-white/40 uppercase tracking-wider">pr mnd</span>
              </div>
            </div>

            <button className="w-full bg-[#D4AF37] text-black font-bold text-sm tracking-widest uppercase py-4 rounded-none transition-transform active:scale-95 shadow-[0_0_20px_rgba(212,175,55,0.3)]">
              Fullfør bestilling
            </button>
            
            <div className="mt-4 flex items-center justify-center gap-4 text-[10px] text-white/40 uppercase tracking-wider">
              <span>✓ Gratis Frakt</span>
              <span>✓ Rask Levering</span>
            </div>
          </div>
        </div>
      </section>

      {/* 7. STICKY CTA BAR */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-[#0F0F0F]/95 backdrop-blur-lg border-t border-[#D4AF37]/20 p-4 pb-safe">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div className="flex flex-col">
            <span className="font-cormorant text-[#D4AF37] text-xl font-bold tracking-wider">Ditt Produkt</span>
            <span className="text-white/60 text-xs font-mono">249 KR</span>
          </div>
          <button 
            onClick={scrollToOrder}
            className="bg-white text-black px-8 py-3 font-bold text-xs tracking-widest uppercase rounded-none hover:bg-gray-100 transition-colors"
          >
            Bestill Nå
          </button>
        </div>
      </div>
    </div>
  );
}
