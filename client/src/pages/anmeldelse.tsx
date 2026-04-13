import { useState, useEffect } from "react";
import { useParams } from "wouter";
import { Star, Upload, Camera, Video, Mic, Gift, ChevronRight, ChevronLeft, CheckCircle, ThumbsUp, Award, FileVideo } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface TokenData {
  valid: boolean;
  alreadySubmitted: boolean;
  customerName: string;
  customerEmail: string;
  orderId?: string;
  reviewId?: string;
}

function StarRating({ value, onChange, size = 32 }: { value: number; onChange: (v: number) => void; size?: number }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex gap-2" data-testid="star-rating">
      {[1, 2, 3, 4, 5].map(s => (
        <button
          key={s}
          type="button"
          data-testid={`star-${s}`}
          onMouseEnter={() => setHover(s)}
          onMouseLeave={() => setHover(0)}
          onClick={() => onChange(s)}
          className="transition-transform hover:scale-110"
        >
          <Star
            size={size}
            fill={(hover || value) >= s ? "#D4AF37" : "transparent"}
            color={(hover || value) >= s ? "#D4AF37" : "#d6d3d1"}
            strokeWidth={1.5}
          />
        </button>
      ))}
    </div>
  );
}

export default function AnmeldelsePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token;
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [tokenData, setTokenData] = useState<TokenData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [isAnimating, setIsAnimating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  const [solbrunFarge, setSolbrunFarge] = useState(0);
  const [hudHaarNegler, setHudHaarNegler] = useState(0);
  const [merketForskjell, setMerketForskjell] = useState<string[]>([]);
  const [resultathastighet, setResultathastighet] = useState("");
  const [besteMedRoyalTan, setBesteMedRoyalTan] = useState("");

  const [overallRating, setOverallRating] = useState(0);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewContent, setReviewContent] = useState("");
  const [recommend, setRecommend] = useState<boolean | null>(null);

  const [bestillingsprosess, setBestillingsprosess] = useState(0);
  const [abonnementOpplevelse, setAbonnementOpplevelse] = useState(0);
  const [verdiForPengene, setVerdiForPengene] = useState(0);
  const [ekstraKommentar, setEkstraKommentar] = useState("");

  const [uploadedImages, setUploadedImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  const [includeVideo, setIncludeVideo] = useState(false);
  const [vgInterview, setVgInterview] = useState(false);
  const [vgPhone, setVgPhone] = useState("");
  const [vgContactTime, setVgContactTime] = useState("Ettermiddag (16-18)");

  useEffect(() => {
    if (!token) {
      setError("Mangler anmeldelsestoken. Sjekk lenken i e-posten din.");
      setLoading(false);
      return;
    }
    fetch(`/api/reviews/verify-token/${token}`)
      .then(r => r.json())
      .then(data => {
        if (data.error) {
          setError(data.error);
        } else if (data.alreadySubmitted) {
          setReviewSubmitted(true);
          setStep(5);
          setTokenData(data);
        } else {
          setTokenData(data);
        }
        setLoading(false);
      })
      .catch(() => {
        setError("Kunne ikke verifisere lenken. Prøv igjen senere.");
        setLoading(false);
      });
  }, [token]);

  const nextStep = () => {
    setIsAnimating(true);
    setTimeout(() => {
      setStep(Math.min(5, step + 1));
      setIsAnimating(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 300);
  };

  const prevStep = () => {
    setIsAnimating(true);
    setTimeout(() => {
      setStep(Math.max(1, step - 1));
      setIsAnimating(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 300);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (uploadedImages.length + files.length > 5) {
      toast({ title: "Maks 5 bilder", description: "Du kan laste opp opptil 5 bilder.", variant: "destructive" });
      return;
    }

    setUploading(true);
    for (const file of Array.from(files)) {
      try {
        const metaRes = await fetch("/api/reviews/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
        });
        if (!metaRes.ok) {
          toast({ title: "Opplastingsfeil", description: `Kunne ikke forberede opplasting av ${file.name}`, variant: "destructive" });
          continue;
        }
        const { uploadURL, url } = await metaRes.json();
        const putRes = await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
        if (!putRes.ok) {
          toast({ title: "Opplastingsfeil", description: `Kunne ikke laste opp ${file.name}`, variant: "destructive" });
          continue;
        }
        setUploadedImages(prev => [...prev, url]);
      } catch {
        toast({ title: "Opplastingsfeil", description: `Kunne ikke laste opp ${file.name}`, variant: "destructive" });
      }
    }
    setUploading(false);
  };

  const handleSubmitReview = async () => {
    if (!tokenData || overallRating === 0) return;
    setSubmitting(true);

    const fullContent = [
      reviewContent,
      besteMedRoyalTan ? `\n\nDet beste med Royal Tan: ${besteMedRoyalTan}` : "",
      merketForskjell.length > 0 ? `\n\nMerkede forbedringer: ${merketForskjell.join(", ")}` : "",
      resultathastighet ? `\nResultater merket: ${resultathastighet}` : "",
      ekstraKommentar ? `\n\nEkstra kommentar: ${ekstraKommentar}` : "",
    ].join("");

    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tokenData.customerName,
          email: tokenData.customerEmail,
          rating: overallRating,
          title: reviewTitle || "Min opplevelse med Royal Tan",
          content: fullContent,
          images: uploadedImages.length > 0 ? uploadedImages : undefined,
          gyllenGlod: solbrunFarge || undefined,
          hudkvalitet: hudHaarNegler || undefined,
          opplevdVerdi: bestillingsprosess || undefined,
          brukervennlighet: verdiForPengene || undefined,
          villeAnbefalt: recommend === true ? 5 : recommend === false ? 1 : undefined,
          reviewToken: token,
          orderId: tokenData.orderId,
        }),
      });

      if (res.ok) {
        setReviewSubmitted(true);
        nextStep();
        toast({ title: "Takk for din anmeldelse!", description: "Vi setter stor pris på tilbakemeldingen din." });
      } else {
        const data = await res.json();
        toast({ title: "Noe gikk galt", description: data.error || "Kunne ikke sende anmeldelsen.", variant: "destructive" });
      }
    } catch {
      toast({ title: "Nettverksfeil", description: "Kunne ikke kontakte serveren. Prøv igjen.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSupplementData = async (): Promise<boolean> => {
    if (!token || (!bestillingsprosess && !verdiForPengene && !abonnementOpplevelse && !ekstraKommentar)) return true;
    try {
      const res = await fetch("/api/reviews/supplement", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewToken: token,
          opplevdVerdi: bestillingsprosess || undefined,
          brukervennlighet: verdiForPengene || undefined,
          abonnementOpplevelse: abonnementOpplevelse || undefined,
          ekstraKommentar: ekstraKommentar || undefined,
        }),
      });
      if (!res.ok) {
        toast({ title: "Kunne ikke lagre", description: "Tilbakemeldingen ble ikke lagret. Prøv igjen.", variant: "destructive" });
        return false;
      }
      return true;
    } catch {
      toast({ title: "Nettverksfeil", description: "Kunne ikke kontakte serveren. Prøv igjen.", variant: "destructive" });
      return false;
    }
  };

  const handleSaveBonusInterest = async (): Promise<boolean> => {
    if (!token || (!includeVideo && !vgInterview)) return true;
    try {
      const res = await fetch("/api/reviews/bonus-interest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewToken: token,
          videoInterest: includeVideo,
          interviewInterest: vgInterview,
          phone: vgPhone || undefined,
          contactTime: vgContactTime || undefined,
        }),
      });
      if (!res.ok) {
        toast({ title: "Kunne ikke lagre", description: "Bonusinteressen ble ikke lagret. Prøv igjen.", variant: "destructive" });
        return false;
      }
      return true;
    } catch {
      toast({ title: "Nettverksfeil", description: "Kunne ikke kontakte serveren. Prøv igjen.", variant: "destructive" });
      return false;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center" data-testid="review-loading">
        <div className="text-center">
          <div className="w-12 h-12 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-stone-500 font-light">Laster anmeldelsesskjema...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center" data-testid="review-error">
        <div className="text-center max-w-md p-8">
          <h2 className="text-2xl font-['Playfair_Display'] text-[#1C1C1C] mb-4">Beklager</h2>
          <p className="text-stone-500 mb-6">{error}</p>
          <a href="/" className="text-[#D4AF37] hover:underline">Tilbake til forsiden</a>
        </div>
      </div>
    );
  }

  const stepLabels = ["Opplevelse", "Vurdering", "Tjeneste", "Bonus", "Takk"];

  const renderProgressBar = () => (
    <div className="mb-10">
      <div className="flex items-center justify-between mb-3">
        {stepLabels.map((label, i) => {
          const stepNum = i + 1;
          const isActive = step === stepNum;
          const isDone = step > stepNum || reviewSubmitted;
          return (
            <div key={label} className="flex flex-col items-center flex-1">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-all duration-300 ${
                isDone ? "bg-[#D4AF37] text-white" :
                isActive ? "bg-[#1C1C1C] text-white" :
                "bg-stone-200 text-stone-400"
              }`} data-testid={`step-indicator-${stepNum}`}>
                {isDone ? <CheckCircle size={16} /> : stepNum}
              </div>
              <span className={`text-xs mt-1 ${isActive ? "text-[#1C1C1C] font-medium" : "text-stone-400"}`}>{label}</span>
            </div>
          );
        })}
      </div>
      <div className="h-1 bg-stone-200 rounded-full overflow-hidden">
        <div className="h-full bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] transition-all duration-500 rounded-full" style={{ width: `${((step - 1) / 4) * 100}%` }} />
      </div>
    </div>
  );

  const renderStep1 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-3xl md:text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Hei{tokenData?.customerName ? `, ${tokenData.customerName.split(" ")[0]}` : ""}!</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed max-w-xl">
          Vi vil gjerne høre om din opplevelse med Royal Tan. Alle tilbakemeldinger setter vi stor pris på — og som takk gir vi deg noe tilbake.
        </p>
      </div>

      <div className="bg-gradient-to-br from-[#1C1C1C] to-[#2a2a2a] p-6 md:p-8 rounded-2xl text-white relative overflow-hidden">
        <div className="absolute top-0 right-0 w-40 h-40 bg-gradient-to-bl from-[#D4AF37]/15 to-transparent rounded-bl-full pointer-events-none" />
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-6">
            <Gift className="text-[#D4AF37]" size={22} />
            <h3 className="font-['Playfair_Display'] text-xl text-[#D4AF37]">Vår takk til deg</h3>
          </div>
          <div className="space-y-4">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37]/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Camera className="text-[#D4AF37]" size={18} />
              </div>
              <div>
                <p className="text-white font-medium">Fyll ut skjema med tekst + bilder</p>
                <p className="text-stone-400 text-sm">Gavekort på <span className="text-[#D4AF37] font-semibold">100 kr</span></p>
              </div>
            </div>
            <div className="h-px bg-stone-700/50" />
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37]/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Video className="text-[#D4AF37]" size={18} />
              </div>
              <div>
                <p className="text-white font-medium">Videoanmeldelse</p>
                <p className="text-stone-400 text-sm">Gavekort på <span className="text-[#D4AF37] font-semibold">500 kr</span></p>
              </div>
            </div>
            <div className="h-px bg-stone-700/50" />
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#D4AF37]/15 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Mic className="text-[#D4AF37]" size={18} />
              </div>
              <div>
                <p className="text-white font-medium">Stille til intervju</p>
                <p className="text-stone-400 text-sm">Velg mellom <span className="text-[#D4AF37] font-semibold">1 år gratis</span> Vita Pura/Virena-produkt eller gavekort på <span className="text-[#D4AF37] font-semibold">5 000 kr</span></p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-10">
        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Hvor fornøyd er du med den naturlige brunfargen?</label>
          <p className="text-stone-400 text-sm font-light">Betakaroten og black carrot gir en dyp, naturlig glød</p>
          <StarRating value={solbrunFarge} onChange={setSolbrunFarge} size={36} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Merker du forskjell på hud, hår og negler?</label>
          <p className="text-stone-400 text-sm font-light">Kollagen, biotin, sink og kobber styrker hud, hår og negler</p>
          <StarRating value={hudHaarNegler} onChange={setHudHaarNegler} size={36} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Hvilke forbedringer har du merket?</label>
          <p className="text-stone-400 text-sm font-light">Velg alle som passer</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              "Dypere, naturlig brunfarge",
              "Friskere og mer glødende hud",
              "Sterkere negler",
              "Tykkere og sunnere hår",
              "Færre fine linjer/rynker",
              "Jevnere hudtone",
              "Mer smidig hud",
              "Bedre pigmentering"
            ].map(opt => (
              <button
                key={opt}
                type="button"
                data-testid={`checkbox-improvement-${opt.slice(0, 10)}`}
                onClick={() => setMerketForskjell(prev => prev.includes(opt) ? prev.filter(v => v !== opt) : [...prev, opt])}
                className={`py-3 px-4 rounded-xl text-sm text-left transition-all duration-300 ${
                  merketForskjell.includes(opt)
                    ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#1C1C1C] border-2 font-medium"
                    : "bg-white border-stone-200 text-stone-500 border hover:border-[#D4AF37] hover:bg-stone-50"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Hvor raskt merket du resultater?</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {["Innen 1 uke", "1-2 uker", "2-4 uker", "Over 4 uker"].map(opt => (
              <button
                key={opt}
                type="button"
                data-testid={`button-speed-${opt}`}
                onClick={() => setResultathastighet(opt)}
                className={`py-4 px-4 rounded-xl text-sm transition-all duration-300 whitespace-nowrap ${
                  resultathastighet === opt
                    ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#1C1C1C] border-2 font-medium"
                    : "bg-white border-stone-200 text-stone-500 border hover:border-[#D4AF37] hover:bg-stone-50"
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="space-y-4">
          <label className="block text-xl font-['Playfair_Display'] text-[#1C1C1C]">Hva var det BESTE med Royal Tan for deg?</label>
          <textarea
            data-testid="textarea-best-thing"
            value={besteMedRoyalTan}
            onChange={e => setBesteMedRoyalTan(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl p-5 text-[#1C1C1C] text-base focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-all resize-none font-light"
            rows={3}
            placeholder="F.eks. gløden i huden, sterkere negler, dypere farge..."
          />
        </div>
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-3xl md:text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Din vurdering</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed">
          Nå vil vi gjerne at du gir din samlede vurdering av Royal Tan.
        </p>
      </div>

      <div className="space-y-10">
        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Samlet vurdering</label>
          <StarRating value={overallRating} onChange={setOverallRating} size={42} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="space-y-4">
          <label className="block text-xl font-['Playfair_Display'] text-[#1C1C1C]">Gi anmeldelsen en tittel</label>
          <input
            data-testid="input-review-title"
            type="text"
            value={reviewTitle}
            onChange={e => setReviewTitle(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl p-5 text-[#1C1C1C] text-base focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-all font-light"
            placeholder="F.eks. Fantastisk naturlig glød"
          />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="space-y-4">
          <label className="block text-xl font-['Playfair_Display'] text-[#1C1C1C]">Fortell om opplevelsen din</label>
          <textarea
            data-testid="textarea-review-content"
            value={reviewContent}
            onChange={e => setReviewContent(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl p-5 text-[#1C1C1C] text-base focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-all resize-none font-light"
            rows={5}
            placeholder="Del din ærlige opplevelse med Royal Tan..."
          />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="space-y-4">
          <label className="block text-xl font-['Playfair_Display'] text-[#1C1C1C]">Legg til bilder (valgfritt)</label>
          <p className="text-stone-400 text-sm font-light">Del bilder av din opplevelse — maks 5 bilder (JPG, PNG, WebP)</p>
          <div className="flex flex-wrap gap-3">
            {uploadedImages.map((url, i) => (
              <div key={i} className="w-20 h-20 rounded-xl overflow-hidden border border-stone-200 relative group">
                <img src={url} alt={`Bilde ${i + 1}`} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setUploadedImages(prev => prev.filter((_, idx) => idx !== i))}
                  className="absolute inset-0 bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-xs"
                  data-testid={`button-remove-image-${i}`}
                >
                  Fjern
                </button>
              </div>
            ))}
            {uploadedImages.length < 5 && (
              <label className="w-20 h-20 rounded-xl border-2 border-dashed border-stone-300 flex flex-col items-center justify-center cursor-pointer hover:border-[#D4AF37] transition-colors" data-testid="button-upload-image">
                {uploading ? (
                  <div className="w-5 h-5 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <Camera size={18} className="text-stone-400 mb-1" />
                    <span className="text-[10px] text-stone-400">Last opp</span>
                  </>
                )}
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={handleImageUpload} disabled={uploading} />
              </label>
            )}
          </div>
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="space-y-4">
          <label className="block text-xl font-['Playfair_Display'] text-[#1C1C1C]">Ville du anbefalt Royal Tan til en venn?</label>
          <div className="flex gap-4">
            <button
              type="button"
              data-testid="button-recommend-yes"
              onClick={() => setRecommend(true)}
              className={`flex-1 py-4 px-6 rounded-xl text-base transition-all duration-300 flex items-center justify-center gap-2 ${
                recommend === true
                  ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#1C1C1C] border-2 font-medium"
                  : "bg-white border-stone-200 text-stone-500 border hover:border-[#D4AF37]"
              }`}
            >
              <ThumbsUp size={18} /> Ja, absolutt
            </button>
            <button
              type="button"
              data-testid="button-recommend-no"
              onClick={() => setRecommend(false)}
              className={`flex-1 py-4 px-6 rounded-xl text-base transition-all duration-300 ${
                recommend === false
                  ? "bg-stone-100 border-stone-400 text-[#1C1C1C] border-2 font-medium"
                  : "bg-white border-stone-200 text-stone-500 border hover:border-stone-300"
              }`}
            >
              Nei, ikke akkurat nå
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const renderStep3 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-3xl md:text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Om tjenesten</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed">
          Til slutt noen spørsmål om bestillings- og abonnementsopplevelsen. Dette er valgfritt, men hjelper oss å bli bedre.
        </p>
      </div>

      <div className="space-y-10">
        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Bestillingsprosessen</label>
          <StarRating value={bestillingsprosess} onChange={setBestillingsprosess} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Abonnementsopplevelsen</label>
          <StarRating value={abonnementOpplevelse} onChange={setAbonnementOpplevelse} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="flex flex-col space-y-4">
          <label className="text-xl font-['Playfair_Display'] text-[#1C1C1C]">Verdi for pengene</label>
          <StarRating value={verdiForPengene} onChange={setVerdiForPengene} />
        </div>

        <div className="h-px w-full bg-gradient-to-r from-stone-200 to-transparent" />

        <div className="space-y-4">
          <label className="block text-xl font-['Playfair_Display'] text-[#1C1C1C]">Noe annet du vil dele?</label>
          <textarea
            data-testid="textarea-extra-comment"
            value={ekstraKommentar}
            onChange={e => setEkstraKommentar(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl p-5 text-[#1C1C1C] text-base focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-all resize-none font-light"
            rows={3}
            placeholder="Forslag, ros, klager — alt er velkommen..."
          />
        </div>
      </div>
    </div>
  );

  const renderStep4 = () => (
    <div className={`space-y-10 transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="space-y-4">
        <h2 className="text-3xl md:text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Bonus-muligheter</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed">
          Vil du gå et steg videre? Her kan du melde interesse for video eller intervju — og få enda mer tilbake.
        </p>
      </div>

      <div className="space-y-6">
        <button
          type="button"
          data-testid="toggle-video-interest"
          onClick={() => setIncludeVideo(!includeVideo)}
          className={`w-full text-left p-6 rounded-2xl border-2 transition-all duration-300 ${
            includeVideo
              ? "border-[#D4AF37] bg-[#D4AF37]/5"
              : "border-stone-200 bg-white hover:border-[#D4AF37]/50"
          }`}
        >
          <div className="flex items-start gap-4">
            <div className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 ${
              includeVideo ? "bg-[#D4AF37]/20" : "bg-stone-100"
            }`}>
              <Video className={includeVideo ? "text-[#D4AF37]" : "text-stone-400"} size={22} />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <h3 className="font-medium text-[#1C1C1C] text-lg">Videoanmeldelse</h3>
                <span className="text-[#D4AF37] font-semibold">500 kr gavekort</span>
              </div>
              <p className="text-stone-500 text-sm mt-1">Ta opp en kort video (30-90 sek) hvor du forteller om din opplevelse med Royal Tan. Vi kontakter deg med detaljer.</p>
            </div>
          </div>
        </button>

        <button
          type="button"
          data-testid="toggle-interview-interest"
          onClick={() => setVgInterview(!vgInterview)}
          className={`w-full text-left p-6 rounded-2xl border-2 transition-all duration-300 ${
            vgInterview
              ? "border-[#D4AF37] bg-[#D4AF37]/5"
              : "border-stone-200 bg-white hover:border-[#D4AF37]/50"
          }`}
        >
          <div className="flex items-start gap-4">
            <div className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 ${
              vgInterview ? "bg-[#D4AF37]/20" : "bg-stone-100"
            }`}>
              <Mic className={vgInterview ? "text-[#D4AF37]" : "text-stone-400"} size={22} />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <h3 className="font-medium text-[#1C1C1C] text-lg">Stille til intervju</h3>
                <span className="text-[#D4AF37] font-semibold">5 000 kr / 1 år gratis</span>
              </div>
              <p className="text-stone-500 text-sm mt-1">Bli med i en kort, hyggelig samtale om din opplevelse. Velg mellom 5 000 kr gavekort eller 1 år gratis Vita Pura/Virena-produkt.</p>
            </div>
          </div>
        </button>

        {vgInterview && (
          <div className="ml-16 space-y-4 animate-in fade-in slide-in-from-top-2">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#1C1C1C]">Telefonnummer for kontakt</label>
              <input
                data-testid="input-phone"
                type="tel"
                value={vgPhone}
                onChange={e => setVgPhone(e.target.value)}
                className="w-full bg-white border border-stone-200 rounded-xl p-4 text-[#1C1C1C] focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-all"
                placeholder="F.eks. 900 00 000"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#1C1C1C]">Beste tidspunkt for kontakt</label>
              <div className="grid grid-cols-3 gap-3">
                {["Formiddag (09-12)", "Ettermiddag (12-16)", "Kveld (16-18)"].map(opt => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setVgContactTime(opt)}
                    className={`py-3 px-3 rounded-xl text-xs transition-all duration-300 ${
                      vgContactTime === opt
                        ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#1C1C1C] border-2 font-medium"
                        : "bg-white border-stone-200 text-stone-500 border hover:border-[#D4AF37]"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const renderStep5 = () => (
    <div className={`space-y-8 text-center transition-all duration-500 ${isAnimating ? "opacity-0 translate-y-4" : "opacity-100 translate-y-0"}`}>
      <div className="w-20 h-20 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto">
        <CheckCircle className="text-[#D4AF37]" size={40} />
      </div>
      <div className="space-y-3">
        <h2 className="text-3xl md:text-4xl font-['Playfair_Display'] text-[#1C1C1C]">Tusen takk{tokenData?.customerName ? `, ${tokenData.customerName.split(" ")[0]}` : ""}!</h2>
        <p className="text-stone-500 font-light text-lg leading-relaxed max-w-lg mx-auto">
          Din tilbakemelding betyr enormt mye for oss. Vi leser gjennom alle anmeldelser personlig.
        </p>
      </div>

      <div className="bg-gradient-to-br from-[#1C1C1C] to-[#2a2a2a] p-6 md:p-8 rounded-2xl text-white max-w-md mx-auto">
        <Gift className="text-[#D4AF37] mx-auto mb-3" size={28} />
        <h3 className="font-['Playfair_Display'] text-xl text-[#D4AF37] mb-2">Din belønning</h3>
        <p className="text-stone-400 text-sm leading-relaxed">
          Vi sender deg en e-post med ditt gavekort innen 1-2 virkedager etter at vi har gjennomgått anmeldelsen.
        </p>
        {(includeVideo || vgInterview) && (
          <div className="mt-4 pt-4 border-t border-stone-700/50">
            {includeVideo && <p className="text-stone-300 text-sm">Vi kontakter deg om videoanmeldelsen.</p>}
            {vgInterview && <p className="text-stone-300 text-sm mt-1">Vi ringer deg for intervju på valgt tidspunkt.</p>}
          </div>
        )}
      </div>

      <a
        href="/"
        data-testid="link-back-home"
        className="inline-block mt-4 text-[#D4AF37] hover:text-[#C9A432] transition-colors font-medium"
      >
        Tilbake til Royal Tan
      </a>
    </div>
  );

  const canProceedStep1 = solbrunFarge > 0;
  const canProceedStep2 = overallRating > 0 && reviewContent.length > 10;

  return (
    <div className="min-h-screen bg-stone-50 font-sans" data-testid="review-wizard-page">
      <div className="bg-[#1C1C1C] py-4 text-center">
        <a href="/" className="inline-block">
          <h1 className="text-lg tracking-[0.15em] font-normal">
            <span className="text-[#D4AF37] font-['Playfair_Display']">ROYAL</span>{" "}
            <span className="text-white font-['Playfair_Display']">TAN</span>
          </h1>
          <p className="text-stone-600 text-[9px] tracking-[0.3em] uppercase">by Vita Pura</p>
        </a>
      </div>

      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 md:py-12">
        {renderProgressBar()}

        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}
        {step === 3 && renderStep3()}
        {step === 4 && renderStep4()}
        {step === 5 && renderStep5()}

        {step < 5 && (
          <div className="flex justify-between mt-12 pt-8 border-t border-stone-200">
            {step > 1 ? (
              <button
                type="button"
                data-testid="button-prev-step"
                onClick={prevStep}
                className="flex items-center gap-2 text-stone-500 hover:text-[#1C1C1C] transition-colors font-light"
              >
                <ChevronLeft size={18} /> Tilbake
              </button>
            ) : <div />}

            {step === 2 ? (
              <button
                type="button"
                data-testid="button-submit-review"
                disabled={!canProceedStep2 || submitting}
                onClick={handleSubmitReview}
                className={`flex items-center gap-2 px-8 py-3 rounded-xl font-medium transition-all duration-300 ${
                  canProceedStep2 && !submitting
                    ? "bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] text-[#1C1C1C] hover:shadow-lg hover:shadow-[#D4AF37]/20"
                    : "bg-stone-200 text-stone-400 cursor-not-allowed"
                }`}
              >
                {submitting ? "Sender..." : "Send inn anmeldelse"} {!submitting && <CheckCircle size={18} />}
              </button>
            ) : (
              <button
                type="button"
                data-testid="button-next-step"
                disabled={step === 1 && !canProceedStep1}
                onClick={async () => {
                  if (step === 3) {
                    const saved = await handleSaveSupplementData();
                    if (!saved) return;
                  }
                  if (step === 4) {
                    const saved = await handleSaveBonusInterest();
                    if (!saved) return;
                  }
                  nextStep();
                }}
                className={`flex items-center gap-2 px-8 py-3 rounded-xl font-medium transition-all duration-300 ${
                  (step !== 1 || canProceedStep1)
                    ? "bg-[#1C1C1C] text-white hover:bg-[#2a2a2a]"
                    : "bg-stone-200 text-stone-400 cursor-not-allowed"
                }`}
              >
                {step === 3 ? "Fortsett til bonus" : step === 4 ? "Fullfør" : "Neste"} <ChevronRight size={18} />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="bg-[#1C1C1C] py-6 text-center mt-auto">
        <p className="text-stone-600 text-xs">
          support@vitapura.com | Tlf: 37 00 59 23 | Man-Tor 09-15
        </p>
        <p className="text-stone-700 text-[10px] mt-2">&copy; 2026 Royal Tan — Vita Pura AS</p>
      </div>
    </div>
  );
}
