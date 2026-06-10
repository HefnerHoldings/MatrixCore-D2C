import React, { useState } from 'react';
import { Star, Upload, ArrowRight, ArrowLeft, Video, Camera, Check, Gift, Phone, Clock } from 'lucide-react';

export function StreamlinedDesktop() {
  const [step, setStep] = useState(2);
  
  // Step 1 data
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

  const totalSteps = 5;

  const nextStep = () => setStep(Math.min(totalSteps, step + 1));
  const prevStep = () => setStep(Math.max(1, step - 1));

  const steps = [
    { id: 1, title: 'Produktopplevelse' },
    { id: 2, title: 'Totalvurdering' },
    { id: 3, title: 'Service & Abonnement' },
    { id: 4, title: 'Ekstra muligheter' },
    { id: 5, title: 'Oppsummering' },
  ];

  const StarRating = ({ value, onChange, size = 24 }: { value: number, onChange?: (val: number) => void, size?: number }) => (
    <div className="flex gap-2">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onChange && onChange(star)}
          className={`${onChange ? 'cursor-pointer hover:scale-110' : 'cursor-default'} transition-all active:scale-95`}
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

  return (
    <div className="min-h-[100dvh] bg-[#FAFAFA] font-sans text-[#1C1C1C] flex justify-center items-center p-8 w-full">
      <div className="w-full max-w-[1280px] bg-white rounded-3xl shadow-xl overflow-hidden flex min-h-[800px]">
        
        {/* Left Sidebar - Progress Rail & Imagery */}
        <div className="w-[380px] bg-[#1C1C1C] text-white flex flex-col relative shrink-0">
          <div className="absolute inset-0 z-0 opacity-40">
            <img 
              src="/__mockup/images/summer-poolside-luxury.png" 
              alt="Poolside Luxury" 
              className="w-full h-full object-cover object-center mix-blend-overlay"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/80 via-[#1C1C1C]/90 to-[#1C1C1C] z-10" />
          </div>

          <div className="relative z-20 p-12 flex flex-col h-full">
            <div className="text-2xl font-['Playfair_Display'] tracking-wider font-bold mb-16">
              <span>ROYAL</span><span className="text-[#D4AF37]">TAN</span>
            </div>

            <div className="flex-1 flex flex-col justify-center">
              <div className="space-y-8 relative">
                {/* Progress line connecting the dots */}
                <div className="absolute left-[11px] top-4 bottom-4 w-px bg-gray-800" />
                <div 
                  className="absolute left-[11px] top-4 w-px bg-[#D4AF37] transition-all duration-500 ease-out" 
                  style={{ height: `calc(${((step - 1) / (totalSteps - 1)) * 100}% - 32px)` }}
                />

                {steps.map((s) => (
                  <div key={s.id} className="flex items-center gap-6 relative z-10">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors duration-300 ${
                      step === s.id 
                        ? 'bg-[#D4AF37] ring-4 ring-[#D4AF37]/20 text-white'
                        : step > s.id 
                          ? 'bg-[#D4AF37] text-white'
                          : 'bg-gray-800 text-gray-500'
                    }`}>
                      {step > s.id ? <Check size={12} strokeWidth={3} /> : <div className={`w-2 h-2 rounded-full ${step === s.id ? 'bg-white' : 'bg-gray-600'}`} />}
                    </div>
                    <div className={`text-sm transition-colors duration-300 ${
                      step === s.id ? 'text-white font-medium' : step > s.id ? 'text-gray-300' : 'text-gray-500'
                    }`}>
                      {s.title}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-auto pt-12">
              <div className="text-xs text-gray-400 leading-relaxed font-light">
                Din tilbakemelding hjelper oss med å perfeksjonere vår formel for den ultimate gylne gløden.
              </div>
            </div>
          </div>
        </div>

        {/* Right Content Area */}
        <div className="flex-1 flex flex-col bg-white relative">
          
          <main className="flex-1 overflow-y-auto px-16 py-12 flex flex-col justify-center">
            <div className="max-w-[640px] w-full mx-auto">
              
              {step === 1 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="mb-10">
                    <h1 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C] mb-3">Produktopplevelse</h1>
                    <p className="text-gray-500 text-lg">Hva synes du om resultatene med Ditt Produkt?</p>
                  </div>

                  <div className="space-y-8">
                    <div className="bg-gray-50/80 rounded-2xl p-8 border border-gray-100 hover:border-gray-200 transition-colors">
                      <label className="block text-base font-medium text-gray-800 mb-4">Hvor fornøyd er du med den solbrune fargen?</label>
                      <StarRating value={solbrunFarge} onChange={setSolbrunFarge} size={32} />
                    </div>

                    <div className="bg-gray-50/80 rounded-2xl p-8 border border-gray-100 hover:border-gray-200 transition-colors">
                      <label className="block text-base font-medium text-gray-800 mb-4">Merker du forskjell på hudkvaliteten?</label>
                      <StarRating value={hudkvalitet} onChange={setHudkvalitet} size={32} />
                    </div>

                    <div className="space-y-4">
                      <label className="block text-base font-medium text-gray-800">Hvor raskt merket du resultater?</label>
                      <div className="grid grid-cols-4 gap-4">
                        {['Innen 1 uke', '1-2 uker', '2-4 uker', 'Over 4 uker'].map((opt) => (
                          <button
                            key={opt}
                            onClick={() => setResultathastighet(opt)}
                            className={`py-4 px-4 rounded-xl text-sm font-medium transition-all ${
                              resultathastighet === opt 
                                ? 'bg-[#1C1C1C] text-white shadow-lg' 
                                : 'bg-white border border-gray-200 text-gray-600 hover:border-[#1C1C1C]'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-4">
                      <label className="block text-base font-medium text-gray-800">Hva var det BESTE med Ditt Produkt?</label>
                      <textarea 
                        className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl p-5 text-base min-h-[140px] transition-all resize-none shadow-sm"
                        placeholder="Del din opplevelse her..."
                        value={besteMedRoyalTan}
                        onChange={(e) => setBesteMedRoyalTan(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="flex gap-8 mb-10">
                    <div className="flex-1">
                      <h1 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C] mb-3">Din totalvurdering</h1>
                      <p className="text-gray-500 text-lg">Oppsummer din opplevelse med Ditt Produkt.</p>
                    </div>
                    <img 
                      src="/__mockup/images/golden-skin-closeup.png" 
                      alt="Golden Skin" 
                      className="w-24 h-24 rounded-full object-cover shadow-md shrink-0"
                    />
                  </div>

                  <div className="space-y-10">
                    <div className="flex flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white rounded-3xl py-12 gap-4 border border-gray-100 shadow-sm">
                      <label className="text-sm font-medium text-gray-500 uppercase tracking-widest">Din vurdering</label>
                      <StarRating value={overallRating} onChange={setOverallRating} size={48} />
                    </div>

                    <div className="space-y-6">
                      <div className="space-y-3">
                        <label className="block text-sm font-semibold text-gray-600 uppercase tracking-wide">Tittel på anmeldelse</label>
                        <input 
                          type="text" 
                          className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl px-5 py-4 text-base transition-all shadow-sm"
                          placeholder="F.eks: Den beste brunfargen jeg har hatt!"
                          value={reviewTitle}
                          onChange={(e) => setReviewTitle(e.target.value)}
                        />
                      </div>

                      <div className="space-y-3">
                        <label className="block text-sm font-semibold text-gray-600 uppercase tracking-wide">Skriftlig anmeldelse</label>
                        <textarea 
                          className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl px-5 py-4 text-base min-h-[160px] transition-all resize-none shadow-sm"
                          placeholder="Fortell litt mer i detalj om resultatene du fikk..."
                          value={reviewContent}
                          onChange={(e) => setReviewContent(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-8 bg-gray-50/80 rounded-2xl p-6 border border-gray-100">
                      <div className="flex-1">
                        <span className="text-base font-medium text-gray-800 block">Ville du anbefalt Ditt Produkt til en venn?</span>
                      </div>
                      <div className="flex bg-gray-200 rounded-full p-1.5 shrink-0">
                        <button 
                          onClick={() => setWouldRecommend(true)}
                          className={`px-8 py-2.5 rounded-full text-sm font-bold transition-all ${wouldRecommend === true ? 'bg-white text-[#1C1C1C] shadow-md' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                          Ja
                        </button>
                        <button 
                          onClick={() => setWouldRecommend(false)}
                          className={`px-8 py-2.5 rounded-full text-sm font-bold transition-all ${wouldRecommend === false ? 'bg-white text-[#1C1C1C] shadow-md' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                          Nei
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <label className="block text-sm font-semibold text-gray-600 uppercase tracking-wide">Last opp bilder (valgfritt)</label>
                      <div className="border-2 border-dashed border-gray-200 rounded-2xl p-10 flex flex-col items-center justify-center text-center bg-gray-50/50 hover:bg-gray-50 hover:border-gray-300 transition-colors group cursor-pointer">
                        <div className="bg-white p-4 rounded-full shadow-sm mb-4 group-hover:scale-105 transition-transform">
                          <Camera className="text-[#D4AF37]" size={32} />
                        </div>
                        <p className="text-base font-medium text-gray-800">Dra og slipp bilder her, eller trykk for å laste opp</p>
                        <p className="text-sm text-gray-500 mt-2">Maks 5 bilder (JPG, PNG, WebP)</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="mb-10">
                    <h1 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C] mb-3">Kundeservice & Abonnement</h1>
                    <p className="text-gray-500 text-lg">Hvordan var opplevelsen med levering og bruk?</p>
                  </div>

                  <div className="space-y-6">
                    {[
                      { label: 'Hvordan opplevde du bestillingsprosessen?', val: bestillingsprosess, set: setBestillingsprosess },
                      { label: 'Hvordan er din opplevelse med abonnementet?', val: abonnementOpplevelse, set: setAbonnementOpplevelse },
                      { label: 'Verdi for pengene?', val: verdiForPengene, set: setVerdiForPengene },
                      { label: 'Enkel å bruke (tabletter)?', val: enkelABruke, set: setEnkelABruke },
                    ].map((item, idx) => (
                      <div key={idx} className="bg-white border border-gray-100 shadow-sm hover:shadow-md transition-shadow rounded-2xl p-6 flex items-center justify-between">
                        <label className="text-base font-medium text-gray-800">{item.label}</label>
                        <StarRating value={item.val} onChange={item.set} size={28} />
                      </div>
                    ))}

                    <div className="space-y-3 pt-6">
                      <label className="block text-sm font-semibold text-gray-600 uppercase tracking-wide">Ekstra kommentarer (Valgfritt)</label>
                      <textarea 
                        className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-1 focus:ring-[#1C1C1C] rounded-xl p-5 text-base min-h-[140px] transition-all resize-none shadow-sm"
                        placeholder="Har du noe mer på hjertet angående vår service, abonnement eller levering?"
                        value={ekstraKommentar}
                        onChange={(e) => setEkstraKommentar(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="mb-10">
                    <h1 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C] mb-3">Ekstra muligheter</h1>
                    <p className="text-gray-500 text-lg">Lås opp større belønninger ved å dele litt mer.</p>
                  </div>

                  <div className="space-y-6">
                    {/* Tekst anmeldelse belønning */}
                    <div className="bg-[#1C1C1C] text-white rounded-3xl p-8 relative overflow-hidden flex items-center justify-between">
                      <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-gradient-to-l from-[#D4AF37]/20 to-transparent pointer-events-none" />
                      <div className="absolute -right-8 -top-8 opacity-10 pointer-events-none">
                        <Gift size={160} />
                      </div>
                      
                      <div className="relative z-10">
                        <span className="text-sm font-bold text-[#D4AF37] uppercase tracking-widest mb-2 block">Allerede opptjent</span>
                        <h3 className="text-3xl font-['Playfair_Display'] font-bold mb-2">100 kr gavekort</h3>
                        <p className="text-base text-gray-400">For din skriftlige anmeldelse. Gyldig hos Ditt Selskap & Virena.</p>
                      </div>
                      
                      <div className="relative z-10 bg-white/10 p-4 rounded-full backdrop-blur-sm">
                        <Check size={32} className="text-[#D4AF37]" />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-6">
                      {/* Video anmeldelse tilbud */}
                      <div className={`border-2 rounded-3xl transition-all duration-300 flex flex-col h-full ${includeVideo ? 'border-[#D4AF37] bg-orange-50/30' : 'border-gray-100 bg-white hover:border-gray-200'}`}>
                        <div className="p-8 cursor-pointer flex-1 flex flex-col" onClick={() => setIncludeVideo(!includeVideo)}>
                          <div className="flex justify-between items-start mb-6">
                            <div className={`p-4 rounded-2xl ${includeVideo ? 'bg-[#D4AF37] text-white' : 'bg-gray-100 text-gray-600'}`}>
                              <Video size={28} />
                            </div>
                            <div className={`w-8 h-8 rounded-full border-2 flex items-center justify-center transition-colors ${includeVideo ? 'border-[#D4AF37] bg-[#D4AF37]' : 'border-gray-300'}`}>
                              {includeVideo && <Check size={18} className="text-white" />}
                            </div>
                          </div>
                          
                          <div className="mb-4">
                            <h4 className="text-xl font-bold text-gray-900 mb-2">Lag en videoanmeldelse</h4>
                            <div className="inline-block bg-orange-100 text-[#D4AF37] text-sm font-bold px-3 py-1 rounded-lg mb-4">
                              Øk til 500 kr gavekort
                            </div>
                            <p className="text-base text-gray-600 leading-relaxed">
                              Last opp en kort video (30-120 sek) hvor du forteller om din opplevelse med produktet.
                            </p>
                          </div>
                          
                          {includeVideo && (
                            <div className="mt-auto pt-6 border-t border-gray-200/60 animate-in slide-in-from-top-2">
                              <div className="bg-white rounded-xl border border-gray-200 p-6 flex flex-col items-center justify-center text-center hover:border-[#D4AF37] transition-colors cursor-pointer border-dashed mb-4">
                                <Upload className="text-[#D4AF37] mb-3" size={24} />
                                <p className="text-sm font-medium text-gray-900">Last opp videofil (Maks 200 MB)</p>
                              </div>
                              <p className="text-[11px] text-gray-400 text-center italic">Videoen vurderes automatisk av AI.</p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* VG Intervju */}
                      <div className={`border-2 rounded-3xl transition-all duration-300 flex flex-col h-full ${vgInterview ? 'border-[#1C1C1C] bg-gray-50' : 'border-gray-100 bg-white hover:border-gray-200'}`}>
                        <div className="p-8 cursor-pointer flex-1 flex flex-col" onClick={() => setVgInterview(!vgInterview)}>
                          <div className="flex justify-between items-start mb-6">
                            <div className={`p-4 rounded-2xl ${vgInterview ? 'bg-[#1C1C1C] text-white' : 'bg-gray-100 text-gray-600'}`}>
                              <span className="font-['Playfair_Display'] font-bold text-xl italic">VG</span>
                            </div>
                            <div className={`w-14 h-8 rounded-full transition-colors relative flex-shrink-0 ${vgInterview ? 'bg-[#1C1C1C]' : 'bg-gray-200'}`}>
                              <div className={`absolute top-1 bg-white w-6 h-6 rounded-full transition-transform shadow-sm ${vgInterview ? 'left-7' : 'left-1'}`} />
                            </div>
                          </div>
                          
                          <div className="mb-4">
                            <h4 className="text-xl font-bold text-gray-900 mb-2">Bli med i et VG-intervju?</h4>
                            <div className="inline-block bg-gray-200 text-gray-800 text-sm font-bold px-3 py-1 rounded-lg mb-4">
                              5000 kr / Årsforbruk
                            </div>
                            <p className="text-base text-gray-600 leading-relaxed">
                              Del din historie og resultater med Ditt Produkt i en stor artikkel i Norges største avis.
                            </p>
                          </div>

                          {vgInterview && (
                            <div className="mt-auto pt-6 border-t border-gray-200/60 animate-in slide-in-from-top-2 space-y-4" onClick={(e) => e.stopPropagation()}>
                              <div className="space-y-2">
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2"><Phone size={14}/> Ditt telefonnummer</label>
                                <input 
                                  type="tel" 
                                  className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-2 focus:ring-[#1C1C1C] focus:ring-offset-1 rounded-xl px-4 py-3 text-sm transition-all"
                                  placeholder="+47 ••• •• •••"
                                  value={phoneNumber}
                                  onChange={(e) => setPhoneNumber(e.target.value)}
                                />
                              </div>
                              <div className="space-y-2">
                                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-2"><Clock size={14}/> Når passer det å ringe?</label>
                                <input 
                                  type="text" 
                                  className="w-full bg-white border border-gray-200 focus:border-[#1C1C1C] focus:ring-2 focus:ring-[#1C1C1C] focus:ring-offset-1 rounded-xl px-4 py-3 text-sm transition-all"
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
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="mb-10">
                    <h1 className="text-3xl font-['Playfair_Display'] text-[#1C1C1C] mb-3">Takk for at du deler</h1>
                    <p className="text-gray-500 text-lg">Se over din anmeldelse før du sender den inn.</p>
                  </div>

                  <div className="bg-gray-50 rounded-3xl p-10 border border-gray-100 shadow-sm space-y-10 relative overflow-hidden">
                    <div className="absolute right-0 top-0 w-64 h-64 bg-gradient-to-bl from-[#D4AF37]/5 to-transparent pointer-events-none rounded-bl-full" />
                    
                    <div className="flex justify-between items-start pb-8 border-b border-gray-200 relative z-10">
                      <div>
                        <p className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-3">Din Totalvurdering</p>
                        <div className="flex items-center gap-4">
                          <StarRating value={overallRating} size={28} />
                          <span className="text-xl font-bold text-gray-900">{overallRating}/5</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-2">Anbefaler til venn</p>
                        <div className={`inline-flex items-center justify-center px-4 py-1.5 rounded-full font-bold text-sm ${wouldRecommend ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                          {wouldRecommend ? 'Ja, absolutt' : 'Nei'}
                        </div>
                      </div>
                    </div>

                    <div className="relative z-10">
                      <p className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-4">Din anmeldelse</p>
                      <h3 className="text-2xl font-['Playfair_Display'] font-bold text-gray-900 mb-3">"{reviewTitle}"</h3>
                      <p className="text-lg text-gray-600 leading-relaxed max-w-[500px]">{reviewContent}</p>
                    </div>

                    <div className="bg-white rounded-2xl p-6 border border-gray-100 flex items-center justify-between shadow-sm relative z-10">
                      <div className="flex items-center gap-5">
                        <div className="bg-[#1C1C1C] p-4 rounded-xl text-[#D4AF37]">
                          <Gift size={28} />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-1">Total Belønning</p>
                          <p className="text-2xl font-bold text-[#1C1C1C]">{includeVideo ? '500 kr' : '100 kr'} gavekort</p>
                        </div>
                      </div>
                      {vgInterview && (
                        <div className="text-right flex flex-col items-end">
                          <div className="bg-[#D4AF37] text-white text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded mb-1">Bonus</div>
                          <p className="text-sm font-bold text-gray-900">VG-Kandidat</p>
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-gray-400 text-center uppercase tracking-wide leading-relaxed font-medium pt-2">
                      Ved å sende inn godtar du våre vilkår for kundeanmeldelser. Alle anmeldelser kvalitetskontrolleres av AI.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </main>

          {/* Footer Controls */}
          <footer className="border-t border-gray-100 bg-white p-8 px-16 flex justify-between items-center shrink-0">
            <button 
              onClick={prevStep}
              disabled={step === 1}
              className={`px-8 py-4 rounded-xl font-bold text-base transition-all flex items-center gap-3 ${
                step > 1 
                  ? 'text-gray-600 bg-gray-50 hover:bg-gray-100 hover:text-gray-900 cursor-pointer' 
                  : 'text-gray-300 bg-transparent cursor-not-allowed'
              }`}
            >
              <ArrowLeft size={20} />
              Tilbake
            </button>
            
            <button 
              onClick={() => {
                if (step < totalSteps) nextStep();
                else alert('Anmeldelse sendt! Tusen takk.');
              }}
              className="bg-[#1C1C1C] text-white py-4 px-10 rounded-xl font-bold text-base flex items-center gap-3 hover:bg-black hover:shadow-xl hover:-translate-y-0.5 transition-all shadow-lg active:scale-95"
            >
              {step === totalSteps ? 'Send inn anmeldelse' : 'Neste steg'}
              {step < totalSteps && <ArrowRight size={20} />}
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
