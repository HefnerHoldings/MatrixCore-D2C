import React from "react";
import { Sun, Shield, Leaf, Hexagon, Star, Sparkles } from "lucide-react";

export default function Logos() {
  const bgDark = "bg-[#1C1C1C]";
  const bgLight = "bg-[#FDFCF8]";
  const gold = "text-[#D4AF37]";
  const borderGold = "border-[#D4AF37]";
  const goldBg = "bg-[#D4AF37]";

  return (
    <div className="min-h-screen bg-stone-100 py-12 px-4 font-sans">
      <div className="container mx-auto max-w-6xl">
        <div className="mb-12 text-center">
          <h1 className="text-4xl font-serif text-stone-900 mb-4">Logo Concepts: Royal Tan</h1>
          <p className="text-stone-600">Exploration of "RT" monogram in circular motifs.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-12">
          {/* Concept 1: Classic Minimalist */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border-2 ${borderGold} flex items-center justify-center`}>
              <span className={`font-serif text-4xl tracking-widest ${gold}`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">1. Classic Minimalist</h3>
              <p className="text-sm text-stone-500">Thin stroke, elegant serif, generous spacing.</p>
            </div>
          </div>

          {/* Concept 2: Solid Gold Luxury */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full ${goldBg} flex items-center justify-center shadow-lg shadow-yellow-900/20`}>
              <span className="font-serif text-4xl tracking-wider text-white">RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">2. Solid Gold Luxury</h3>
              <p className="text-sm text-stone-500">High impact, premium gold fill, white text.</p>
            </div>
          </div>

          {/* Concept 3: Midnight Premium */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full ${bgDark} flex items-center justify-center border border-stone-800`}>
              <span className={`font-serif text-4xl tracking-widest ${gold}`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">3. Midnight Premium</h3>
              <p className="text-sm text-stone-500">Dark background, gold foil text effect.</p>
            </div>
          </div>

          {/* Concept 4: Intertwined Monogram */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border ${borderGold} flex items-center justify-center relative`}>
              <span className={`font-serif text-5xl absolute ml-[-1rem] mt-[-0.5rem] ${gold} opacity-90`}>R</span>
              <span className={`font-serif text-5xl absolute ml-[1rem] mt-[0.5rem] ${gold} opacity-90`}>T</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">4. Intertwined Monogram</h3>
              <p className="text-sm text-stone-500">Overlapping characters creating depth.</p>
            </div>
          </div>

          {/* Concept 5: Double Ring Seal */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border-4 double ${borderGold} flex items-center justify-center p-1`}>
              <div className={`w-full h-full rounded-full border border-stone-200 flex items-center justify-center`}>
                <span className={`font-serif text-3xl font-bold ${gold}`}>RT</span>
              </div>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">5. Double Ring Seal</h3>
              <p className="text-sm text-stone-500">Traditional seal look with double borders.</p>
            </div>
          </div>

          {/* Concept 6: Modern Geometric */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border-4 ${borderGold} flex items-center justify-center`}>
              <span className={`font-sans text-4xl font-light tracking-tighter ${gold}`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">6. Modern Geometric</h3>
              <p className="text-sm text-stone-500">Thicker stroke, clean sans-serif type.</p>
            </div>
          </div>

          {/* Concept 7: Vintage Badge */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border ${borderGold} flex flex-col items-center justify-center relative`}>
               <span className="text-[0.5rem] uppercase tracking-[0.2em] text-stone-400 absolute top-6">Est.</span>
              <span className={`font-serif text-4xl ${gold}`}>RT</span>
              <span className="text-[0.5rem] uppercase tracking-[0.2em] text-stone-400 absolute bottom-6">2026</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">7. Vintage Badge</h3>
              <p className="text-sm text-stone-500">With establishment date and fine details.</p>
            </div>
          </div>

           {/* Concept 8: The "Royal" Crown */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border ${borderGold} flex flex-col items-center justify-center gap-1`}>
              {/* Simple Crown Icon SVG */}
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-[#D4AF37]">
                <path d="M5 16L3 5L8.5 10L12 4L15.5 10L21 5L19 16H5ZM5 16V19H19V16H5Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <span className={`font-serif text-3xl ${gold}`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">8. The Royal</h3>
              <p className="text-sm text-stone-500">Incorporating a minimalist crown element.</p>
            </div>
          </div>

          {/* Concept 9: Typographic Play */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full bg-stone-50 border ${borderGold} flex items-center justify-center overflow-hidden`}>
              <span className={`font-serif text-6xl italic ${gold} -ml-1`}>R</span>
              <span className={`font-serif text-6xl italic text-stone-900 -ml-2`}>T</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">9. Typographic Play</h3>
              <p className="text-sm text-stone-500">Mixed colors and italic emphasis.</p>
            </div>
          </div>

          {/* Concept 10: Full Lockup Preview */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
             <div className="flex flex-col items-center gap-4">
                <div className={`w-20 h-20 rounded-full border-2 ${borderGold} flex items-center justify-center`}>
                  <span className={`font-serif text-2xl tracking-widest ${gold}`}>RT</span>
                </div>
                <div className="text-center">
                    <h2 className="font-serif text-3xl text-stone-900 tracking-wide">ROYAL TAN</h2>
                    <p className="text-xs tracking-[0.3em] uppercase text-stone-500 mt-2">Best in Test 2026</p>
                </div>
             </div>
             <div className="text-center mt-4 border-t pt-4 w-full">
              <h3 className="font-bold text-stone-900">10. Full Lockup</h3>
              <p className="text-sm text-stone-500">How the "Classic Minimalist" mark sits with the full brand name.</p>
            </div>
          </div>

           {/* Concept 11: Sunburst Ring */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border-2 border-dashed ${borderGold} flex items-center justify-center relative`}>
              <Sun className={`absolute w-full h-full p-1 opacity-20 ${gold}`} strokeWidth={1} />
              <span className={`font-serif text-4xl ${gold} relative z-10`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">11. Sunburst Ring</h3>
              <p className="text-sm text-stone-500">Subtle sun rays evoking summer/tanning.</p>
            </div>
          </div>

          {/* Concept 12: Natural Leaf */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border ${borderGold} flex items-center justify-center relative overflow-hidden`}>
               <Leaf className={`absolute -bottom-2 -right-2 w-16 h-16 text-[#D4AF37]/20`} />
              <span className={`font-serif text-4xl ${gold} z-10`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">12. Natural Touch</h3>
              <p className="text-sm text-stone-500">Leaf element suggesting natural ingredients.</p>
            </div>
          </div>

          {/* Concept 13: Hexagon Science */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 flex items-center justify-center relative`}>
              <Hexagon className={`w-32 h-32 ${gold}`} strokeWidth={1.5} />
              <span className={`font-serif text-4xl ${gold} absolute`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">13. Scientific Hex</h3>
              <p className="text-sm text-stone-500">Hexagon shape suggesting formula/science.</p>
            </div>
          </div>

          {/* Concept 14: Stencil Modern */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full bg-stone-900 flex items-center justify-center border-4 ${borderGold}`}>
              <span className={`font-sans text-4xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-b from-[#D4AF37] to-[#AA8C2C]`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">14. Stencil Modern</h3>
              <p className="text-sm text-stone-500">Bold, industrial stencil look.</p>
            </div>
          </div>

          {/* Concept 15: Star Quality */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full border ${borderGold} flex flex-col items-center justify-center gap-2`}>
              <div className="flex gap-1">
                 <Star size={12} className={`${gold} fill-current`} />
                 <Star size={16} className={`${gold} fill-current`} />
                 <Star size={12} className={`${gold} fill-current`} />
              </div>
              <span className={`font-serif text-3xl ${gold}`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">15. Star Quality</h3>
              <p className="text-sm text-stone-500">5-star rating/premium quality metaphor.</p>
            </div>
          </div>

          {/* Concept 16: Shield Protection */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 flex items-center justify-center relative`}>
               <Shield className={`w-28 h-28 ${gold}`} strokeWidth={1} />
               <span className={`font-serif text-3xl ${gold} absolute pt-2`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">16. Shield</h3>
              <p className="text-sm text-stone-500">Representing skin protection.</p>
            </div>
          </div>

          {/* Concept 17: Gradient Ring */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full p-[2px] bg-gradient-to-tr from-[#D4AF37] via-[#FDFCF8] to-[#D4AF37] flex items-center justify-center`}>
              <div className="w-full h-full bg-white rounded-full flex items-center justify-center">
                 <span className={`font-serif text-4xl bg-clip-text text-transparent bg-gradient-to-tr from-[#D4AF37] to-[#8a701f]`}>RT</span>
              </div>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">17. Gradient Flow</h3>
              <p className="text-sm text-stone-500">Metallic gradient effects on ring and text.</p>
            </div>
          </div>

          {/* Concept 18: Dot Matrix */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
             <div className={`w-32 h-32 rounded-full border ${borderGold} flex items-center justify-center`}>
                <div className="grid grid-cols-3 gap-1">
                   {/* R */}
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                </div>
                <div className="w-4"></div>
                <div className="grid grid-cols-3 gap-1">
                   {/* T */}
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full ${goldBg}`}></div>
                   <div className={`w-1.5 h-1.5 rounded-full bg-stone-200`}></div>
                </div>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">18. Tech Dots</h3>
              <p className="text-sm text-stone-500">Abstract representation using points.</p>
            </div>
          </div>

           {/* Concept 19: Sparkle */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full bg-[#D4AF37]/10 flex items-center justify-center relative`}>
              <Sparkles className={`absolute top-6 right-8 text-[#D4AF37]`} size={20} />
              <span className={`font-serif text-4xl ${gold}`}>RT</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">19. Sparkle</h3>
              <p className="text-sm text-stone-500">Soft background with shine element.</p>
            </div>
          </div>

           {/* Concept 20: Negative Space */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6">
            <div className={`w-32 h-32 rounded-full ${goldBg} flex items-center justify-center`}>
              <span className="font-serif text-4xl font-bold text-white tracking-tighter" style={{mixBlendMode: 'overlay'}}>rt</span>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">20. Lowercase Bold</h3>
              <p className="text-sm text-stone-500">Lowercase letters for approachable luxury.</p>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
