import React from "react";
import { Sun, Shield, Leaf, Hexagon, Star, Sparkles, Crown, Diamond, Droplet, Circle, Infinity, Award, CheckCircle, Zap, Globe, Flame, Heart, Target, Anchor, Feather } from "lucide-react";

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
          <p className="text-stone-600 mb-8">Part 1: Monograms ("RT")</p>
        </div>

        {/* Original Monograms (Keeping these for reference, collapsed visually or just kept) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 mb-24 opacity-60 hover:opacity-100 transition-opacity">
           {/* Showing a few key ones from before to save space, but keeping the component structure valid */}
           <div className="bg-white p-6 rounded-xl shadow-sm flex flex-col items-center">
             <div className={`w-20 h-20 rounded-full border-2 ${borderGold} flex items-center justify-center`}>
               <span className={`font-serif text-2xl tracking-widest ${gold}`}>RT</span>
             </div>
             <p className="text-xs text-stone-400 mt-4">1. Classic Minimalist</p>
           </div>
           <div className="bg-white p-6 rounded-xl shadow-sm flex flex-col items-center">
             <div className={`w-20 h-20 rounded-full ${goldBg} flex items-center justify-center`}>
               <span className="font-serif text-2xl tracking-wider text-white">RT</span>
             </div>
             <p className="text-xs text-stone-400 mt-4">2. Solid Luxury</p>
           </div>
           <div className="bg-white p-6 rounded-xl shadow-sm flex flex-col items-center">
             <div className={`w-20 h-20 rounded-full ${bgDark} flex items-center justify-center border border-stone-800`}>
               <span className={`font-serif text-2xl tracking-widest ${gold}`}>RT</span>
             </div>
             <p className="text-xs text-stone-400 mt-4">3. Midnight</p>
           </div>
           <div className="bg-white p-6 rounded-xl shadow-sm flex flex-col items-center">
             <div className={`w-20 h-20 rounded-full border ${borderGold} flex items-center justify-center relative`}>
               <span className={`font-serif text-3xl absolute ml-[-0.5rem] mt-[-0.25rem] ${gold} opacity-90`}>R</span>
               <span className={`font-serif text-3xl absolute ml-[0.5rem] mt-[0.25rem] ${gold} opacity-90`}>T</span>
             </div>
             <p className="text-xs text-stone-400 mt-4">4. Intertwined</p>
           </div>
        </div>

        <div className="mb-12 text-center border-t border-stone-200 pt-12">
          <h2 className="text-3xl font-serif text-stone-900 mb-4">Part 2: Pure Graphical Icons</h2>
          <p className="text-stone-600">No text. Focusing on symbols: Sun, Crown, Premium, Nature, Beta-Carotene.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12">
          
          {/* 1. The Royal Sun */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
            <div className={`w-32 h-32 rounded-full border border-stone-100 flex items-center justify-center relative`}>
              <Sun className="text-[#D4AF37] w-20 h-20" strokeWidth={1} />
              <Crown className="text-[#D4AF37] w-8 h-8 absolute -top-1 bg-white px-1" strokeWidth={1.5} fill="white" />
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">1. Royal Sun</h3>
              <p className="text-sm text-stone-500">Classic sun with a crown crest.</p>
            </div>
          </div>

          {/* 2. Golden Drop */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
            <div className={`w-32 h-32 flex items-center justify-center`}>
               <svg viewBox="0 0 24 24" className="w-20 h-20 text-[#D4AF37]" fill="currentColor" fillOpacity="0.2">
                 <path d="M12 2L12 2C12 2 4.5 10 4.5 16C4.5 20.1421 7.85786 23.5 12 23.5C16.1421 23.5 19.5 20.1421 19.5 16C19.5 10 12 2 12 2Z" stroke="currentColor" strokeWidth="1"/>
               </svg>
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">2. Golden Essence</h3>
              <p className="text-sm text-stone-500">Represents the potent oil/supplement.</p>
            </div>
          </div>

          {/* 3. The Diamond */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
            <div className={`w-32 h-32 rounded-full bg-[#1C1C1C] flex items-center justify-center`}>
              <Diamond className="text-[#D4AF37] w-14 h-14" strokeWidth={1} />
            </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">3. Premium Gem</h3>
              <p className="text-sm text-stone-500">Symbolizing high-end luxury value.</p>
            </div>
          </div>

          {/* 4. Abstract Sunrise */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 rounded-full border-2 ${borderGold} flex items-center justify-center overflow-hidden relative`}>
                <div className="absolute w-full h-1/2 bg-[#D4AF37] bottom-0 opacity-80"></div>
                <div className="absolute w-16 h-16 bg-[#D4AF37] rounded-full bottom-8 blur-xl opacity-50"></div>
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">4. Horizon Glow</h3>
              <p className="text-sm text-stone-500">Minimalist sunset over water.</p>
            </div>
          </div>

          {/* 5. The Molecular B */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className="relative w-24 h-24">
                <Hexagon className="absolute top-0 left-0 w-16 h-16 text-[#D4AF37]" strokeWidth={1} />
                <Hexagon className="absolute bottom-0 right-0 w-16 h-16 text-[#D4AF37] fill-[#D4AF37]/10" strokeWidth={1} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">5. Molecular Pair</h3>
              <p className="text-sm text-stone-500">Connecting cells/beta-carotene structure.</p>
            </div>
          </div>

          {/* 6. Laurel Wreath */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center text-[#D4AF37]`}>
                <Award className="w-20 h-20" strokeWidth={1} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">6. The Winner</h3>
              <p className="text-sm text-stone-500">Direct reference to "Best in Test".</p>
            </div>
          </div>

          {/* 7. Solar Shield */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className="relative w-24 h-24 flex items-center justify-center">
                <Shield className="w-20 h-20 text-[#D4AF37]" strokeWidth={1} />
                <Sun className="w-8 h-8 text-[#D4AF37] absolute fill-current" />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">7. Protected Glow</h3>
              <p className="text-sm text-stone-500">Safety and tanning combined.</p>
            </div>
          </div>

          {/* 8. The Spiral */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 rounded-full border border-stone-100 flex items-center justify-center`}>
                <svg width="80" height="80" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M50 50C50 50 55 20 80 50C105 80 50 95 50 95C50 95 -5 80 20 50C45 20 50 50 50 50Z" stroke="#D4AF37" strokeWidth="2" />
                  <circle cx="50" cy="50" r="10" fill="#D4AF37" />
                </svg>
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">8. Golden Spiral</h3>
              <p className="text-sm text-stone-500">Infinite loop of care and beauty.</p>
            </div>
          </div>

          {/* 9. Minimalist Crown */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 rounded-full bg-[#D4AF37] flex items-center justify-center text-white`}>
                <Crown className="w-16 h-16" strokeWidth={1.5} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">9. Icon Royal</h3>
              <p className="text-sm text-stone-500">Bold, solid crown symbol.</p>
            </div>
          </div>

          {/* 10. The Sparkle */}
          <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center relative`}>
                <Sparkles className="w-24 h-24 text-[#D4AF37]" strokeWidth={0.5} />
                <Star className="w-8 h-8 text-[#D4AF37] absolute fill-current" />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">10. Radiance</h3>
              <p className="text-sm text-stone-500">Pure glowing effect.</p>
            </div>
          </div>

           {/* 11. Beta 'B' */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 rounded-full border-2 ${borderGold} flex items-center justify-center`}>
                <span className="font-serif text-6xl text-[#D4AF37] italic font-bold">B</span>
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">11. The Beta B</h3>
              <p className="text-sm text-stone-500">Standing for Betakaroten/Beauty.</p>
            </div>
          </div>

           {/* 12. Eclipse */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 rounded-full bg-[#1C1C1C] flex items-center justify-center relative overflow-hidden`}>
                <div className="w-24 h-24 rounded-full bg-[#D4AF37] absolute -right-8"></div>
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">12. Eclipse</h3>
              <p className="text-sm text-stone-500">Premium mystery and contrast.</p>
            </div>
          </div>

           {/* 13. Sun Rays */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center`}>
                <div className="w-4 h-4 rounded-full bg-[#D4AF37]"></div>
                <div className="absolute w-24 h-24 border border-[#D4AF37] rounded-full opacity-50 animate-pulse"></div>
                <div className="absolute w-32 h-32 border border-[#D4AF37] rounded-full opacity-20"></div>
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">13. Radiation</h3>
              <p className="text-sm text-stone-500">Waves of light emanating out.</p>
            </div>
          </div>

           {/* 14. The Leaf */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 rounded-tr-[3rem] rounded-bl-[3rem] bg-[#D4AF37] flex items-center justify-center`}>
                <Leaf className="text-white w-14 h-14" />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">14. Organic Shape</h3>
              <p className="text-sm text-stone-500">Abstract leaf shape container.</p>
            </div>
          </div>

           {/* 15. Globe/World */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center`}>
                <Globe className="w-20 h-20 text-[#D4AF37]" strokeWidth={1} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">15. Universal Beauty</h3>
              <p className="text-sm text-stone-500">International standard.</p>
            </div>
          </div>

           {/* 16. The Flame */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center border-2 border-[#D4AF37] rounded-full`}>
                <Flame className="w-16 h-16 text-[#D4AF37] fill-[#D4AF37]/20" strokeWidth={1.5} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">16. Inner Fire</h3>
              <p className="text-sm text-stone-500">Metabolism and burning energy.</p>
            </div>
          </div>

           {/* 17. Heart of Gold */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center`}>
                <Heart className="w-20 h-20 text-[#D4AF37]" strokeWidth={1} />
                <div className="absolute w-20 h-20 bg-[#D4AF37]/10 blur-xl rounded-full"></div>
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">17. Self Love</h3>
              <p className="text-sm text-stone-500">Care and health focus.</p>
            </div>
          </div>

           {/* 18. Target/Focus */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center`}>
                <Target className="w-20 h-20 text-[#D4AF37]" strokeWidth={1} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">18. Precision</h3>
              <p className="text-sm text-stone-500">Targeted results.</p>
            </div>
          </div>

           {/* 19. Infinity */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center`}>
                <Infinity className="w-24 h-24 text-[#D4AF37]" strokeWidth={1} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">19. Timeless</h3>
              <p className="text-sm text-stone-500">Everlasting tan.</p>
            </div>
          </div>

           {/* 20. Anchor */}
           <div className="bg-white p-8 rounded-xl shadow-sm flex flex-col items-center gap-6 group hover:shadow-md transition-shadow">
             <div className={`w-32 h-32 flex items-center justify-center`}>
                <Anchor className="w-20 h-20 text-[#D4AF37]" strokeWidth={1} />
             </div>
            <div className="text-center">
              <h3 className="font-bold text-stone-900">20. Deep Base</h3>
              <p className="text-sm text-stone-500">Deep, lasting foundation.</p>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
