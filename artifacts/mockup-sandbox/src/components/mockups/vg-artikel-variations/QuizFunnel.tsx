import React, { useState } from 'react';
import { ArrowRight, Check, ChevronRight, Crown, RotateCcw, ShieldCheck, Star, Sun } from 'lucide-react';

export default function QuizFunnel() {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({
    hudtype: '',
    soleksem: '',
    erfaring: ''
  });

  const [isTransitioning, setIsTransitioning] = useState(false);

  const goToStep = (nextStep: number) => {
    setIsTransitioning(true);
    setTimeout(() => {
      setStep(nextStep);
      setIsTransitioning(false);
    }, 300);
  };

  const handleSelect = (key: keyof typeof answers, value: string, nextStep: number) => {
    setAnswers(prev => ({ ...prev, [key]: value }));
    goToStep(nextStep);
  };

  const resetQuiz = () => {
    setAnswers({ hudtype: '', soleksem: '', erfaring: '' });
    goToStep(0);
  };

  const generateHeadline = () => {
    let parts = [];
    if (answers.hudtype === 'I') parts.push('Hudtype I');
    else if (answers.hudtype === 'II') parts.push('Hudtype II');
    else parts.push('Hudtype III');

    if (answers.soleksem === 'Ja') parts.push('med soleksem-tendens');

    return `Du er ${parts.join(' ')} — her er hva som skjer i kroppen din`;
  };

  return (
    <div className="min-h-screen bg-white text-[#1A1A2E] font-['Inter'] flex flex-col items-center w-full relative">
      {/* Small Annonsørinnhold pill */}
      <div className="w-full max-w-[390px] pt-4 px-4 pb-2 flex justify-center">
        <span className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold border border-gray-200 px-3 py-1 rounded-sm bg-gray-50">
          Annonsørinnhold
        </span>
      </div>

      <div className="w-full max-w-[390px] flex-grow flex flex-col relative px-4 pb-12">
        {/* Step 0: Initial Screen */}
        <div 
          className={`absolute top-0 left-4 right-4 transition-all duration-300 ${
            step === 0 ? 'opacity-100 translate-y-0 relative z-10' : 'opacity-0 translate-y-8 pointer-events-none absolute z-0'
          }`}
        >
          <div className="bg-[#1A1A2E] text-white rounded-2xl p-8 mt-12 shadow-2xl flex flex-col items-center text-center">
            <div className="w-16 h-16 bg-[#D4AF37]/20 rounded-full flex items-center justify-center mb-6">
              <Crown className="w-8 h-8 text-[#D4AF37]" />
            </div>
            
            <h1 className="text-3xl font-bold mb-4 leading-tight">
              Finn ut hvorfor du ikke blir brun
            </h1>
            
            <p className="text-gray-300 mb-8 text-lg">
              3 raske spørsmål — få din personlige betakaroten-plan
            </p>
            
            <button 
              onClick={() => goToStep(1)}
              className="w-full bg-[#D4AF37] hover:bg-[#c29e2f] text-[#1A1A2E] font-bold text-lg py-4 px-6 rounded-xl flex items-center justify-between transition-colors shadow-[0_4px_14px_rgba(212,175,55,0.4)]"
            >
              <span>Start testen</span>
              <ArrowRight className="w-5 h-5" />
            </button>
            
            <p className="text-gray-400 text-sm mt-6 flex items-center justify-center gap-2">
              <span>Tar under 1 minutt</span>
              <span>·</span>
              <span>Gratis</span>
            </p>
          </div>
        </div>

        {/* Question Screens (Steps 1-3) */}
        {[1, 2, 3].includes(step) && (
          <div className={`w-full transition-all duration-300 mt-8 ${
            isTransitioning ? 'opacity-0 translate-y-4' : 'opacity-100 translate-y-0'
          }`}>
            {/* Progress Bar */}
            <div className="w-full bg-gray-100 rounded-full h-2 mb-8 overflow-hidden">
              <div 
                className="bg-[#D4AF37] h-full rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(step / 3) * 100}%` }}
              />
            </div>
            <div className="text-xs font-bold text-gray-400 tracking-widest uppercase mb-4">
              Spørsmål {step} av 3
            </div>

            {/* Step 1 Content */}
            {step === 1 && (
              <div>
                <h2 className="text-2xl font-bold mb-6 leading-snug">Hva er din hudtype?</h2>
                <div className="space-y-3">
                  {[
                    { id: 'I', text: 'Hudtype I — Alltid brent, aldri brun', letter: 'A' },
                    { id: 'II', text: 'Hudtype II — Lett brent, litt brun', letter: 'B' },
                    { id: 'III', text: 'Hudtype III — Noen ganger brent, oftest brun', letter: 'C' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => handleSelect('hudtype', opt.id, 2)}
                      className="w-full text-left p-4 rounded-xl border-2 border-gray-100 hover:border-[#D4AF37] hover:bg-gray-50 transition-all flex items-center gap-4 group active:scale-[0.98]"
                    >
                      <div className="w-10 h-10 rounded-full bg-gray-100 group-hover:bg-[#D4AF37]/10 flex items-center justify-center font-bold text-[#D4AF37] text-lg shrink-0">
                        {opt.letter}
                      </div>
                      <span className="font-medium text-[15px]">{opt.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 2 Content */}
            {step === 2 && (
              <div>
                <h2 className="text-2xl font-bold mb-6 leading-snug">Har du hatt soleksem (polymorf lyseksem)?</h2>
                <div className="space-y-3">
                  {[
                    { id: 'Ja', text: 'Ja, plages av det', letter: 'A' },
                    { id: 'Nei', text: 'Nei, ikke at jeg vet om', letter: 'B' },
                    { id: 'Usikker', text: 'Usikker', letter: 'C' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => handleSelect('soleksem', opt.id, 3)}
                      className="w-full text-left p-4 rounded-xl border-2 border-gray-100 hover:border-[#D4AF37] hover:bg-gray-50 transition-all flex items-center gap-4 group active:scale-[0.98]"
                    >
                      <div className="w-10 h-10 rounded-full bg-gray-100 group-hover:bg-[#D4AF37]/10 flex items-center justify-center font-bold text-[#D4AF37] text-lg shrink-0">
                        {opt.letter}
                      </div>
                      <span className="font-medium text-[15px]">{opt.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 3 Content */}
            {step === 3 && (
              <div>
                <h2 className="text-2xl font-bold mb-6 leading-snug">Har du prøvd betakaroten-tilskudd tidligere?</h2>
                <div className="space-y-3">
                  {[
                    { id: 'Aldri', text: 'Aldri', letter: 'A' },
                    { id: 'Lite', text: 'Ja, fikk lite effekt', letter: 'B' },
                    { id: 'Oransje', text: 'Ja, fikk oransje skjær', letter: 'C' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => handleSelect('erfaring', opt.id, 4)}
                      className="w-full text-left p-4 rounded-xl border-2 border-gray-100 hover:border-[#D4AF37] hover:bg-gray-50 transition-all flex items-center gap-4 group active:scale-[0.98]"
                    >
                      <div className="w-10 h-10 rounded-full bg-gray-100 group-hover:bg-[#D4AF37]/10 flex items-center justify-center font-bold text-[#D4AF37] text-lg shrink-0">
                        {opt.letter}
                      </div>
                      <span className="font-medium text-[15px]">{opt.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 4: Results */}
        <div 
          className={`w-full mt-6 transition-all duration-500 origin-top ${
            step === 4 ? 'opacity-100 scale-y-100 relative z-10' : 'opacity-0 scale-y-95 pointer-events-none absolute z-0 h-0 overflow-hidden'
          }`}
        >
          {step === 4 && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-700 pb-20">
              <div className="flex items-center gap-2 mb-4 text-[#D4AF37] font-bold text-sm uppercase tracking-wider">
                <Check className="w-4 h-4" /> Din analyse er klar
              </div>
              
              <h2 className="text-2xl font-black mb-6 leading-tight">
                {generateHeadline()}
              </h2>

              <div className="bg-[#1A1A2E]/5 border-l-4 border-[#1A1A2E] p-5 rounded-r-xl mb-8">
                <p className="text-[15px] leading-relaxed text-gray-700">
                  {answers.hudtype === 'I' || answers.hudtype === 'II' ? 
                    'Din lyse hud produserer mindre melanin naturlig. Ved å tilføre høydosert betakaroten bygger du opp et lager i hudvevet, mens kobber aktiverer enzymet tyrosinase som er nødvendig for at huden skal få en dypere og mer varig farge når den eksponeres for sol.' : 
                    'Siden huden din allerede produserer melanin greit, vil Royal Tan fungere som en katalysator for å få fargen til å sitte dypere og vare lenger, samtidig som kobber booster tyrosinase-aktiviteten i cellene dine.'}
                  {answers.soleksem === 'Ja' && ' Spesielt for deg med soleksem-tendens vil kombinasjonen av vitamin C og E bidra til å beskytte cellene mot oksidativt stress, noe som gjør huden bedre rustet.'}
                </p>
              </div>

              <h3 className="text-xl font-bold mb-5 flex items-center gap-2">
                <ShieldCheck className="w-6 h-6 text-[#D4AF37]" />
                Royal Tan er tilpasset din profil
              </h3>

              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 mb-8">
                <ul className="space-y-4">
                  {[
                    { title: 'Betakaroten 20mg', desc: 'melaninproduksjon' },
                    { title: 'Kobber', desc: 'aktiverer tyrosinase' },
                    { title: 'Kollagen', desc: 'hudstruktur' },
                    { title: 'Biotin', desc: 'hårvekst' },
                    { title: 'Vitamin C', desc: 'antioksidant' }
                  ].map((item, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <div className="bg-[#D4AF37]/10 rounded-full p-1 mt-0.5 shrink-0">
                        <Check className="w-3.5 h-3.5 text-[#D4AF37]" />
                      </div>
                      <div>
                        <span className="font-bold text-[#1A1A2E]">{item.title}</span>
                        <span className="text-gray-500 ml-1">— {item.desc}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex justify-center mb-8 relative">
                <div className="absolute inset-0 bg-gradient-to-b from-transparent to-[#D4AF37]/10 rounded-full blur-2xl opacity-50"></div>
                <img 
                  src="/__mockup/images/bottle.png" 
                  alt="Royal Tan Bottle" 
                  className="w-48 relative z-10 drop-shadow-xl"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = "https://images.unsplash.com/photo-1620916566398-39f1143ab7be?auto=format&fit=crop&q=80&w=400";
                  }}
                />
              </div>

              <div className="bg-[#1A1A2E] text-white p-6 rounded-2xl text-center mb-6 shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 -mr-4 -mt-4 w-24 h-24 bg-[#D4AF37] rounded-full blur-3xl opacity-20"></div>
                
                <h4 className="font-medium text-gray-300 mb-4 text-sm uppercase tracking-wide">Basert på din profil anbefaler vi Royal Tan</h4>
                
                <button 
                  onClick={() => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' })}
                  className="w-full bg-[#D4AF37] hover:bg-[#c29e2f] text-[#1A1A2E] font-black text-xl py-5 px-6 rounded-xl shadow-[0_8px_20px_rgba(212,175,55,0.3)] transition-transform active:scale-[0.98]"
                >
                  Bestill nå — 249 kr
                </button>
                <p className="text-xs text-gray-400 mt-4 opacity-80">Ordinær pris 498 kr. Ingen bindingstid.</p>
              </div>

              <div className="bg-gray-50 p-5 rounded-xl border border-gray-100 mb-12">
                <div className="flex text-[#D4AF37] mb-2">
                  {[...Array(5)].map((_, i) => <Star key={i} className="w-4 h-4 fill-current" />)}
                </div>
                <p className="text-[14px] italic text-gray-700 mb-2">
                  "Første produkt som ga faktisk resultat på 8 uker. Pleier alltid å bli brent og aldri brun, men nå har jeg endelig fått farge som sitter."
                </p>
                <div className="text-xs font-bold text-[#1A1A2E]">
                  Lene A. <span className="font-normal text-gray-500">(hudtype II, soleksem)</span>
                </div>
              </div>

              {/* Order form stub */}
              <div id="order" className="bg-white border-2 border-[#1A1A2E] rounded-2xl p-6 mb-12">
                <h3 className="font-bold text-xl mb-4 text-center">Hvor skal vi sende pakken din?</h3>
                <div className="space-y-3">
                  <div className="h-12 bg-gray-50 border border-gray-200 rounded-lg flex items-center px-4 text-gray-400">Fornavn og etternavn</div>
                  <div className="h-12 bg-gray-50 border border-gray-200 rounded-lg flex items-center px-4 text-gray-400">E-postadresse</div>
                  <div className="h-12 bg-gray-50 border border-gray-200 rounded-lg flex items-center px-4 text-gray-400">Mobilnummer</div>
                  <button className="w-full bg-[#1A1A2E] text-white font-bold h-14 rounded-lg mt-2 flex items-center justify-center gap-2">
                    Fullfør bestilling <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="text-center">
                <button 
                  onClick={resetQuiz}
                  className="inline-flex items-center gap-2 text-gray-400 hover:text-[#1A1A2E] text-sm font-medium transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  Ta testen på nytt
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
