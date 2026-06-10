import React from 'react';
import { Star, ChevronRight, CheckCircle2 } from 'lucide-react';

export default function InfluencerStory() {
  const handleScrollToOrder = () => {
    document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#FEFCF7] text-[#2D1B0E] font-['Lato',sans-serif] pb-32">
      {/* 1. Header */}
      <div className="w-full bg-[#f4eee6] py-1 text-center">
        <span className="text-[10px] font-bold tracking-widest text-gray-500 uppercase">
          Annonsørinnhold
        </span>
      </div>

      <main className="max-w-[390px] mx-auto relative bg-[#FEFCF7] shadow-sm min-h-screen">
        
        {/* 2. Influencer Profile Hero */}
        <section className="pt-10 pb-6 px-6 text-center flex flex-col items-center">
          <div className="mb-4 relative">
            <div className="absolute inset-0 rounded-full bg-[#E8C4A0] blur-md opacity-40 transform translate-y-1"></div>
            <img 
              src="/__mockup/images/lene.png" 
              alt="Lene Angelica Nilsen" 
              className="w-32 h-32 rounded-full object-cover relative z-10 border-4 border-[#C9A85C] shadow-lg"
            />
          </div>
          <h1 className="text-2xl font-['Playfair_Display'] font-bold text-[#2D1B0E] mb-1">
            Lene Angelica Nilsen
          </h1>
          <p className="text-sm text-gray-500 mb-3">
            @lene_angelica_n · Skjønnhetsekspert · 47K følgere
          </p>
          <div className="flex gap-1 justify-center text-[#C9A85C]">
            {[...Array(5)].map((_, i) => (
              <Star key={i} size={16} fill="currentColor" />
            ))}
          </div>
        </section>

        {/* 3. Hook Headline */}
        <section className="px-6 py-6">
          <div className="relative inline-block">
            <h2 className="text-3xl leading-tight font-['Playfair_Display'] font-bold italic text-[#2D1B0E] relative z-10">
              "Jeg testet 7 betakaroten-produkter over 2 år. Her er ærligheten."
            </h2>
            <div className="absolute bottom-1 left-0 right-0 h-3 bg-[#E8C4A0] opacity-50 z-0 transform -rotate-1"></div>
          </div>
        </section>

        {/* 4. Personal Story Section 1 */}
        <section className="px-6 py-4">
          <h3 className="text-lg font-['Playfair_Display'] font-bold mb-3 text-[#C9A85C]">
            Det startet med soleksem
          </h3>
          <p className="text-[17px] leading-relaxed mb-4 text-[#2D1B0E]">
            Jeg har alltid elsket solen, men kroppen min hadde andre planer. Etter år med soleksem, rødflammet hud og frustrasjonen over å aldri bli ordentlig brun, begynte jeg å lete etter svar. Det ble starten på en lang reise i jungelen av kosttilskudd. Jeg trodde det skulle være enkelt – bare ta en pille og få drømmefargen. Jeg tok feil.
          </p>
        </section>

        {/* 5. Personal Story Section 2 */}
        <section className="px-6 py-4">
          <h3 className="text-lg font-['Playfair_Display'] font-bold mb-3 text-[#C9A85C]">
            7 produkter, ett problem
          </h3>
          <p className="text-[17px] leading-relaxed mb-4">
            Jeg prøvde alt. Brun-uten-sol kapsler fra apoteket. Importert betakaroten fra USA. Forskjellige naturpreparater. Nesten alle ga meg det samme: et merkelig oransje skjær på huden – men ingen ekte tan. Jeg førte en nøyaktig logg over alt jeg testet:
          </p>
          <ul className="space-y-3 mb-4 text-sm text-[#5a4332] pl-2 border-l-2 border-[#E8C4A0]">
            <li>1. Apotekets basis-kapsler (For svak dose)</li>
            <li>2. "GoldenGlow" fra USA (Oransje skjær)</li>
            <li>3. "SummerSkin" gummies (Mest sukker)</li>
            <li>...og 4 andre som ikke ga noen effekt.</li>
          </ul>
        </section>

        {/* 6. Aha Moment */}
        <section className="px-6 py-8">
          <div className="bg-[#fcf8f2] p-6 rounded-2xl border border-[#E8C4A0] relative">
            <div className="absolute -top-4 -left-2 text-6xl text-[#C9A85C] opacity-30 font-serif">"</div>
            <h3 className="text-xl font-['Playfair_Display'] font-bold italic mb-2 text-[#2D1B0E]">
              Jeg lærte om tyrosinase
            </h3>
            <p className="text-[17px] leading-relaxed font-medium">
              Det var da jeg skjønte det: melaninproduksjon handler om mer enn betakaroten alene. Enzymet tyrosinase trenger kobber for å aktiveres. Ingen av de syv produktene jeg testet hadde kobber. Og dosen var feil.
            </p>
          </div>
        </section>

        {/* 7. Product Discovery */}
        <section className="px-6 py-6 flex flex-col items-center">
          <h3 className="text-2xl font-['Playfair_Display'] font-bold mb-6 text-center">
            Ditt Produkt var annerledes
          </h3>
          <img 
            src="/__mockup/images/bottle.png" 
            alt="Ditt Produkt Flaske" 
            className="w-48 h-auto object-contain drop-shadow-xl mb-6"
          />
          <p className="text-[17px] leading-relaxed mb-4">
            Da jeg kom over Ditt Produkt, var det som om brikkene falt på plass. Det har 20mg betakaroten – en klinisk relevant dose. Pluss kobber for å faktisk aktivere pigmenteringen, kollagen, biotin og vitamin C. Etter 8 uker: jeg ser endelig forskjellen jeg har lett etter i 2 år.
          </p>
        </section>

        {/* 8. Testimonial as Comment */}
        <section className="px-6 py-6">
          <div className="bg-white p-5 rounded-2xl shadow-[0_4px_20px_-4px_rgba(0,0,0,0.05)] border border-[#f0e6d8]">
            <p className="text-[16px] leading-relaxed italic text-[#2D1B0E]">
              💬 <strong>Marianne H., 44:</strong> Jeg har soleksem og hadde gitt opp. Lenes anbefaling fikk meg til å prøve Ditt Produkt. Etter 6 uker merket jeg forskjell. Dypere farge, ingen rødhet i solen. ❤️
            </p>
          </div>
        </section>

        {/* 9. Personal Recommendation CTA */}
        <section className="px-6 py-8 text-center">
          <h3 className="text-xl font-['Playfair_Display'] font-bold mb-4">
            Min ærlige anbefaling
          </h3>
          <p className="text-[16px] leading-relaxed mb-6">
            Prøv Ditt Produkt i 8 uker. Hvis du ikke ser forskjell, vil du i det minste vite at du prøvde det eneste produktet med riktig dose og riktig sammensetning. 
          </p>
          <button 
            onClick={handleScrollToOrder}
            className="w-full bg-[#C9A85C] hover:bg-[#b5954a] text-white font-bold py-4 px-8 rounded-full text-lg shadow-lg flex items-center justify-center gap-2 transition-all active:scale-95"
          >
            Bestill via min partnerlink <ChevronRight size={20} />
          </button>
          <p className="text-xs text-gray-400 mt-3 uppercase tracking-wider">
            (Annonsørsamarbeid)
          </p>
        </section>

        {/* 10. Order Stub */}
        <section id="order" className="px-6 py-10 bg-[#f9f4ec] mt-4 pb-32">
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-[#E8C4A0]">
            <h3 className="text-2xl font-['Playfair_Display'] font-bold mb-2 text-center">
              Bestill Ditt Produkt
            </h3>
            <p className="text-center text-xl text-[#C9A85C] font-bold mb-6">
              249 kr <span className="text-sm font-normal text-gray-500 line-through">498 kr</span>
            </p>
            
            <div className="space-y-3 mb-6">
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle2 size={16} className="text-[#C9A85C]" />
                <span>50% rabatt på første pakke</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle2 size={16} className="text-[#C9A85C]" />
                <span>Ingen bindingstid</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle2 size={16} className="text-[#C9A85C]" />
                <span>Rask levering rett i postkassen</span>
              </div>
            </div>

            <div className="space-y-4">
              <input 
                type="text" 
                placeholder="E-postadresse" 
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#C9A85C]"
              />
              <input 
                type="text" 
                placeholder="Fornavn og etternavn" 
                className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#C9A85C]"
              />
              <button className="w-full bg-[#2D1B0E] hover:bg-[#1a0f08] text-white font-bold py-4 px-8 rounded-xl text-lg shadow-md transition-all active:scale-95">
                Fullfør bestilling
              </button>
            </div>
          </div>
        </section>

      </main>

      {/* 11. Sticky Bottom CTA */}
      <div className="fixed bottom-0 left-0 right-0 z-50 p-4 bg-white/90 backdrop-blur-md border-t border-gray-100 shadow-[0_-10px_20px_rgba(0,0,0,0.05)]">
        <div className="max-w-[390px] mx-auto flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <span className="text-xs text-gray-500 font-bold uppercase tracking-wider">Lenes valg</span>
            <span className="text-sm font-bold text-[#2D1B0E]">Ditt Produkt • 249 kr</span>
          </div>
          <button 
            onClick={handleScrollToOrder}
            className="bg-[#C9A85C] hover:bg-[#b5954a] text-white font-bold py-3 px-6 rounded-full text-sm shadow-md transition-all active:scale-95"
          >
            Få 50% rabatt
          </button>
        </div>
      </div>
    </div>
  );
}
