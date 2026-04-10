import { useState } from "react";
import { Star, CheckCircle, Upload, X, Quote, ThumbsUp, ChevronLeft, ChevronRight, ShoppingCart, Pen, FileVideo } from "lucide-react";

function StarRating({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-600"}
        />
      ))}
    </div>
  );
}

function AttributeBarometer({ label, value, max = 5 }: { label: string; value: number; max?: number }) {
  const percentage = (value / max) * 100;
  return (
    <div className="flex items-center gap-3">
      <span className="w-32 text-stone-400 text-sm">{label}</span>
      <div className="flex-1 h-2 bg-stone-800 rounded-full overflow-hidden">
        <div className="h-full bg-gradient-to-r from-[#D4AF37] to-[#F4E5A3] rounded-full" style={{ width: `${percentage}%` }} />
      </div>
      <span className="w-10 text-right text-sm font-medium text-[#D4AF37]">{value.toFixed(1)}</span>
    </div>
  );
}

const MOCK_REVIEWS = [
  { id: "1", customerName: "Kristine S.", rating: 5, title: "Fantastisk resultat!", content: "Etter 3 uker med Royal Tan merker jeg en tydelig forskjell. Huden har fått en naturlig, gylden glød som ser sunn og fin ut. Anbefaler sterkt!", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 4, opplevdVerdi: 5, brukervennlighet: 5, villeAnbefalt: 5, helpfulCount: 12, createdAt: "2026-03-15", images: [] },
  { id: "2", customerName: "Thomas M.", rating: 4, title: "God start", content: "Har brukt produktet i to uker nå. Merker at huden ser sunnere ut, men gløden har ikke kommet helt ennå. Gir det litt mer tid.", verifiedPurchase: true, gyllenGlod: 3, hudkvalitet: 4, opplevdVerdi: 4, brukervennlighet: 5, villeAnbefalt: 4, helpfulCount: 5, createdAt: "2026-03-20", images: [] },
  { id: "3", customerName: "Ida K.", rating: 5, title: "Beste tilskuddet!", content: "Har prøvd mange betakarotentilskudd, men Royal Tan er det beste. Magen tåler det godt og resultatet kommer raskt.", verifiedPurchase: true, gyllenGlod: 5, hudkvalitet: 5, opplevdVerdi: 4, brukervennlighet: 5, villeAnbefalt: 5, helpfulCount: 8, createdAt: "2026-03-28", images: [] },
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
        <span className="text-stone-300 text-sm w-32">{label}</span>
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((s) => (
            <button key={s} type="button" onClick={() => onChange(s)} onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(0)} className="p-0.5 transition-transform hover:scale-110">
              <Star size={24} className={s <= (hover || value) ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-600"} />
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
          <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${s <= step ? "bg-[#D4AF37] text-black" : "bg-stone-800 text-stone-500"}`}>
            {s < step ? <CheckCircle size={16} /> : s}
          </div>
          {s < 4 && <div className={`w-8 h-0.5 ${s < step ? "bg-[#D4AF37]" : "bg-stone-800"}`} />}
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#1C1C1C] text-white">
      <header className="fixed top-0 left-0 right-0 z-50 bg-[#1C1C1C]/95 backdrop-blur-sm border-b border-stone-800/50">
        <div className="container mx-auto px-4 max-w-7xl flex items-center justify-between h-16">
          <span className="text-xl font-['Playfair_Display'] text-[#D4AF37]">Royal Tan™</span>
          <nav className="hidden md:flex items-center gap-6 text-sm text-stone-400">
            <span className="hover:text-white cursor-pointer">Hjem</span>
            <span className="hover:text-white cursor-pointer">Produktet</span>
            <span className="text-[#D4AF37]">Erfaringer</span>
            <span className="hover:text-white cursor-pointer">Artikler</span>
          </nav>
          <button className="px-4 py-2 bg-[#D4AF37] text-black text-sm font-semibold rounded-lg">Bestill nå</button>
        </div>
      </header>

      <section className="pt-32 pb-16 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-[#D4AF37]/5 to-transparent" />
        <div className="container mx-auto px-4 max-w-7xl relative">
          <div className="text-center">
            <h1 className="text-4xl md:text-5xl font-['Playfair_Display'] mb-4">
              Ekte <span className="text-[#D4AF37]">erfaringer</span> fra våre kunder
            </h1>
            <p className="text-stone-400 max-w-2xl mx-auto text-lg mb-8">
              Les hva kundene våre synes om Royal Tan — og del din egen erfaring
            </p>
            {!showForm && (
              <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all">
                <Pen size={18} />
                Skriv en anmeldelse
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="container mx-auto px-4 max-w-7xl pb-20">
        {showForm && (
          <div className="mb-16">
            <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 max-w-lg mx-auto">
              {stepIndicator}
              <h3 className="text-xl font-['Playfair_Display'] text-white mb-2 text-center">Vurder din opplevelse</h3>
              <p className="text-stone-400 text-center mb-6 text-sm">Gi poeng fra 1-5 stjerner for hvert område</p>
              <div className="space-y-5">
                <StarInput label="Gyllen glød" value={gyllenGlod} onChange={setGyllenGlod} />
                <StarInput label="Hudkvalitet" value={hudkvalitet} onChange={setHudkvalitet} />
                <StarInput label="Opplevd verdi" value={opplevdVerdi} onChange={setOpplevdVerdi} />
                <StarInput label="Brukervennlighet" value={brukervennlighet} onChange={setBrukervennlighet} />
                <StarInput label="Ville anbefalt" value={villeAnbefalt} onChange={setVilleAnbefalt} />
              </div>
              <div className="flex gap-3 mt-8">
                <button className="px-6 py-3 border border-stone-700 text-stone-400 rounded-lg hover:bg-stone-800 transition-colors">Tilbake</button>
                <button className="flex-1 px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] text-black font-semibold rounded-lg">Neste</button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-16">
          <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800">
            <div className="flex items-center gap-6 mb-6">
              <div className="text-center">
                <p className="text-5xl font-bold text-[#D4AF37]">{stats.averageRating}</p>
                <StarRating rating={Math.round(stats.averageRating)} size={18} />
                <p className="text-stone-500 text-sm mt-1">{stats.approvedReviews} anmeldelser</p>
              </div>
              <div className="flex-1 space-y-2">
                {ratingDistribution.map(({ star, count }) => {
                  const percentage = (count / stats.approvedReviews) * 100;
                  return (
                    <div key={star} className="flex items-center gap-2 text-sm">
                      <span className="w-6 text-stone-500">{star}★</span>
                      <div className="flex-1 h-2 bg-stone-800 rounded-full overflow-hidden">
                        <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${percentage}%` }} />
                      </div>
                      <span className="w-8 text-right text-stone-500">{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800">
            <h3 className="text-lg font-medium text-white mb-4">Dimensjonsvurdering</h3>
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
          <h2 className="text-2xl font-['Playfair_Display'] text-white mb-8">Alle anmeldelser</h2>
          <div className="flex gap-6 overflow-x-auto pb-4">
            {MOCK_REVIEWS.map((review) => (
              <div key={review.id} className="flex-shrink-0 w-[320px] md:w-[360px] bg-stone-900/50 rounded-xl p-6 border border-stone-800">
                <div className="flex items-start gap-3 mb-4">
                  <Quote size={20} className="text-[#D4AF37]/30 flex-shrink-0 mt-1" />
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-white">{review.customerName}</span>
                      <StarRating rating={review.rating} size={14} />
                    </div>
                    {review.verifiedPurchase && (
                      <span className="text-xs text-green-500 flex items-center gap-1">
                        <CheckCircle size={10} /> Verifisert kjøp
                      </span>
                    )}
                  </div>
                </div>
                <h4 className="text-white font-medium mb-2">{review.title}</h4>
                <p className="text-stone-400 text-sm mb-4 line-clamp-4">{review.content}</p>

                <div className="space-y-1.5 mb-4">
                  {[
                    { label: "Gyllen glød", value: review.gyllenGlod },
                    { label: "Hudkvalitet", value: review.hudkvalitet },
                    { label: "Opplevd verdi", value: review.opplevdVerdi },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex items-center gap-2 text-xs">
                      <span className="w-24 text-stone-500">{label}</span>
                      <div className="flex-1 h-1.5 bg-stone-800 rounded-full overflow-hidden">
                        <div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${(value / 5) * 100}%` }} />
                      </div>
                      <span className="w-6 text-right text-[#D4AF37]">{value}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between text-xs text-stone-500">
                  <span>{new Date(review.createdAt).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}</span>
                  {review.helpfulCount > 0 && (
                    <span className="flex items-center gap-1"><ThumbsUp size={12} /> {review.helpfulCount}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="text-center mt-12">
          <a href="#" className="inline-flex items-center gap-2 px-8 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] text-black font-semibold rounded-lg">
            <ShoppingCart size={18} />
            Bestill Royal Tan
          </a>
        </div>
      </div>

      <footer className="border-t border-stone-800 py-8">
        <div className="container mx-auto px-4 max-w-7xl text-center text-stone-500 text-sm">
          <p>© 2026 Royal Tan™ — Betakaroten for en naturlig, gylden glød</p>
        </div>
      </footer>
    </div>
  );
}
