import { useState, useEffect, useRef, useCallback, type ChangeEvent, type DragEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Star, ChevronLeft, ChevronRight, Quote, ThumbsUp, CheckCircle, Upload, X, Play, FileVideo, ShoppingCart, Pen } from "lucide-react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { useConversionTracking } from "@/hooks/useAnalytics";

interface ReviewStats {
  totalReviews: number;
  approvedReviews: number;
  pendingReviews: number;
  averageRating: number;
  attributeAverages: {
    gyllenGlod: number;
    hudkvalitet: number;
    opplevdVerdi: number;
    brukervennlighet: number;
    villeAnbefalt: number;
  };
}

interface PublicReview {
  id: string;
  customerName: string;
  rating: number;
  title: string;
  content: string;
  gyllenGlod: number | null;
  hudkvalitet: number | null;
  opplevdVerdi: number | null;
  brukervennlighet: number | null;
  villeAnbefalt: number | null;
  verifiedPurchase: boolean;
  helpfulCount: number;
  createdAt: string;
  images: string[];
}

interface TokenData {
  valid: boolean;
  alreadySubmitted: boolean;
  customerName: string;
  customerEmail: string;
  orderId?: string;
  reviewId?: string;
  token?: string;
}

const DIMENSION_LABELS: Record<string, string> = {
  gyllenGlod: "Solbrun farge",
  hudkvalitet: "Hudkvalitet",
  opplevdVerdi: "Verdi for pengene",
  brukervennlighet: "Enkel å bruke",
  villeAnbefalt: "Ville anbefalt",
};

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
        <motion.div
          initial={{ width: 0 }}
          whileInView={{ width: `${percentage}%` }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, delay: 0.2 }}
          className="h-full bg-gradient-to-r from-[#D4AF37] to-[#F4E5A3] rounded-full"
        />
      </div>
      <span className="w-10 text-right text-sm font-medium text-[#D4AF37]">{value.toFixed(1)}</span>
    </div>
  );
}

function StarInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-stone-300 text-sm w-32">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            onMouseEnter={() => setHover(star)}
            onMouseLeave={() => setHover(0)}
            className="p-0.5 transition-transform hover:scale-110"
            data-testid={`star-${label.toLowerCase().replace(/\s+/g, "-")}-${star}`}
          >
            <Star
              size={24}
              className={star <= (hover || value) ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-600"}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"];
const MAX_FILES = 5;

interface UploadFile {
  file: File;
  id: string;
  progress: number;
  url: string | null;
  previewUrl: string;
  isVideo: boolean;
}

