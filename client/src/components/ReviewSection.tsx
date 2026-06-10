import { useState, useRef, useCallback, type ChangeEvent, type DragEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Star, ChevronLeft, ChevronRight, Play, X, Quote, ShoppingCart, ThumbsUp, Video, CheckCircle, Upload, FileVideo, Pen } from "lucide-react";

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

interface PublicVideoReview {
  id: string;
  firstName: string;
  videoUrl: string;
  thumbnailUrl: string | null;
}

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
      <span className="w-28 text-stone-400 text-sm">{label}</span>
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

function VideoStoryModal({
  videos,
  initialIndex,
  isOpen,
  onClose
}: {
  videos: PublicVideoReview[];
  initialIndex: number;
  isOpen: boolean;
  onClose: () => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const currentVideo = videos[currentIndex];

  const goNext = () => setCurrentIndex((i) => (i + 1) % videos.length);
  const goPrev = () => setCurrentIndex((i) => (i - 1 + videos.length) % videos.length);

  if (!isOpen || !currentVideo) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black flex items-center justify-center"
        onClick={onClose}
      >
        <button
          onClick={(e) => { e.stopPropagation(); onClose(); }}
          className="absolute top-4 right-4 z-50 text-white/70 hover:text-white p-2"
          data-testid="button-close-video"
        >
          <X size={28} />
        </button>

        {videos.length > 1 && (
          <>
            <button
              onClick={(e) => { e.stopPropagation(); goPrev(); }}
              className="absolute left-4 top-1/2 -translate-y-1/2 z-50 bg-white/20 hover:bg-white/30 rounded-full p-2"
              data-testid="button-prev-video"
            >
              <ChevronLeft size={24} className="text-white" />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); goNext(); }}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-50 bg-white/20 hover:bg-white/30 rounded-full p-2"
              data-testid="button-next-video"
            >
              <ChevronRight size={24} className="text-white" />
            </button>
          </>
        )}

        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex gap-1 z-50">
          {videos.map((_, idx) => (
            <div
              key={idx}
              className={`w-1.5 h-1.5 rounded-full transition-colors ${idx === currentIndex ? 'bg-[#D4AF37]' : 'bg-white/30'}`}
            />
          ))}
        </div>

        <div
          className="relative w-full max-w-sm h-full max-h-[90vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <video
            src={currentVideo.videoUrl}
            controls
            autoPlay
            className="w-full h-full object-contain bg-black rounded-xl"
            data-testid="video-player"
          />

          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 to-transparent p-6 rounded-b-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-gradient-to-br from-[#D4AF37] to-[#F4E5A3] rounded-full flex items-center justify-center text-black font-bold text-lg">
                {currentVideo.firstName[0]}
              </div>
              <div className="flex-1">
                <p className="text-white font-medium">{currentVideo.firstName}</p>
                <p className="text-white/60 text-sm flex items-center gap-1">
                  <CheckCircle size={12} className="text-[#D4AF37]" /> Verifisert kunde
                </p>
              </div>
            </div>
            <a
              href="/#kjop"
              className="flex items-center justify-center gap-2 w-full py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all"
            >
              <ShoppingCart size={18} />
              Bestill Ditt Produkt
            </a>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

function ReviewMediaLightbox({
  images,
  initialIndex,
  isOpen,
  onClose,
}: {
  images: string[];
  initialIndex: number;
  isOpen: boolean;
  onClose: () => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  const goNext = () => setCurrentIndex((i) => (i + 1) % images.length);
  const goPrev = () => setCurrentIndex((i) => (i - 1 + images.length) % images.length);

  if (!isOpen || images.length === 0) return null;

  const current = images[currentIndex];
  const isVideo = current.endsWith(".mp4");

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center"
        onClick={onClose}
        data-testid="lightbox-overlay"
      >
        <button
          onClick={(e) => { e.stopPropagation(); onClose(); }}
          className="absolute top-4 right-4 z-50 text-white/70 hover:text-white p-2"
          data-testid="button-close-lightbox"
        >
          <X size={28} />
        </button>

        {images.length > 1 && (
          <>
            <button
              onClick={(e) => { e.stopPropagation(); goPrev(); }}
              className="absolute left-4 top-1/2 -translate-y-1/2 z-50 bg-white/20 hover:bg-white/30 rounded-full p-2"
              data-testid="button-prev-lightbox"
            >
              <ChevronLeft size={24} className="text-white" />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); goNext(); }}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-50 bg-white/20 hover:bg-white/30 rounded-full p-2"
              data-testid="button-next-lightbox"
            >
              <ChevronRight size={24} className="text-white" />
            </button>
          </>
        )}

        <div onClick={(e) => e.stopPropagation()} className="max-w-2xl w-full px-4">
          {isVideo ? (
            <video
              src={current}
              controls
              autoPlay
              className="w-full max-h-[80vh] object-contain rounded-xl"
              data-testid="lightbox-video"
            />
          ) : (
            <img
              src={current}
              alt=""
              className="w-full max-h-[80vh] object-contain rounded-xl"
              data-testid="lightbox-image"
            />
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

interface UploadFile {
  file: File;
  id: string;
  progress: number;
  url: string | null;
  previewUrl: string;
  isVideo: boolean;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4"];
const MAX_FILES = 5;

function ReviewForm({ onSuccess }: { onSuccess: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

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

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
  };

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !content.trim() || rating === 0) return;
    setSubmitting(true);
    setError(null);

    try {
      const imageUrls: string[] = [];
      for (const uf of files) {
        if (uf.url) {
          imageUrls.push(uf.url);
        } else {
          const url = await uploadFile(uf);
          imageUrls.push(url);
        }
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
        }),
      });

      if (!res.ok) throw new Error("Kunne ikke sende anmeldelse");
      setSubmitted(true);
      onSuccess();
    } catch (err: any) {
      setError(err.message || "Noe gikk galt");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 text-center mb-12"
        data-testid="review-success-message"
      >
        <CheckCircle size={48} className="text-[#D4AF37] mx-auto mb-4" />
        <h3 className="text-xl font-serif text-white mb-2">Takk for din anmeldelse!</h3>
        <p className="text-stone-400">Din anmeldelse vil bli gjennomgått og publisert snart.</p>
      </motion.div>
    );
  }

  return (
    <motion.form
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      onSubmit={handleSubmit}
      className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800 mb-12"
      data-testid="review-form"
    >
      <h3 className="text-xl font-serif text-white mb-6">Skriv en anmeldelse</h3>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-sm text-stone-400 mb-1">Navn *</label>
          <input
            type="text"
            name="name"
            autoComplete="name"
            value={name}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
            required
            className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
            placeholder="Ditt navn"
            data-testid="input-review-name"
          />
        </div>
        <div>
          <label className="block text-sm text-stone-400 mb-1">E-post (valgfritt)</label>
          <input
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
            className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
            placeholder="din@epost.no"
            data-testid="input-review-email"
          />
        </div>
      </div>

      <div className="mb-4">
        <label className="block text-sm text-stone-400 mb-1">Vurdering *</label>
        <div className="flex items-center gap-1" data-testid="rating-selector">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              onClick={() => setRating(star)}
              onMouseEnter={() => setHoverRating(star)}
              onMouseLeave={() => setHoverRating(0)}
              className="p-0.5 transition-transform hover:scale-110"
              data-testid={`rating-star-${star}`}
            >
              <Star
                size={28}
                className={
                  star <= (hoverRating || rating)
                    ? "text-[#D4AF37] fill-[#D4AF37]"
                    : "text-stone-600"
                }
              />
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4">
        <label className="block text-sm text-stone-400 mb-1">Tittel (valgfritt)</label>
        <input
          type="text"
          value={title}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
          className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
          placeholder="Kort oppsummering"
          data-testid="input-review-title"
        />
      </div>

      <div className="mb-4">
        <label className="block text-sm text-stone-400 mb-1">Din anmeldelse *</label>
        <textarea
          value={content}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setContent(e.target.value)}
          required
          rows={4}
          className="w-full bg-stone-800 border border-stone-700 rounded-lg px-4 py-2.5 text-white placeholder-stone-500 focus:outline-none focus:border-[#D4AF37] transition-colors resize-none"
          placeholder="Fortell oss om din opplevelse med Ditt Produkt..."
          data-testid="input-review-content"
        />
      </div>

      <div className="mb-6">
        <label className="block text-sm text-stone-400 mb-2">Bilder / Video (maks {MAX_FILES} filer)</label>
        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
            dragOver
              ? "border-[#D4AF37] bg-[#D4AF37]/5"
              : "border-stone-700 hover:border-stone-500"
          } ${files.length >= MAX_FILES ? "opacity-50 pointer-events-none" : ""}`}
          data-testid="upload-dropzone"
        >
          <Upload size={32} className="mx-auto text-stone-500 mb-2" />
          <p className="text-stone-400 text-sm">Dra og slipp filer her, eller klikk for å velge</p>
          <p className="text-stone-500 text-xs mt-1">JPG, PNG, WEBP, MP4</p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_TYPES.join(",")}
            className="hidden"
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
            data-testid="input-file-upload"
          />
        </div>

        {files.length > 0 && (
          <div className="flex flex-wrap gap-3 mt-3">
            {files.map((uf) => (
              <div key={uf.id} className="relative w-20 h-20 rounded-lg overflow-hidden group" data-testid={`upload-preview-${uf.id}`}>
                {uf.isVideo ? (
                  <div className="w-full h-full bg-stone-800 flex items-center justify-center">
                    <FileVideo size={28} className="text-stone-400" />
                  </div>
                ) : (
                  <img src={uf.previewUrl} alt="" className="w-full h-full object-cover" />
                )}
                {uf.isVideo && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Play size={16} className="text-white/80" fill="currentColor" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); removeFile(uf.id); }}
                  className="absolute top-0.5 right-0.5 w-5 h-5 bg-black/70 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  data-testid={`remove-file-${uf.id}`}
                >
                  <X size={12} className="text-white" />
                </button>
                {uf.progress > 0 && uf.progress < 100 && (
                  <div className="absolute bottom-0 left-0 right-0 h-1 bg-stone-700">
                    <div
                      className="h-full bg-[#D4AF37] transition-all"
                      style={{ width: `${uf.progress}%` }}
                      data-testid={`upload-progress-${uf.id}`}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <p className="text-red-400 text-sm mb-4" data-testid="review-error">{error}</p>
      )}

      <button
        type="submit"
        disabled={submitting || !name.trim() || !content.trim() || rating === 0}
        className="w-full md:w-auto px-8 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        data-testid="button-submit-review"
      >
        {submitting ? "Sender..." : "Send anmeldelse"}
      </button>
    </motion.form>
  );
}

export function ReviewSection() {
  const [videoPlayerOpen, setVideoPlayerOpen] = useState(false);
  const [videoPlayerIndex, setVideoPlayerIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const { data: stats } = useQuery<ReviewStats>({
    queryKey: ["public-review-stats"],
    queryFn: async () => {
      const res = await fetch("/api/reviews/stats");
      return res.json();
    },
  });

  const { data: reviews = [] } = useQuery<PublicReview[]>({
    queryKey: ["public-reviews"],
    queryFn: async () => {
      const res = await fetch("/api/reviews?limit=6");
      return res.json();
    },
  });

  const { data: videoReviews = [] } = useQuery<PublicVideoReview[]>({
    queryKey: ["public-video-reviews"],
    queryFn: async () => {
      const res = await fetch("/api/video-reviews");
      return res.json();
    },
  });

  const scrollLeft = () => scrollRef.current?.scrollBy({ left: -320, behavior: "smooth" });
  const scrollRight = () => scrollRef.current?.scrollBy({ left: 320, behavior: "smooth" });

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  };

  const hasReviews = reviews.length > 0;
  const hasVideoReviews = videoReviews.length > 0;

  if (!hasReviews && !hasVideoReviews) return null;

  return (
    <section className="py-20 bg-[#1C1C1C]" id="anmeldelser">
      <div className="container mx-auto px-4 max-w-7xl">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-12"
        >
          <h2 className="text-3xl md:text-4xl font-serif text-white mb-4">
            Hva kundene sier om <span className="text-[#D4AF37]">Ditt Produkt</span>
          </h2>
          <p className="text-stone-400 max-w-2xl mx-auto mb-6">
            Ekte anmeldelser fra fornøyde kunder som har opplevd fordelene med betakaroten
          </p>
          {!showReviewForm && (
            <button
              onClick={() => setShowReviewForm(true)}
              className="inline-flex items-center gap-2 px-6 py-2.5 border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/10 font-medium rounded-lg transition-colors"
              data-testid="button-toggle-review-form"
            >
              <Pen size={16} />
              Skriv en anmeldelse
            </button>
          )}
        </motion.div>

        <AnimatePresence>
          {showReviewForm && (
            <ReviewForm
              onSuccess={() => {
                queryClient.invalidateQueries({ queryKey: ["public-reviews"] });
                queryClient.invalidateQueries({ queryKey: ["public-review-stats"] });
              }}
            />
          )}
        </AnimatePresence>

        {stats && stats.approvedReviews > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-12"
          >
            <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800">
              <div className="flex items-center gap-6 mb-6">
                <div className="text-center">
                  <p className="text-5xl font-bold text-[#D4AF37]">{stats.averageRating}</p>
                  <StarRating rating={Math.round(stats.averageRating)} size={18} />
                  <p className="text-stone-500 text-sm mt-1">{stats.approvedReviews} anmeldelser</p>
                </div>
                <div className="flex-1 space-y-2">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = reviews.filter(r => r.rating === star).length;
                    const percentage = reviews.length > 0 ? (count / reviews.length) * 100 : 0;
                    return (
                      <div key={star} className="flex items-center gap-2 text-sm">
                        <span className="w-6 text-stone-500">{star}★</span>
                        <div className="flex-1 h-2 bg-stone-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#D4AF37] rounded-full"
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                        <span className="w-8 text-right text-stone-500">{count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800">
              <h3 className="text-lg font-medium text-white mb-4">Effekt-vurdering</h3>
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

        {hasVideoReviews && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-12"
          >
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-medium text-white flex items-center gap-2">
                <Video size={20} className="text-[#D4AF37]" />
                Video-historier
              </h3>
            </div>
            <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-hide">
              {videoReviews.map((video, index) => (
                <motion.div
                  key={video.id}
                  initial={{ opacity: 0, scale: 0.9 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 }}
                  className="relative w-32 h-56 flex-shrink-0 rounded-xl overflow-hidden cursor-pointer group"
                  onClick={() => {
                    setVideoPlayerIndex(index);
                    setVideoPlayerOpen(true);
                  }}
                  data-testid={`video-story-${video.id}`}
                >
                  {video.thumbnailUrl ? (
                    <img src={video.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <video src={video.videoUrl} className="w-full h-full object-cover" muted />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/80" />
                  <div className="absolute inset-0 flex items-center justify-center group-hover:bg-black/30 transition-colors">
                    <div className="w-12 h-12 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center group-hover:scale-110 transition-transform">
                      <Play size={20} className="text-white ml-0.5" fill="currentColor" />
                    </div>
                  </div>
                  <div className="absolute bottom-3 left-3 right-3">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 bg-gradient-to-br from-[#D4AF37] to-[#F4E5A3] rounded-full flex items-center justify-center text-black text-xs font-bold">
                        {video.firstName[0]}
                      </div>
                      <span className="text-white text-sm font-medium truncate">{video.firstName}</span>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        {hasReviews && (
          <div className="relative">
            <button
              onClick={scrollLeft}
              className="absolute -left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-stone-800/80 hover:bg-stone-700 rounded-full flex items-center justify-center text-white transition-colors hidden md:flex"
              data-testid="scroll-reviews-left"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              onClick={scrollRight}
              className="absolute -right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-stone-800/80 hover:bg-stone-700 rounded-full flex items-center justify-center text-white transition-colors hidden md:flex"
              data-testid="scroll-reviews-right"
            >
              <ChevronRight size={20} />
            </button>

            <div
              ref={scrollRef}
              className="flex gap-6 overflow-x-auto pb-4 scrollbar-hide snap-x snap-mandatory"
            >
              {reviews.map((review, index) => (
                <motion.div
                  key={review.id}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 }}
                  className="flex-shrink-0 w-[300px] md:w-[340px] bg-stone-900/50 rounded-xl p-6 border border-stone-800 snap-start"
                  data-testid={`review-card-${review.id}`}
                >
                  <div className="flex items-start gap-3 mb-4">
                    <Quote size={24} className="text-[#D4AF37]/30 flex-shrink-0 mt-1" />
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

                  {review.images && review.images.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-4" data-testid={`review-images-${review.id}`}>
                      {review.images.slice(0, 5).map((img, imgIndex) => {
                        const isVid = img.endsWith(".mp4");
                        return (
                          <button
                            key={imgIndex}
                            className="relative w-[80px] h-[80px] rounded-lg overflow-hidden cursor-pointer flex-shrink-0"
                            onClick={() => {
                              setLightboxImages(review.images);
                              setLightboxIndex(imgIndex);
                              setLightboxOpen(true);
                            }}
                            data-testid={`review-thumbnail-${review.id}-${imgIndex}`}
                          >
                            {isVid ? (
                              <>
                                <video src={img} className="w-full h-full object-cover" muted />
                                <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                  <Play size={16} className="text-white" fill="currentColor" />
                                </div>
                              </>
                            ) : (
                              <img src={img} alt="" className="w-full h-full object-cover" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <span>{formatDate(review.createdAt)}</span>
                    {review.helpfulCount > 0 && (
                      <span className="flex items-center gap-1">
                        <ThumbsUp size={12} /> {review.helpfulCount}
                      </span>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        )}

        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          className="text-center mt-8"
        >
          <a
            href="/#kjop"
            className="inline-flex items-center gap-2 px-8 py-3 bg-gradient-to-r from-[#D4AF37] to-[#C9A432] hover:from-[#C9A432] hover:to-[#B89D2B] text-black font-semibold rounded-lg transition-all"
          >
            <ShoppingCart size={18} />
            Bli en av våre fornøyde kunder
          </a>
        </motion.div>
      </div>

      <VideoStoryModal
        videos={videoReviews}
        initialIndex={videoPlayerIndex}
        isOpen={videoPlayerOpen}
        onClose={() => setVideoPlayerOpen(false)}
      />

      <ReviewMediaLightbox
        images={lightboxImages}
        initialIndex={lightboxIndex}
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
      />
    </section>
  );
}