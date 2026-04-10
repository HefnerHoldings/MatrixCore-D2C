import { useState } from "react";
import { Star, CheckCircle, Upload, X, Quote, ThumbsUp, ShoppingCart, Pen, Sun, Sparkles, Droplets, Gem } from "lucide-react";

function StarRating({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star key={star} size={size} className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-400"} />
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
  { id: "1", customerName: "Kristine S.", rating: 5, title: "Fantastisk resultat!", content: "Etter 3 uker med Royal Tan merker jeg en tydelig forskjell. Huden har fått en naturlig, gylden glød som ser sunn og fin ut. Anbefaler sterkt!", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 5, brukervennlighet: 5, villeAnbefalt: 5, helpfulCount: 12, createdAt: "2026-03-15" },
  { id: "2", customerName: "Thomas M.", rating: 4, title: "God start", content: "Har brukt produktet i to uker nå. Merker at huden ser sunnere ut, men gløden har ikke kommet helt ennå. Gir det litt mer tid.", verifiedPurchase: true, gyllenGlod: 3, hudkvalitet: 4, opplevdVerdi: 4, brukervennlighet: 5, villeAnbefalt: 4, helpfulCount: 5, createdAt: "2026-03-20" },
  { id: "3", customerName: "Ida K.", rating: 5, title: "Beste tilskuddet!", content: "Har prøvd mange betakarotentilskudd, men Royal Tan er det beste. Magen tåler det godt og resultatet kommer raskt.", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 4, brukervennlighet: 5, villeAnbefalt: 5, helpfulCount: 8, createdAt: "2026-03-28" },
];

export function ReviewPage() {
  const [showForm, setShowForm] = useState(false);
  const [step, setStep] = useState(2);
  const [gyllenGlod, setGyllenGlod] = useState(4);
  const [hudkvalitet, setHudkvalitet] = useState(5);
  const [opplevdVerdi, setOpplevdVerdi] = useState(4);
  const [brukervennlighet, setBrukervennlighet] = useState(5);
  const [villeAnbefalt, setVilleAnbefalt] = useState(5);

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

  const stepIndicator = (
    <div className="flex items-center justify-center gap-2 mb-8">
      {[1, 2, 3, 4].map((s) => (
        <div key={s} className="flex items-center gap-2">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${s <= step ? "bg-[#D4AF37] text-white" : "bg-stone-200 text-stone-400"}`}>
            {s < step ? <CheckCircle size={16} /> : s}
          </div>
          {s < 4 && <div className={`w-8 h-0.5 ${s < step ? "bg-[#D4AF37]" : "bg-stone-200"}`} />}
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1C1C]">
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-sm border-b border-stone-200/60 shadow-sm">
        <div className="container mx-auto px-4 max-w-7xl flex items-center justify-between h-16">
          <div className="flex items-center gap-2">
            <span className="text-xl font-['Playfair_Display']">
              <span className="text-[#D4AF37]">ROYAL</span>{" "}
              <span className="text-[#1C1C1C]">TAN</span>
            </span>
            <span className="text-[8px] text-stone-400 uppercase tracking-[0.2em] mt-2">by Vita Pura</span>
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
        <div className="relative h-[340px] overflow-hidden">
          <img
            src="/__mockup/images/review-hero-sunbathing.png"
            alt="Summer lifestyle"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-[#FAF8F5]" />

          <div className="absolute bottom-6 right-8 w-[120px] h-[160px] z-10 hidden md:block">
            <img
              src="/__mockup/images/rt-bottle-box.png"
              alt="Royal Tan"
              className="w-full h-full object-contain drop-shadow-2xl"
            />
          </div>

          <div className="absolute inset-0 flex items-center justify-center z-10">
            <div className="text-center">
              <h1 className="text-4xl md:text-5xl font-['Playfair_Display'] text-white drop-shadow-lg mb-3">
                Ekte <span className="text-[#E5C76B]">erfaringer</span>
              </h1>
              <p className="text-white/80 text-lg drop-shadow-md max-w-xl mx-auto">
                Les hva kundene våre synes om Royal Tan
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="container mx-auto px-4 max-w-7xl py-12">
        <div className="text-center mb-10">
          {!showForm && (
            <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-2 px-7 py-3 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] hover:from-[#C9A432] hover:to-[#DAB85C] text-[#1C1C1C] font-semibold rounded-full transition-all shadow-lg shadow-[#D4AF37]/25">
              <Pen size={18} />
              Skriv en anmeldelse
            </button>
          )}
        </div>

        {showForm && (
          <div className="mb-16">
            <div className="bg-white rounded-2xl p-8 border border-stone-200 max-w-lg mx-auto shadow-lg shadow-stone-200/50">
              {stepIndicator}
              <h3 className="text-xl font-['Playfair_Display'] text-[#1C1C1C] mb-2 text-center">Vurder din opplevelse</h3>
              <p className="text-stone-400 text-center mb-6 text-sm">Gi poeng fra 1-5 stjerner for hvert område</p>
              <div className="space-y-5">
                <StarInput label="Gyllen glød" value={gyllenGlod} onChange={setGyllenGlod} />
                <StarInput label="Hudkvalitet" value={hudkvalitet} onChange={setHudkvalitet} />
                <StarInput label="Opplevd verdi" value={opplevdVerdi} onChange={setOpplevdVerdi} />
                <StarInput label="Brukervennlighet" value={brukervennlighet} onChange={setBrukervennlighet} />
                <StarInput label="Ville anbefalt" value={villeAnbefalt} onChange={setVilleAnbefalt} />
              </div>
              <div className="flex gap-3 mt-8">
                <button className="px-6 py-3 border border-stone-300 text-stone-500 rounded-full hover:bg-stone-50 transition-colors">Tilbake</button>
                <button className="flex-1 px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-[#1C1C1C] font-semibold rounded-full shadow-md shadow-[#D4AF37]/20">Neste</button>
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
                    {review.verifiedPurchase && (
                      <span className="text-xs text-emerald-600 flex items-center gap-1">
                        <CheckCircle size={10} /> Verifisert kjøp
                      </span>
                    )}
                  </div>
                </div>
                <h4 className="text-[#1C1C1C] font-medium mb-2">{review.title}</h4>
                <p className="text-stone-500 text-sm mb-4 line-clamp-4">{review.content}</p>

                <div className="space-y-1.5 mb-4">
                  {[
                    { label: "Gyllen glød", value: review.gyllenGlod },
                    { label: "Hudkvalitet", value: review.hudkvalitet },
                    { label: "Opplevd verdi", value: review.opplevdVerdi },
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
            Bestill Royal Tan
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
            <p className="text-stone-500 text-sm">© 2026 Royal Tan™ — Vita Pura AS</p>
          </div>
        </div>
      </div>
    </div>
  );
}