function MultiStepForm({ tokenData, onSuccess }: { tokenData: TokenData | null; onSuccess: () => void }) {
  const { trackConversion } = useConversionTracking();
  const [step, setStep] = useState(tokenData?.orderId ? 2 : 1);
  const [email, setEmail] = useState(tokenData?.customerEmail || "");
  const [name, setName] = useState(tokenData?.customerName || "");
  const [orderId, setOrderId] = useState(tokenData?.orderId || "");
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  useEffect(() => {
    if (tokenData?.orderId) {
      setStep(2);
      if (tokenData.customerName) setName(tokenData.customerName);
      if (tokenData.customerEmail) setEmail(tokenData.customerEmail);
      setOrderId(tokenData.orderId);
    }
  }, [tokenData]);

  const [gyllenGlod, setGyllenGlod] = useState(0);
  const [hudkvalitet, setHudkvalitet] = useState(0);
  const [opplevdVerdi, setOpplevdVerdi] = useState(0);
  const [brukervennlighet, setBrukervennlighet] = useState(0);
  const [villeAnbefalt, setVilleAnbefalt] = useState<"positive" | "neutral" | "negative">("positive");

  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [interviewInterest, setInterviewInterest] = useState(false);
  const [interviewPhone, setInterviewPhone] = useState("");
  const [interviewPreferredTime, setInterviewPreferredTime] = useState("");

  const addFiles = useCallback((newFiles: FileList | File[]) => {
    const arr = Array.from(newFiles).filter(f => ACCEPTED_TYPES.includes(f.type));
    setFiles(prev => {
      const remaining = MAX_FILES - prev.length;
      const toAdd = arr.slice(0, remaining).map(file => ({
        file,
        id: Math.random().toString(36).slice(2),
        progress: 0,
        url: null,
        previewUrl: URL.createObjectURL(file),
        isVideo: file.type.startsWith("video/"),
      }));
      return [...prev, ...toAdd];
    });
  }, []);

  const removeFile = (id: string) => {
    setFiles(prev => {
      const f = prev.find(x => x.id === id);
      if (f) URL.revokeObjectURL(f.previewUrl);
      return prev.filter(x => x.id !== id);
    });
  };

  const handleDrop = (e: DragEvent) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files) addFiles(e.dataTransfer.files); };
  const handleDragOver = (e: DragEvent) => { e.preventDefault(); setDragOver(true); };
  const handleDragLeave = (e: DragEvent) => { e.preventDefault(); setDragOver(false); };

  const uploadFile = async (uf: UploadFile): Promise<string> => {
    const meta = await fetch("/api/reviews/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: uf.file.name, size: uf.file.size, contentType: uf.file.type }),
    });
    const { uploadURL, url } = await meta.json();
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadURL);
      xhr.setRequestHeader("Content-Type", uf.file.type);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const pct = Math.round((e.loaded / e.total) * 100);
          setFiles(prev => prev.map(f => f.id === uf.id ? { ...f, progress: pct } : f));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          setFiles(prev => prev.map(f => f.id === uf.id ? { ...f, progress: 100, url } : f));
          resolve();
        } else reject(new Error("Upload failed"));
      };
      xhr.onerror = () => reject(new Error("Upload failed"));
      xhr.send(uf.file);
    });
    return url;
  };

  const [orderNumber, setOrderNumber] = useState("");

  const handleVerify = async () => {
    if (!email.trim() || !orderNumber.trim()) return;
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await fetch("/api/reviews/verify-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), orderNumber: orderNumber.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVerifyError(data.error || "Kunne ikke verifisere bestillingen.");
        return;
      }
      if (data.customerName) setName(data.customerName);
      setOrderId(data.orderId || "");
      setStep(2);
    } catch {
      setVerifyError("Kunne ikke verifisere. Prøv igjen.");
    } finally {
      setVerifying(false);
    }
  };

  const handleSubmit = async () => {
    if (!name.trim() || !content.trim() || rating === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const imageUrls: string[] = [];
      for (const uf of files) {
        if (uf.url) imageUrls.push(uf.url);
        else imageUrls.push(await uploadFile(uf));
      }

      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim() || undefined,
          rating,
          title: title.trim() || undefined,
          content: content.trim(),
          images: imageUrls,
          gyllenGlod: gyllenGlod || undefined,
          hudkvalitet: hudkvalitet || undefined,
          opplevdVerdi: opplevdVerdi || undefined,
          brukervennlighet: brukervennlighet || undefined,
          villeAnbefalt: villeAnbefalt === "positive" ? 5 : villeAnbefalt === "neutral" ? 3 : 1,
          orderId: orderId || undefined,
          reviewToken: tokenData?.token || undefined,
          interviewInterest,
          interviewPhone: interviewPhone.trim() || undefined,
          interviewPreferredTime: interviewPreferredTime.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("Kunne ikke sende anmeldelse");
      const hasVideo = files.some(f => f.isVideo);
      trackConversion("review_completed", {
        rating,
        hasVideo,
        villeAnbefalt,
        dimensions: { gyllenGlod, hudkvalitet, opplevdVerdi, brukervennlighet },
        fromToken: !!tokenData?.token,
      });
      if (hasVideo) trackConversion("video_review_uploaded");
      setStep(4);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Noe gikk galt");
    } finally {
      setSubmitting(false);
    }
  };

  const stepIndicator = (
    <div className="flex items-center justify-center gap-2 mb-8">
      {[1, 2, 3, 4].map((s) => (
        <div key={s} className="flex items-center gap-2">
          <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
            s <= step ? "bg-[#D4AF37] text-black" : "bg-stone-800 text-stone-500"
          }`} data-testid={`step-indicator-${s}`}>
            {s < step ? <CheckCircle size={16} /> : s}
          </div>
          {s < 4 && <div className={`w-8 h-0.5 ${s < step ? "bg-[#D4AF37]" : "bg-stone-800"}`} />}
        </div>
      ))}
    </div>
  );

  if (step === 1) {
    return (
      <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 max-w-lg mx-auto" data-testid="step-1-verify">
        {stepIndicator}
        <h3 className="text-xl font-serif text-white mb-2 text-center">Verifiser din bestilling</h3>
        <p className="text-stone-400 text-center mb-6 text-sm">Oppgi e-postadressen du brukte ved bestilling</p>
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-stone-400 mb-1">Navn</label>
            <input type="text" value={name} onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Ditt navn" data-testid="input-verify-name" />
          </div>
          <div>
            <label className="block text-sm text-stone-400 mb-1">E-post *</label>
            <input type="email" value={email} onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)} required className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="din@epost.no" data-testid="input-verify-email" />
          </div>
          <div>
            <label className="block text-sm text-stone-400 mb-1">Ordrenummer *</label>
            <input type="text" value={orderNumber} onChange={(e: ChangeEvent<HTMLInputElement>) => setOrderNumber(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="F.eks. 12345" data-testid="input-verify-order" />
            <p className="text-stone-500 text-xs mt-1">Finn ordrenummeret i ordrebekreftelsen du mottok på e-post</p>
          </div>
          {verifyError && <p className="text-red-400 text-sm">{verifyError}</p>}
          <button onClick={handleVerify} disabled={verifying || !email.trim() || !orderNumber.trim()} className="w-full px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all disabled:opacity-50" data-testid="button-verify">
            {verifying ? "Verifiserer..." : "Neste"}
          </button>
        </div>
      </div>
    );
  }

  if (step === 2) {
    const allScored = rating > 0 && gyllenGlod > 0 && hudkvalitet > 0 && opplevdVerdi > 0 && brukervennlighet > 0;
    return (
      <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 max-w-lg mx-auto" data-testid="step-2-scoring">
        {stepIndicator}
        <div className="flex items-center gap-4 mb-6 bg-stone-800/50 rounded-xl p-4 border border-stone-700">
          <img src="/images/royal-tan-product.webp" alt="Royal Tan" className="w-16 h-16 object-contain rounded-lg" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
          <div>
            <h3 className="text-white font-medium">Royal Tan Betakaroten+</h3>
            <p className="text-stone-400 text-sm">La oss vite hva du syns om produktet</p>
          </div>
        </div>
        <p className="text-stone-500 text-xs mb-6 text-center">
          Denne anmeldelsen gjelder produktopplevelsen. Tilbakemeldinger om levering, kundeservice eller andre forhold vil bli fjernet.
        </p>
        <div className="space-y-5">
          <StarInput label="Generell opplevelse" value={rating} onChange={setRating} />
          <StarInput label="Gyllen glød" value={gyllenGlod} onChange={setGyllenGlod} />
          <StarInput label="Hudkvalitet" value={hudkvalitet} onChange={setHudkvalitet} />
          <StarInput label="Enkel å bruke" value={brukervennlighet} onChange={setBrukervennlighet} />
          <StarInput label="Verdi for pengene" value={opplevdVerdi} onChange={setOpplevdVerdi} />
        </div>
        <div className="mt-6 py-3 px-1">
          <span className="text-stone-400 text-sm block mb-3" data-testid="label-ville-anbefalt">Ville du anbefalt Royal Tan til en venn?</span>
          <div className="flex items-center justify-center gap-4">
            <button type="button" onClick={() => setVilleAnbefalt("positive")} className={`flex flex-col items-center gap-1 p-3 rounded-xl transition-all ${villeAnbefalt === "positive" ? "bg-[#D4AF37]/20 ring-2 ring-[#D4AF37]" : "bg-stone-800 hover:bg-stone-700"}`} data-testid="button-anbefalt-ja">
              <span className="text-2xl">😊</span>
              <span className="text-xs text-stone-300">Ja</span>
            </button>
            <button type="button" onClick={() => setVilleAnbefalt("neutral")} className={`flex flex-col items-center gap-1 p-3 rounded-xl transition-all ${villeAnbefalt === "neutral" ? "bg-yellow-500/20 ring-2 ring-yellow-500" : "bg-stone-800 hover:bg-stone-700"}`} data-testid="button-anbefalt-kanskje">
              <span className="text-2xl">😐</span>
              <span className="text-xs text-stone-300">Kanskje</span>
            </button>
            <button type="button" onClick={() => setVilleAnbefalt("negative")} className={`flex flex-col items-center gap-1 p-3 rounded-xl transition-all ${villeAnbefalt === "negative" ? "bg-red-500/20 ring-2 ring-red-500" : "bg-stone-800 hover:bg-stone-700"}`} data-testid="button-anbefalt-nei">
              <span className="text-2xl">😞</span>
              <span className="text-xs text-stone-300">Nei</span>
            </button>
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={() => setStep(1)} className="px-6 py-3 border border-stone-700 text-stone-400 rounded-lg hover:bg-stone-800 transition-colors" data-testid="button-back-step1">Tilbake</button>
          <button onClick={() => setStep(3)} disabled={!allScored} className="flex-1 px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all disabled:opacity-50" data-testid="button-next-step3">Neste</button>
        </div>
      </div>
    );
  }

  if (step === 3) {
    return (
      <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 max-w-lg mx-auto" data-testid="step-3-details">
        {stepIndicator}
        <h3 className="text-xl font-serif text-white mb-2 text-center">Skriv din anmeldelse</h3>
        <p className="text-stone-400 text-center mb-6 text-sm">Tittel, din erfaring og bilder/video</p>
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-stone-400 mb-1">Anmeldelsestittel (valgfritt)</label>
            <input type="text" value={title} onChange={(e: ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Kort oppsummering av din opplevelse" data-testid="input-review-title" />
          </div>
          <div>
            <label className="block text-sm text-stone-400 mb-1">Din erfaring *</label>
            <textarea value={content} onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setContent(e.target.value)} required rows={4} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none" placeholder="Fortell oss om din opplevelse med Royal Tan..." data-testid="input-review-content" />
          </div>
          <div>
            <label className="block text-sm text-stone-400 mb-2">Bilder / Video (valgfritt, maks {MAX_FILES})</label>
            <div onDrop={handleDrop} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onClick={() => fileInputRef.current?.click()} className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${dragOver ? "border-[#D4AF37] bg-[#D4AF37]/5" : "border-stone-700 hover:border-stone-500"} ${files.length >= MAX_FILES ? "opacity-50 pointer-events-none" : ""}`} data-testid="upload-dropzone">
              <Upload size={24} className="mx-auto text-stone-500 mb-1" />
              <p className="text-stone-400 text-xs">Dra og slipp, eller klikk for å velge</p>
              <input ref={fileInputRef} type="file" multiple accept={ACCEPTED_TYPES.join(",")} className="hidden" onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} data-testid="input-file-upload" />
            </div>
            {files.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {files.map((uf) => (
                  <div key={uf.id} className="relative w-16 h-16 rounded-lg overflow-hidden group">
                    {uf.isVideo ? (
                      <div className="w-full h-full bg-stone-800 flex items-center justify-center"><FileVideo size={20} className="text-stone-400" /></div>
                    ) : (
                      <img src={uf.previewUrl} alt="" className="w-full h-full object-cover" />
                    )}
                    <button type="button" onClick={(e) => { e.stopPropagation(); removeFile(uf.id); }} className="absolute top-0.5 right-0.5 w-4 h-4 bg-black/70 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <X size={10} className="text-white" />
                    </button>
                    {uf.progress > 0 && uf.progress < 100 && (
                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-stone-700"><div className="h-full bg-[#D4AF37]" style={{ width: `${uf.progress}%` }} /></div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="bg-stone-800/50 rounded-xl p-4 border border-stone-700 flex items-start gap-3">
            <span className="text-[#D4AF37] text-lg flex-shrink-0 mt-0.5">🎁</span>
            <div>
              <p className="text-stone-300 text-sm">Vi gir deg en rabattkode på <strong className="text-[#D4AF37]">kr 100,-</strong> som du kan benytte ved neste bestilling, uavhengig av innholdet i din produktanmeldelse.</p>
            </div>
          </div>
          <div className="text-center">
            <a href="/vilkar-produktomtaler" target="_blank" className="text-[#D4AF37] text-xs hover:underline" data-testid="link-vilkar-produktomtaler">Se vilkår for produktanmeldelser</a>
          </div>
          <div className="bg-stone-800/50 rounded-xl p-4 border border-stone-700">
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={interviewInterest} onChange={(e) => setInterviewInterest(e.target.checked)} className="mt-1 w-4 h-4 rounded border-stone-600 bg-stone-800 text-[#D4AF37] focus:ring-[#D4AF37]" data-testid="checkbox-interview" />
              <span className="text-stone-300 text-sm">Jeg er interessert i å bli intervjuet om min erfaring med Royal Tan</span>
            </label>
            {interviewInterest && (
              <div className="mt-3 space-y-3 pl-7">
                <input type="tel" value={interviewPhone} onChange={(e: ChangeEvent<HTMLInputElement>) => setInterviewPhone(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-3 py-2 text-white text-sm placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Telefonnummer" data-testid="input-interview-phone" />
                <input type="text" value={interviewPreferredTime} onChange={(e: ChangeEvent<HTMLInputElement>) => setInterviewPreferredTime(e.target.value)} className="w-full bg-stone-800 border border-stone-700 rounded-lg px-3 py-2 text-white text-sm placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors" placeholder="Foretrukket tidspunkt for kontakt" data-testid="input-interview-time" />
              </div>
            )}
          </div>
          {error && <p className="text-red-400 text-sm" data-testid="review-error">{error}</p>}
          <div className="flex gap-3 mt-4">
            <button onClick={() => setStep(2)} className="px-6 py-3 border border-stone-700 text-stone-400 rounded-lg hover:bg-stone-800 transition-colors" data-testid="button-back-step2">Tilbake</button>
            <button onClick={handleSubmit} disabled={submitting || !content.trim() || rating === 0} className="flex-1 px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all disabled:opacity-50" data-testid="button-submit-review">
              {submitting ? "Sender..." : "Send anmeldelse"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 max-w-lg mx-auto" data-testid="step-4-thanks">
      {stepIndicator}
      <div className="text-center mb-6">
        <CheckCircle size={48} className="text-[#D4AF37] mx-auto mb-4" />
        <h3 className="text-xl font-serif text-white mb-2">Takk for din anmeldelse!</h3>
        <p className="text-stone-400 mb-4">Din anmeldelse blir gjennomgått og publisert snart.</p>
        <div className="bg-stone-800/50 rounded-xl p-4 border border-stone-700 mb-4">
          <p className="text-[#D4AF37] font-medium mb-1">🎁 Belønning</p>
          <p className="text-stone-400 text-sm">Vi sender deg en rabattkode på <strong className="text-white">100 kr</strong> på e-post — uansett om anmeldelsen er positiv eller negativ.</p>
        </div>
      </div>

      <div className="bg-gradient-to-br from-[#D4AF37]/10 to-transparent rounded-xl p-5 border border-[#D4AF37]/30">
        <p className="text-white font-medium mb-2">🎬 Vil du også lage en videoanmeldelse?</p>
        <p className="text-stone-400 text-sm mb-3">Motta gavekort på <strong className="text-[#D4AF37]">kr 500,-</strong> som du kan bruke hos Vita Pura og Virena!</p>
        <a href="/videoomtale" className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] text-black font-semibold rounded-lg text-sm transition-all hover:from-[#C9A432] hover:to-[#B89D2B]" data-testid="link-videoomtale">
          Les mer og last opp video
        </a>
      </div>
    </motion.div>
  );
}

export default function ErfaringerPage() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [tokenData, setTokenData] = useState<TokenData | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    if (token) {
      fetch(`/api/reviews/verify-token/${token}`)
        .then(r => r.json())
        .then(data => {
          if (data.valid) {
            setTokenData({ ...data, token });
            if (!data.alreadySubmitted) {
              setShowForm(true);
            }
          }
        })
        .catch(() => {});
    }
  }, []);

  const { data: stats } = useQuery<ReviewStats>({
    queryKey: ["public-review-stats"],
    queryFn: async () => {
      const res = await fetch("/api/reviews/stats");
      return res.json();
    },
  });

  const { data: reviews = [] } = useQuery<PublicReview[]>({
    queryKey: ["public-reviews-all"],
    queryFn: async () => {
      const res = await fetch("/api/reviews?limit=50");
      return res.json();
    },
  });

  const scrollLeft = () => scrollRef.current?.scrollBy({ left: -360, behavior: "smooth" });
  const scrollRight = () => scrollRef.current?.scrollBy({ left: 360, behavior: "smooth" });

  const formatDate = (dateStr: string) => new Date(dateStr).toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });

  const aggregateRatingJsonLd = stats && stats.approvedReviews > 0 ? {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Royal Tan Betakaroten+",
    description: "Premium betakarotentilskudd for naturlig solbrun glød, sunn hud og hår.",
    brand: { "@type": "Brand", name: "Royal Tan" },
    url: "https://betakaroten.plus/erfaringer",
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: parseFloat(stats.averageRating.toFixed(1)),
      bestRating: "5",
      worstRating: "1",
      ratingCount: stats.approvedReviews,
    },
    review: reviews.slice(0, 10).map(r => ({
      "@type": "Review",
      author: { "@type": "Person", name: r.customerName },
      datePublished: r.createdAt.split("T")[0],
      reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5 },
      reviewBody: r.content,
      ...(r.title ? { name: r.title } : {}),
    })),
  } : null;

  return (
    <div className="min-h-screen bg-[#1C1C1C] text-white">
      <SEOHead
        title="Erfaringer med Royal Tan — Kundeanmeldelser | Betakaroten"
        description="Les ekte erfaringer og anmeldelser fra Royal Tan-kunder. Se hva folk synes om betakaroten for naturlig solbrun glød, hudkvalitet og mer."
        keywords="betakaroten erfaringer, Royal Tan erfaringer, Royal Tan anmeldelser, betakaroten anmeldelser, betakaroten resultater"
        canonicalPath="/erfaringer"
      />
      {aggregateRatingJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(aggregateRatingJsonLd) }}
        />
      )}
      <Header />

      <section className="pt-32 pb-16 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-[#D4AF37]/5 to-transparent" />
        <div className="container mx-auto px-4 max-w-7xl relative">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center">
            <h1 className="text-4xl md:text-5xl font-serif mb-4">
              Ekte <span className="text-[#D4AF37]">erfaringer</span> fra våre kunder
            </h1>
            <p className="text-stone-400 max-w-2xl mx-auto text-lg mb-8">
              Les hva kundene våre synes om Royal Tan — og del din egen erfaring
            </p>
            {!showForm && (
              <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all" data-testid="button-open-form">
                <Pen size={18} />
                Skriv en anmeldelse
              </button>
            )}
          </motion.div>
        </div>
      </section>

      <div className="container mx-auto px-4 max-w-7xl pb-20">
        <AnimatePresence>
          {showForm && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="mb-16">
              <MultiStepForm
                tokenData={tokenData}
                onSuccess={() => {
                  queryClient.invalidateQueries({ queryKey: ["public-reviews-all"] });
                  queryClient.invalidateQueries({ queryKey: ["public-review-stats"] });
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {stats && stats.approvedReviews > 0 && (
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-16">
            <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800">
              <div className="flex items-center gap-6 mb-6">
                <div className="text-center">
                  <p className="text-5xl font-bold text-[#D4AF37]" data-testid="text-avg-rating">{stats.averageRating}</p>
                  <StarRating rating={Math.round(stats.averageRating)} size={18} />
                  <p className="text-stone-500 text-sm mt-1" data-testid="text-review-count">{stats.approvedReviews} anmeldelser</p>
                </div>
                <div className="flex-1 space-y-2">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = reviews.filter(r => r.rating === star).length;
                    const percentage = reviews.length > 0 ? (count / reviews.length) * 100 : 0;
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
                <AttributeBarometer label="Gyllen glød" value={stats.attributeAverages.gyllenGlod || 0} />
                <AttributeBarometer label="Hudkvalitet" value={stats.attributeAverages.hudkvalitet || 0} />
                <AttributeBarometer label="Opplevd verdi" value={stats.attributeAverages.opplevdVerdi || 0} />
                <AttributeBarometer label="Brukervennlighet" value={stats.attributeAverages.brukervennlighet || 0} />
                <AttributeBarometer label="Ville anbefalt" value={stats.attributeAverages.villeAnbefalt || 0} />
              </div>
            </div>
          </motion.div>
        )}

        {reviews.length > 0 && (
          <div>
            <h2 className="text-2xl font-serif text-white mb-8">Alle anmeldelser</h2>
            <div className="relative">
              {reviews.length > 3 && (
                <>
                  <button onClick={scrollLeft} className="absolute -left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-stone-800/80 hover:bg-stone-700 rounded-full flex items-center justify-center text-white transition-colors hidden md:flex" data-testid="scroll-left">
                    <ChevronLeft size={20} />
                  </button>
                  <button onClick={scrollRight} className="absolute -right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-stone-800/80 hover:bg-stone-700 rounded-full flex items-center justify-center text-white transition-colors hidden md:flex" data-testid="scroll-right">
                    <ChevronRight size={20} />
                  </button>
                </>
              )}
              <div ref={scrollRef} className="flex gap-6 overflow-x-auto pb-4 scrollbar-hide snap-x snap-mandatory">
                {reviews.map((review, index) => (
                  <motion.div key={review.id} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: index * 0.05 }} className="flex-shrink-0 w-[320px] md:w-[360px] bg-stone-900/50 rounded-xl p-6 border border-stone-800 snap-start" data-testid={`review-card-${review.id}`}>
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
                    {review.title && <h4 className="text-white font-medium mb-2">{review.title}</h4>}
                    <p className="text-stone-400 text-sm mb-4 line-clamp-4">{review.content}</p>

                    {(review.gyllenGlod || review.hudkvalitet || review.opplevdVerdi || review.brukervennlighet || review.villeAnbefalt) && (
                      <div className="space-y-1.5 mb-4">
                        {review.gyllenGlod && <div className="flex items-center gap-2 text-xs"><span className="w-24 text-stone-500">Gyllen glød</span><div className="flex-1 h-1.5 bg-stone-800 rounded-full overflow-hidden"><div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${(review.gyllenGlod / 5) * 100}%` }} /></div><span className="w-6 text-right text-[#D4AF37]">{review.gyllenGlod}</span></div>}
                        {review.hudkvalitet && <div className="flex items-center gap-2 text-xs"><span className="w-24 text-stone-500">Hudkvalitet</span><div className="flex-1 h-1.5 bg-stone-800 rounded-full overflow-hidden"><div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${(review.hudkvalitet / 5) * 100}%` }} /></div><span className="w-6 text-right text-[#D4AF37]">{review.hudkvalitet}</span></div>}
                        {review.opplevdVerdi && <div className="flex items-center gap-2 text-xs"><span className="w-24 text-stone-500">Opplevd verdi</span><div className="flex-1 h-1.5 bg-stone-800 rounded-full overflow-hidden"><div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${(review.opplevdVerdi / 5) * 100}%` }} /></div><span className="w-6 text-right text-[#D4AF37]">{review.opplevdVerdi}</span></div>}
                        {review.brukervennlighet && <div className="flex items-center gap-2 text-xs"><span className="w-24 text-stone-500">Brukervennlighet</span><div className="flex-1 h-1.5 bg-stone-800 rounded-full overflow-hidden"><div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${(review.brukervennlighet / 5) * 100}%` }} /></div><span className="w-6 text-right text-[#D4AF37]">{review.brukervennlighet}</span></div>}
                        {review.villeAnbefalt && <div className="flex items-center gap-2 text-xs"><span className="w-24 text-stone-500">Ville anbefalt</span><div className="flex-1 h-1.5 bg-stone-800 rounded-full overflow-hidden"><div className="h-full bg-[#D4AF37] rounded-full" style={{ width: `${(review.villeAnbefalt / 5) * 100}%` }} /></div><span className="w-6 text-right text-[#D4AF37]">{review.villeAnbefalt}</span></div>}
                      </div>
                    )}

                    {review.images && review.images.length > 0 && (
                      <div className="flex flex-wrap gap-2 mb-4">
                        {review.images.slice(0, 3).map((img, idx) => (
                          <div key={idx} className="w-16 h-16 rounded-lg overflow-hidden">
                            {img.endsWith(".mp4") ? (
                              <div className="w-full h-full bg-stone-800 flex items-center justify-center"><Play size={14} className="text-stone-400" /></div>
                            ) : (
                              <img src={img} alt="" className="w-full h-full object-cover" />
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs text-stone-500">
                      <span>{formatDate(review.createdAt)}</span>
                      {review.helpfulCount > 0 && (
                        <span className="flex items-center gap-1"><ThumbsUp size={12} /> {review.helpfulCount}</span>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </div>
        )}

        <motion.div initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} className="text-center mt-12">
          <a href="/bestill" className="inline-flex items-center gap-2 px-8 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all" data-testid="link-bestill">
            <ShoppingCart size={18} />
            Bestill Royal Tan
          </a>
        </motion.div>
      </div>

      <Footer />
    </div>
  );
}
