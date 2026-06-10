import { useState } from "react";
import { Star, CheckCircle, Upload, X, Quote, ThumbsUp, ShoppingCart, Pen, Sun, Sparkles, Droplets, Gem, Video, Gift, FileVideo, Camera } from "lucide-react";

function StarRating({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star key={star} size={size} className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-300"} />
      ))}
    </div>
  );
}

function AttributeBarometer({ label, value, max = 5 }: { label: string; value: number; max?: number }) {
  const percentage = (value / max) * 100;
  return (
    <div className="flex items-center gap-3">
      <span className="w-32 text-stone-500 text-sm">{label}</span>
      <div className="flex-1 h-2 bg-stone-200 rounded-full overflow-hidden">
        <div className="h-full bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] rounded-full" style={{ width: `${percentage}%` }} />
      </div>
      <span className="w-10 text-right text-sm font-medium text-[#D4AF37]">{value.toFixed(1)}</span>
    </div>
  );
}

const MOCK_REVIEWS = [
  { id: "1", customerName: "Kristine S.", rating: 5, title: "Fantastisk resultat!", content: "Etter 3 uker med Ditt Produkt merker jeg en tydelig forskjell. Huden har fått en naturlig, gylden glød som ser sunn og fin ut. Anbefaler sterkt!", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 5, helpfulCount: 12, createdAt: "2026-03-15", hasVideo: false },
  { id: "2", customerName: "Thomas M.", rating: 4, title: "God start", content: "Har brukt produktet i to uker nå. Merker at huden ser sunnere ut, men gløden har ikke kommet helt ennå. Gir det litt mer tid.", verifiedPurchase: true, gyllenGlod: 3, hudkvalitet: 4, opplevdVerdi: 4, helpfulCount: 5, createdAt: "2026-03-20", hasVideo: true },
  { id: "3", customerName: "Ida K.", rating: 5, title: "Beste tilskuddet!", content: "Har prøvd mange betakarotentilskudd, men Ditt Produkt er det beste. Magen tåler det godt og resultatet kommer raskt.", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 4, helpfulCount: 8, createdAt: "2026-03-28", hasVideo: false },
];

