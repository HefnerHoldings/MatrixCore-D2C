import React, { useState } from 'react';
import { Star, Upload, ArrowRight, ArrowLeft, Video, Camera, Check, ChevronRight, Gift, Phone, Clock } from 'lucide-react';

export function StreamlinedFlow() {
  const [step, setStep] = useState(2);
  
  // Step 1 data (Pre-filled as requested)
  const [solbrunFarge, setSolbrunFarge] = useState(5);
  const [hudkvalitet, setHudkvalitet] = useState(4);
  const [resultathastighet, setResultathastighet] = useState('2-4 uker');
  const [besteMedRoyalTan, setBesteMedRoyalTan] = useState('Gløden kom veldig naturlig');

  // Step 2 data
  const [overallRating, setOverallRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('Veldig fornøyd');
  const [reviewContent, setReviewContent] = useState('Har brukt det i en måned og ser stor forskjell. Får mange komplimenter.');
  const [wouldRecommend, setWouldRecommend] = useState<boolean | null>(true);

  // Step 3 data
  const [bestillingsprosess, setBestillingsprosess] = useState(0);
  const [abonnementOpplevelse, setAbonnementOpplevelse] = useState(0);
  const [verdiForPengene, setVerdiForPengene] = useState(0);
  const [enkelABruke, setEnkelABruke] = useState(0);
  const [ekstraKommentar, setEkstraKommentar] = useState('');

  // Step 4 data
  const [includeVideo, setIncludeVideo] = useState(false);
  const [vgInterview, setVgInterview] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [contactTime, setContactTime] = useState('');

  const nextStep = () => setStep(Math.min(5, step + 1));
  const prevStep = () => setStep(Math.max(1, step - 1));

  const totalSteps = 5;
  const progress = (step / totalSteps) * 100;

  const StarRating = ({ value, onChange, size = 24 }: { value: number, onChange?: (val: number) => void, size?: number }) => (
    <div className="flex gap-1.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onChange && onChange(star)}
          className={`${onChange ? 'cursor-pointer' : 'cursor-default'} transition-all hover:scale-110 active:scale-95`}
          disabled={!onChange}
        >
          <Star
            size={size}
            className={`${
              star <= value 
                ? 'text-[#D4AF37] fill-[#D4AF37]' 
                : 'text-gray-200 fill-gray-100'
            } transition-colors`}
          />
        </button>
      ))}
    </div>
  );

  const StepHeader = ({ title, subtitle }: { title: string, subtitle?: string }) => (
    <div className="mb-6">
      <h2 className="text-xl font-['Playfair_Display'] text-[#1C1C1C] font-semibold">{title}</h2>
      {subtitle && <p className="text-gray-500 text-sm mt-1">{subtitle}</p>}
    </div>
  );

  return (
    <div className="min-h-[100dvh] bg-white font-sans text-[#1C1C1C] w-full max-w-[420px] mx-auto relative flex flex-col shadow-2xl overflow-x-hidden">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white/90 backdrop-blur-md border-b border-gray-100 px-6 py-4 flex flex-col gap-3">
        <div className="flex justify-between items-center">
          <div className="text-lg font-['Playfair_Display'] tracking-wide font-bold">
            <span className="text-[#1C1C1C]">ROYAL</span><span className="text-[#D4AF37]">TAN</span>
          </div>
          <div className="text-xs font-medium text-gray-400 bg-gray-50 px-2.5 py-1 rounded-full">
            Steg {step} av {totalSteps}
          </div>
        </div>
        {/* Progress Bar */}
        <div className="h-1.5 bg-gray-100 rounded-full w-full overflow-hidden">
          <div 
            className="h-full bg-[#1C1C1C] rounded-full transition-all duration-500 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 px-6 py-8 overflow-y-auto">
        
        {/* STEP 1 */}
        {step === 1 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-300">
            <StepHeader 
              title="Produktopplevelse" 
              subtitle="Fortell oss hva du likte best. Vi verdsetter din ærlige mening." 
            />
            
            <div className="space-y-6">
              <div className="bg-gray-50 rounded-2xl p-5 space-y-3">
                <label className="block text-sm font-medium text-gray-700">Hvor fornøyd er du med den solbrune fargen?</label>
                <StarRating value={solbrunFarge} onChange={setSolbrunFarge} size={28} />
              </div>

              <div className="bg-gray-50 rounded-2xl p-5 space-y-3">
                <label className="block text-sm font-medium text-gray-700">Merker du forskjell på hudkvaliteten?</label>
                <StarRating value={hudkvalitet} onChange={setHudkvalitet} size={28} />
              </div>

              <div className="space-y-3">
                <label className="block text-sm font-medium text-gray-700">Hvor raskt merket du resultater?</label>
                <div className="grid grid-cols-2 gap-3">
                  {['Innen 1 uke', '1-2 uker', '2-4 uker', 'Over 4 uker'].map((opt) => (
                    <button
                      key={opt}
                      onClick={() => setResultathastighet(opt)}
                      className={`py-3 px-4 rounded-xl text-sm font-medium transition-all ${
                        resultathastighet === opt 
                          ? 'bg-[#1C1C1C] text-white shadow-md' 
                          : 'bg-white border border-gray-200 text-gray-600 hover:border-[#1C1C1C]'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="block text-sm font-medium text-gray-700">Hva var det BESTE med Ditt Produkt?</label>
                <textarea 
                  className="w-full bg-gray-50 border-transparent focus:bg-white focus:border-[#1C1C1C] focus:ring-0 rounded-xl p-4 text-sm min-h-[100px] transition-all"
                  placeholder="Skriv noen ord..."
                  value={besteMedRoyalTan}
                  onChange={(e) => setBesteMedRoyalTan(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2 */}
        {step === 2 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-300">
            <StepHeader 
              title="Totalvurdering" 
              subtitle="Takk for at du delte opplevelsen. Hvordan vil du oppsummere det hele?" 
            />

            <div className="space-y-8">
              <div className="flex flex-col items-center justify-center bg-gray-50 rounded-3xl py-8 gap-3 border border-gray-100">
                <label className="text-sm font-medium text-gray-600 uppercase tracking-widest">Din vurdering</label>
                <StarRating value={overallRating} onChange={setOverallRating} size={40} />
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide">Tittel på anmeldelse</label>
                  <input 
                    type="text" 
                    className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl px-4 py-3.5 text-sm transition-all"
                    placeholder="Oppsummer opplevelsen din..."
                    value={reviewTitle}
                    onChange={(e) => setReviewTitle(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide">Skriftlig anmeldelse</label>
                  <textarea 
                    className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl px-4 py-3.5 text-sm min-h-[120px] transition-all"
                    placeholder="Fortell litt mer i detalj..."
                    value={reviewContent}
                    onChange={(e) => setReviewContent(e.target.value)}
                  />
                </div>
              </div>

              <div className="bg-gray-50 rounded-2xl p-5 border border-gray-100 flex items-center justify-between">
                <span className="text-sm font-medium text-gray-700">Ville du anbefalt Ditt Produkt til en venn?</span>
                <div className="flex bg-gray-200 rounded-full p-1">
                  <button 
                    onClick={() => setWouldRecommend(true)}
                    className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all ${wouldRecommend === true ? 'bg-white text-[#1C1C1C] shadow-sm' : 'text-gray-500'}`}
                  >
                    Ja
                  </button>
                  <button 
                    onClick={() => setWouldRecommend(false)}
                    className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all ${wouldRecommend === false ? 'bg-white text-[#1C1C1C] shadow-sm' : 'text-gray-500'}`}
                  >
                    Nei
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide">Last opp bilder (valgfritt)</label>
                <div className="border-2 border-dashed border-gray-200 rounded-2xl p-8 flex flex-col items-center justify-center text-center bg-gray-50/50 cursor-pointer hover:bg-gray-50 transition-colors">
                  <Camera className="text-gray-400 mb-3" size={28} />
                  <p className="text-sm font-medium text-gray-700">Trykk her eller dra bilder hit</p>
                  <p className="text-xs text-gray-400 mt-1">Maks 5 bilder (JPG, PNG, WebP)</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3 */}
        {step === 3 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-300">
            <StepHeader 
              title="Kundeservice & Abonnement" 
              subtitle="Vi ønsker alltid å bli bedre. Hvordan var din opplevelse med oss?" 
            />

            <div className="space-y-5">
              {[
                { label: 'Hvordan opplevde du bestillingsprosessen?', val: bestillingsprosess, set: setBestillingsprosess },
                { label: 'Hvordan er din opplevelse med abonnementet?', val: abonnementOpplevelse, set: setAbonnementOpplevelse },
                { label: 'Verdi for pengene?', val: verdiForPengene, set: setVerdiForPengene },
                { label: 'Enkel å bruke (tabletter)?', val: enkelABruke, set: setEnkelABruke },
              ].map((item, idx) => (
                <div key={idx} className="bg-white border border-gray-100 shadow-sm rounded-2xl p-5 flex flex-col gap-3">
                  <label className="text-sm font-medium text-gray-700">{item.label}</label>
                  <StarRating value={item.val} onChange={item.set} size={26} />
                </div>
              ))}

              <div className="space-y-2 mt-4">
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide">Ekstra kommentarer (Valgfritt)</label>
                <textarea 
                  className="w-full bg-gray-50 border-transparent focus:bg-white focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl p-4 text-sm min-h-[100px] transition-all"
                  placeholder="Har du noe mer på hjertet angående vår service?"
                  value={ekstraKommentar}
                  onChange={(e) => setEkstraKommentar(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 4 */}
        {step === 4 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-300">
            <StepHeader 
              title="Ekstra muligheter" 
              subtitle="Som takk for din tilbakemelding ønsker vi å gi deg noe tilbake." 
            />

            <div className="space-y-6">
              {/* Tekst anmeldelse belønning */}
              <div className="bg-[#1C1C1C] text-white rounded-2xl p-6 relative overflow-hidden">
                <div className="absolute right-[-20px] top-[-20px] opacity-10">
                  <Gift size={120} />
                </div>
                <div className="relative z-10 flex flex-col gap-1">
                  <span className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">Opptjent belønning</span>
                  <h3 className="text-2xl font-bold">100 kr gavekort</h3>
                  <p className="text-sm text-gray-400 mt-2">For din tekstanmeldelse. Kan brukes hos Ditt Selskap & Virena.</p>
                </div>
              </div>

              {/* Video anmeldelse tilbud */}
              <div className={`border-2 rounded-2xl transition-all duration-300 ${includeVideo ? 'border-[#D4AF37] bg-orange-50/30' : 'border-gray-100 bg-white'}`}>
                <div className="p-6 cursor-pointer" onClick={() => setIncludeVideo(!includeVideo)}>
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex gap-3">
                      <div className={`p-2.5 rounded-xl ${includeVideo ? 'bg-[#D4AF37] text-white' : 'bg-gray-100 text-gray-500'}`}>
                        <Video size={20} />
                      </div>
                      <div>
                        <h4 className="font-semibold text-gray-900">Lag en videoanmeldelse</h4>
                        <p className="text-sm text-[#D4AF37] font-medium mt-0.5">Øk til 500 kr gavekort</p>
                      </div>
                    </div>
                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${includeVideo ? 'border-[#D4AF37] bg-[#D4AF37]' : 'border-gray-300'}`}>
                      {includeVideo && <Check size={14} className="text-white" />}
                    </div>
                  </div>
                  <p className="text-sm text-gray-500 leading-relaxed">
                    Last opp en kort video (30-120 sek) hvor du forteller om din opplevelse. 
                  </p>
                </div>

                {includeVideo && (
                  <div className="px-6 pb-6 pt-2 animate-in slide-in-from-top-2">
                    <div className="bg-white rounded-xl border border-gray-200 p-6 flex flex-col items-center justify-center text-center hover:border-[#D4AF37] transition-colors cursor-pointer border-dashed">
                      <Upload className="text-[#D4AF37] mb-2" size={24} />
                      <p className="text-sm font-medium text-gray-900">Last opp videofil</p>
                      <p className="text-xs text-gray-500 mt-1">MP4, maks 200 MB</p>
                    </div>
                    <div className="mt-4 bg-orange-50/50 rounded-lg p-3 text-xs text-gray-600 space-y-1.5 border border-orange-100">
                      <p className="font-medium text-gray-800">Tips for godkjenning:</p>
                      <ul className="list-disc pl-4 space-y-1">
                        <li>Vis ansiktet ditt og snakk tydelig</li>
                        <li>Fortell om din ærlige opplevelse</li>
                      </ul>
                      <p className="text-[10px] text-gray-400 mt-2 italic">Videoen vurderes av AI for å sikre en upartisk anmeldelse.</p>
                    </div>
                  </div>
                )}
              </div>

              {/* VG Intervju */}
              <div className={`border-2 rounded-2xl transition-all duration-300 ${vgInterview ? 'border-[#1C1C1C] bg-gray-50' : 'border-gray-100 bg-white'}`}>
                <div className="p-6 cursor-pointer" onClick={() => setVgInterview(!vgInterview)}>
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-semibold text-gray-900">Bli med i et VG-intervju?</h4>
                      <p className="text-sm text-gray-500 mt-1">Del din historie i Norges største avis.</p>
                      <div className="mt-3 inline-block bg-gray-900 text-white text-xs px-3 py-1.5 rounded-full font-medium tracking-wide">
                        Belønning: 5000 kr / Årsforbruk
                      </div>
                    </div>
                    <div className={`w-12 h-6 rounded-full transition-colors relative mt-1 ${vgInterview ? 'bg-[#1C1C1C]' : 'bg-gray-200'}`}>
                      <div className={`absolute top-1 bg-white w-4 h-4 rounded-full transition-transform ${vgInterview ? 'left-7' : 'left-1'}`} />
                    </div>
                  </div>
                </div>

                {vgInterview && (
                  <div className="px-6 pb-6 animate-in slide-in-from-top-2 space-y-4">
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-1.5"><Phone size={14}/> Telefonnummer</label>
                      <input 
                        type="tel" 
                        className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl px-4 py-3 text-sm transition-all"
                        placeholder="+47 ••• •• •••"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-1.5"><Clock size={14}/> Foretrukket kontakttid</label>
                      <input 
                        type="text" 
                        className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl px-4 py-3 text-sm transition-all"
                        placeholder="F.eks. Hverdager etter kl 16"
                        value={contactTime}
                        onChange={(e) => setContactTime(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STEP 5 */}
        {step === 5 && (
          <div className="animate-in fade-in slide-in-from-right-4 duration-300">
            <StepHeader 
              title="Oppsummering" 
              subtitle="Se over svarene dine før du sender inn." 
            />

            <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100 space-y-6">
              
              <div className="flex justify-between items-start pb-5 border-b border-gray-200">
                <div>
                  <p className="text-sm font-medium text-gray-500 mb-1">Totalvurdering</p>
                  <StarRating value={overallRating} size={18} />
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-gray-500 mb-1">Anbefaler</p>
                  <p className="text-sm font-semibold text-gray-900">{wouldRecommend ? 'Ja' : 'Nei'}</p>
                </div>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 mb-2">Din erfaring</p>
                <p className="text-sm text-gray-800 leading-relaxed font-medium">"{reviewTitle}"</p>
                <p className="text-sm text-gray-600 leading-relaxed mt-1">{reviewContent}</p>
              </div>

              <div className="bg-white rounded-xl p-4 border border-gray-100 flex items-center justify-between shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="bg-[#D4AF37]/10 p-2 rounded-lg">
                    <Gift className="text-[#D4AF37]" size={20} />
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 font-medium">Din belønning</p>
                    <p className="text-sm font-bold text-[#1C1C1C]">{includeVideo ? '500 kr' : '100 kr'} gavekort</p>
                  </div>
                </div>
                {vgInterview && (
                  <div className="text-right">
                    <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wider">Ekstra</p>
                    <p className="text-xs font-semibold text-gray-900 mt-0.5">VG-Kandidat</p>
                  </div>
                )}
              </div>

              <p className="text-[10px] text-gray-400 text-center uppercase tracking-wide leading-relaxed">
                Alle anmeldelser vurderes av AI for en upartisk gjennomgang. Ved innsending godtar du våre vilkår.
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Footer Navigation */}
      <footer className="p-6 border-t border-gray-100 bg-white">
        <div className="flex gap-3">
          {step > 1 && (
            <button 
              onClick={prevStep}
              className="px-5 py-3.5 rounded-xl font-medium text-gray-600 bg-gray-50 hover:bg-gray-100 transition-colors flex items-center justify-center"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          
          <button 
            onClick={() => {
              if (step < totalSteps) nextStep();
              else alert('Anmeldelse sendt!');
            }}
            className="flex-1 bg-[#1C1C1C] text-white py-3.5 px-6 rounded-xl font-semibold flex items-center justify-center gap-2 hover:bg-black transition-colors shadow-lg shadow-black/10 active:scale-[0.98]"
          >
            {step === totalSteps ? 'Send anmeldelse' : 'Neste steg'}
            {step < totalSteps && <ArrowRight size={18} />}
          </button>
        </div>
      </footer>
    </div>
  );
}