export function ReviewPage() {
  const [showForm, setShowForm] = useState(true);
  const [step, setStep] = useState(2);
  const [includeVideo, setIncludeVideo] = useState(false);
  const [gyllenGlod, setGyllenGlod] = useState(4);
  const [hudkvalitet, setHudkvalitet] = useState(5);
  const [opplevdVerdi, setOpplevdVerdi] = useState(4);
  const [brukervennlighet, setBrukervennlighet] = useState(5);
  const [villeAnbefalt, setVilleAnbefalt] = useState(true);

  const stats = {
    averageRating: 4.7,
    approvedReviews: 24,
    attributeAverages: { gyllenGlod: 4.3, hudkvalitet: 4.5, opplevdVerdi: 4.2, brukervennlighet: 4.8, villeAnbefalt: 4.6 },
  };

  const ratingDistribution = [{ star: 5, count: 16 }, { star: 4, count: 5 }, { star: 3, count: 2 }, { star: 2, count: 1 }, { star: 1, count: 0 }];

  const StarInput = ({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) => {
    const [hover, setHover] = useState(0);
    return (
      <div className="flex items-center justify-between gap-4">
        <span className="text-stone-600 text-sm w-32">{label}</span>
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((s) => (
            <button key={s} type="button" onClick={() => onChange(s)} onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(0)} className="p-0.5 transition-transform hover:scale-110">
              <Star size={24} className={s <= (hover || value) ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-300"} />
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1C1C]">
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-sm border-b border-stone-200/60 shadow-sm">
        <div className="container mx-auto px-4 max-w-7xl flex items-center justify-between h-16">
          <div className="flex items-center gap-2">
            <span className="text-xl font-['Playfair_Display']">
              <span className="text-[#D4AF37]">ROYAL</span>{" "}
              <span className="text-[#1C1C1C]">TAN</span>
            </span>
            <span className="text-[8px] text-stone-400 uppercase tracking-[0.2em] mt-2">by Ditt Selskap</span>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm text-stone-500">
            <span className="hover:text-[#1C1C1C] cursor-pointer">Hjem</span>
            <span className="hover:text-[#1C1C1C] cursor-pointer">Produktet</span>
            <span className="text-[#D4AF37] font-medium">Erfaringer</span>
            <span className="hover:text-[#1C1C1C] cursor-pointer">Artikler</span>
          </nav>
          <button className="px-5 py-2 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-[#1C1C1C] text-sm font-semibold rounded-full shadow-md shadow-[#D4AF37]/20">Bestill nå</button>
        </div>
      </header>

      <section className="relative pt-16 overflow-hidden">
        <div className="relative h-[320px] overflow-hidden">
          <img src="/__mockup/images/review-hero-sunbathing.png" alt="Summer lifestyle" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-[#FAF8F5]" />
          <div className="absolute bottom-4 right-8 w-[140px] h-[190px] z-10 hidden md:block">
            <img src="/__mockup/images/rt-bottle-box.png" alt="Ditt Produkt" className="w-full h-full object-contain drop-shadow-2xl" />
          </div>
          <div className="absolute inset-0 flex items-center justify-center z-10">
            <div className="text-center">
              <h1 className="text-4xl md:text-5xl font-['Playfair_Display'] text-white drop-shadow-lg mb-3">
                Ekte <span className="text-[#E5C76B]">erfaringer</span>
              </h1>
              <p className="text-white/80 text-lg drop-shadow-md max-w-xl mx-auto">
                Del din opplevelse med Ditt Produkt
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="container mx-auto px-4 max-w-7xl py-10">

        {showForm && (
          <div className="mb-16 max-w-5xl mx-auto relative">
            <div className="absolute -right-4 top-16 w-[280px] h-[380px] z-10 hidden lg:block">
              <img src="/__mockup/images/rt-bottle-box.png" alt="Ditt Produkt" className="w-full h-full object-contain drop-shadow-[0_12px_40px_rgba(0,0,0,0.2)]" />
            </div>
            <div className="bg-white rounded-2xl border border-stone-200 shadow-lg shadow-stone-200/50 overflow-hidden max-w-2xl">
              <div className="bg-gradient-to-r from-[#1C1C1C] to-[#2a2a2a] px-8 py-5">
                <h2 className="text-xl font-['Playfair_Display'] text-white mb-1">Din anmeldelse</h2>
                <p className="text-stone-400 text-sm">Del din ærlige erfaring — positiv eller negativ</p>
              </div>

              <div className="p-8">
                <div className="flex items-center justify-center gap-2 mb-8">
                  {[1, 2, 3, 4].map((s) => (
                    <div key={s} className="flex items-center gap-2">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${s <= step ? "bg-[#D4AF37] text-white" : "bg-stone-100 text-stone-400"}`}>
                        {s < step ? <CheckCircle size={16} /> : s}
                      </div>
                      {s < 4 && <div className={`w-8 h-0.5 ${s < step ? "bg-[#D4AF37]" : "bg-stone-200"}`} />}
                    </div>
                  ))}
                </div>

                <div className="mb-8">
                  <h3 className="text-lg font-['Playfair_Display'] text-[#1C1C1C] mb-1 text-center">Vurder din opplevelse</h3>
                  <p className="text-stone-400 text-center mb-6 text-sm">Gi poeng fra 1-5 stjerner for hvert område</p>
                  <div className="space-y-4 bg-stone-50 rounded-xl p-6 border border-stone-100">
                    <StarInput label="Solbrun farge" value={gyllenGlod} onChange={setGyllenGlod} />
                    <StarInput label="Hudkvalitet" value={hudkvalitet} onChange={setHudkvalitet} />
                    <StarInput label="Verdi for pengene" value={opplevdVerdi} onChange={setOpplevdVerdi} />
                    <StarInput label="Enkel å bruke" value={brukervennlighet} onChange={setBrukervennlighet} />
                  </div>
                </div>

                <div className="mb-6">
                  <label className="block text-sm text-stone-600 mb-1.5 font-medium">Totalvurdering *</label>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button key={star} className="p-0.5 hover:scale-110 transition-transform">
                        <Star size={32} className={star <= 4 ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-300"} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mb-4">
                  <label className="block text-sm text-stone-600 mb-1.5 font-medium">Tittel (valgfritt)</label>
                  <input type="text" value="Merkbar forskjell etter 2 uker" className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-[#1C1C1C] placeholder-stone-400 focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/20 transition-all" placeholder="Kort oppsummering" />
                </div>

                <div className="mb-4">
                  <label className="block text-sm text-stone-600 mb-1.5 font-medium">Din erfaring *</label>
                  <textarea rows={4} value="Har brukt Ditt Produkt i ca. 3 uker nå og merker tydelig forskjell på hudtonen. Fin naturlig glød uten å se kunstig ut." className="w-full bg-white border border-stone-200 rounded-xl px-4 py-3 text-[#1C1C1C] placeholder-stone-400 focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/20 transition-all resize-none" placeholder="Fortell oss om din opplevelse med Ditt Produkt..." readOnly />
                </div>

                <div className="mb-6">
                  <label className="block text-sm text-stone-600 mb-1.5 font-medium">Bilder (valgfritt, maks 5)</label>
                  <div className="border-2 border-dashed border-stone-200 rounded-xl p-5 text-center cursor-pointer hover:border-[#D4AF37]/40 transition-colors bg-stone-50/50">
                    <Camera size={24} className="mx-auto text-stone-400 mb-2" />
                    <p className="text-stone-500 text-sm">Dra og slipp bilder, eller klikk for å velge</p>
                    <p className="text-stone-400 text-xs mt-1">JPG, PNG eller WebP</p>
                  </div>
                </div>

                <div className="border-t border-stone-100 pt-6 mb-6">
                  <div className={`rounded-xl p-5 transition-all cursor-pointer ${includeVideo ? "bg-[#1C1C1C] border-2 border-[#D4AF37]" : "bg-stone-50 border-2 border-stone-100 hover:border-[#D4AF37]/30"}`} onClick={() => setIncludeVideo(!includeVideo)}>
                    <div className="flex items-start gap-4">
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 ${includeVideo ? "bg-gradient-to-br from-[#D4AF37] to-[#E5C76B]" : "bg-stone-200"}`}>
                        <Video size={22} className={includeVideo ? "text-[#1C1C1C]" : "text-stone-500"} />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className={`font-semibold text-sm ${includeVideo ? "text-white" : "text-[#1C1C1C]"}`}>Legg til videoanmeldelse</h4>
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${includeVideo ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-[#D4AF37]/10 text-[#D4AF37]"}`}>500 kr gavekort</span>
                        </div>
                        <p className={`text-xs leading-relaxed ${includeVideo ? "text-stone-400" : "text-stone-500"}`}>
                          Del en kort video (30-120 sek) der du forteller om din opplevelse. Ved godkjent video mottar du et gavekort på <strong className={includeVideo ? "text-[#D4AF37]" : "text-[#D4AF37]"}>500 kr</strong> som kan brukes hos Ditt Selskap og Virena.
                        </p>
                      </div>
                      <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-1 ${includeVideo ? "border-[#D4AF37] bg-[#D4AF37]" : "border-stone-300"}`}>
                        {includeVideo && <CheckCircle size={14} className="text-[#1C1C1C]" />}
                      </div>
                    </div>

                    {includeVideo && (
                      <div className="mt-4 pt-4 border-t border-stone-700">
                        <div className="border-2 border-dashed border-stone-600 rounded-xl p-5 text-center hover:border-[#D4AF37]/50 transition-colors bg-stone-800/50">
                          <FileVideo size={28} className="mx-auto text-[#D4AF37] mb-2" />
                          <p className="text-stone-300 text-sm font-medium">Last opp video</p>
                          <p className="text-stone-500 text-xs mt-1">MP4, maks 200 MB — 30 til 120 sekunder</p>
                        </div>
                        <div className="mt-3 bg-stone-800/50 rounded-lg p-3">
                          <p className="text-stone-400 text-xs leading-relaxed">
                            <strong className="text-stone-300">Tips for godkjent video:</strong> Vis ansiktet ditt, snakk tydelig, og fortell om din ærlige opplevelse. Videoen vurderes av AI for å sikre en upartisk og saklig anmeldelse.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between py-3 px-1 mb-4">
                  <span className="text-stone-400 text-sm">Ville du anbefalt Ditt Produkt til en venn?</span>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setVilleAnbefalt(true)} className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${villeAnbefalt ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-stone-100 text-stone-400 hover:bg-stone-200"}`}>Ja</button>
                    <button onClick={() => setVilleAnbefalt(false)} className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${!villeAnbefalt ? "bg-stone-600 text-white" : "bg-stone-100 text-stone-400 hover:bg-stone-200"}`}>Nei</button>
                  </div>
                </div>

                <div className="bg-stone-50 rounded-xl p-4 border border-stone-100 mb-6 flex items-start gap-3">
                  <Gift size={18} className="text-[#D4AF37] flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-stone-600 text-sm leading-relaxed">
                      <strong className="text-[#1C1C1C]">Tekstanmeldelse:</strong> Rabattkode på <strong className="text-[#D4AF37]">100 kr</strong> — uansett positiv eller negativ.
                    </p>
                    <p className="text-stone-600 text-sm leading-relaxed mt-1">
                      <strong className="text-[#1C1C1C]">Videoanmeldelse:</strong> Gavekort på <strong className="text-[#D4AF37]">500 kr</strong> hos Ditt Selskap & Virena ved godkjent video.
                    </p>
                    <p className="text-stone-400 text-xs mt-2">Alle anmeldelser vurderes av AI for en upartisk og saklig gjennomgang.</p>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button className="px-6 py-3 border border-stone-300 text-stone-500 rounded-full hover:bg-stone-50 transition-colors">Tilbake</button>
                  <button className="flex-1 py-3 bg-gradient-to-r from-[#D4AF37] via-[#E5C76B] to-[#D4AF37] text-[#1C1C1C] font-bold rounded-full shadow-lg shadow-[#D4AF37]/25 text-sm">
                    Send anmeldelse
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-16">
          <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-sm">
            <div className="flex items-center gap-6 mb-6">
              <div className="text-center">
                <p className="text-5xl font-bold text-[#D4AF37]">{stats.averageRating}</p>
                <StarRating rating={Math.round(stats.averageRating)} size={18} />
                <p className="text-stone-400 text-sm mt-1">{stats.approvedReviews} anmeldelser</p>
              </div>
              <div className="flex-1 space-y-2">
                {ratingDistribution.map(({ star, count }) => {
                  const percentage = (count / stats.approvedReviews) * 100;
                  return (
                    <div key={star} className="flex items-center gap-2 text-sm">
                      <span className="w-6 text-stone-400">{star}★</span>
                      <div className="flex-1 h-2 bg-stone-100 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] rounded-full" style={{ width: `${percentage}%` }} />
                      </div>
                      <span className="w-8 text-right text-stone-400">{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-sm">
            <h3 className="text-lg font-medium text-[#1C1C1C] mb-4 font-['Playfair_Display']">Dimensjonsvurdering</h3>
            <div className="space-y-3">
              <AttributeBarometer label="Gyllen glød" value={stats.attributeAverages.gyllenGlod} />
              <AttributeBarometer label="Hudkvalitet" value={stats.attributeAverages.hudkvalitet} />
              <AttributeBarometer label="Opplevd verdi" value={stats.attributeAverages.opplevdVerdi} />
              <AttributeBarometer label="Brukervennlighet" value={stats.attributeAverages.brukervennlighet} />
              <AttributeBarometer label="Ville anbefalt" value={stats.attributeAverages.villeAnbefalt} />
            </div>
          </div>
        </div>

        <div>
          <h2 className="text-2xl font-['Playfair_Display'] text-[#1C1C1C] mb-8">Alle anmeldelser</h2>
          <div className="flex gap-6 overflow-x-auto pb-4">
            {MOCK_REVIEWS.map((review) => (
              <div key={review.id} className="flex-shrink-0 w-[320px] md:w-[360px] bg-white rounded-2xl p-6 border border-stone-200 shadow-sm hover:shadow-md transition-shadow">
                <div className="flex items-start gap-3 mb-4">
                  <Quote size={20} className="text-[#D4AF37]/30 flex-shrink-0 mt-1" />
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-[#1C1C1C]">{review.customerName}</span>
                      <StarRating rating={review.rating} size={14} />
                    </div>
                    <div className="flex items-center gap-2">
                      {review.verifiedPurchase && (
                        <span className="text-xs text-emerald-600 flex items-center gap-1">
                          <CheckCircle size={10} /> Verifisert kjøp
                        </span>
                      )}
                      {review.hasVideo && (
                        <span className="text-xs text-[#D4AF37] flex items-center gap-1">
                          <Video size={10} /> Video
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <h4 className="text-[#1C1C1C] font-medium mb-2">{review.title}</h4>
                <p className="text-stone-500 text-sm mb-4 line-clamp-4">{review.content}</p>

                {review.hasVideo && (
                  <div className="bg-stone-50 rounded-lg p-3 mb-4 flex items-center gap-3 border border-stone-100 cursor-pointer hover:bg-stone-100 transition-colors">
                    <div className="w-10 h-10 rounded-lg bg-[#1C1C1C] flex items-center justify-center flex-shrink-0">
                      <Video size={16} className="text-[#D4AF37]" />
                    </div>
                    <div>
                      <p className="text-[#1C1C1C] text-xs font-medium">Se videoanmeldelse</p>
                      <p className="text-stone-400 text-xs">1:24</p>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 mb-4">
                  {[
                    { label: "Solbrun farge", value: review.gyllenGlod },
                    { label: "Hudkvalitet", value: review.hudkvalitet },
                    { label: "Verdi for pengene", value: review.opplevdVerdi },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex items-center gap-2 text-xs">
                      <span className="w-24 text-stone-400">{label}</span>
                      <div className="flex-1 h-1.5 bg-stone-100 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] rounded-full" style={{ width: `${(value / 5) * 100}%` }} />
                      </div>
                      <span className="w-6 text-right text-[#D4AF37]">{value}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between text-xs text-stone-400">
                  <span>{new Date(review.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}</span>
                  {review.helpfulCount > 0 && (
                    <span className="flex items-center gap-1"><ThumbsUp size={12} /> {review.helpfulCount}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="text-center mt-16 mb-8">
          <a href="#" className="inline-flex items-center gap-2 px-8 py-3.5 bg-gradient-to-r from-[#D4AF37] via-[#E5C76B] to-[#D4AF37] text-[#1C1C1C] font-bold rounded-full shadow-lg shadow-[#D4AF37]/25 hover:shadow-[#D4AF37]/40 transition-all">
            <ShoppingCart size={18} />
            Bestill Ditt Produkt
          </a>
        </div>
      </div>

      <div className="bg-[#1C1C1C] py-12">
        <div className="container mx-auto px-4 max-w-7xl">
          <div className="flex justify-center gap-10 mb-8">
            {[
              { icon: Sun, label: "Naturlig glød" },
              { icon: Sparkles, label: "21 virkestoffer" },
              { icon: Droplets, label: "Hudkvalitet" },
              { icon: Gem, label: "Skjønnhet" },
            ].map((item, i) => (
              <div key={i} className="text-center">
                <item.icon size={20} className="text-[#D4AF37] mx-auto mb-2" strokeWidth={1.5} />
                <p className="text-stone-500 text-xs uppercase tracking-widest">{item.label}</p>
              </div>
            ))}
          </div>
          <div className="text-center border-t border-stone-800 pt-6">
            <p className="text-stone-500 text-sm">© 2026 Ditt Produkt™ — Ditt Selskap AS</p>
          </div>
        </div>
      </div>
    </div>
  );
}
