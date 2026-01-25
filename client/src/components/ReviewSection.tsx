import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Star, ChevronLeft, ChevronRight, Play, X, Quote, ShoppingCart, ThumbsUp, Video, CheckCircle } from "lucide-react";

interface ReviewStats {
  totalReviews: number;
  approvedReviews: number;
  pendingReviews: number;
  averageRating: number;
  attributeAverages: {
    solbrunGlod: number;
    hudkvalitet: number;
    har: number;
    negler: number;
    generellEffekt: number;
  };
}

interface PublicReview {
  id: string;
  customerName: string;
  rating: number;
  title: string;
  content: string;
  solbrunGlod: number | null;
  hudkvalitet: number | null;
  har: number | null;
  negler: number | null;
  generellEffekt: number | null;
  verifiedPurchase: boolean;
  helpfulCount: number;
  createdAt: string;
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
              Prøv Royal Tan selv
            </a>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

export function ReviewSection() {
  const [videoPlayerOpen, setVideoPlayerOpen] = useState(false);
  const [videoPlayerIndex, setVideoPlayerIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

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
            Hva kundene sier om <span className="text-[#D4AF37]">Royal Tan</span>
          </h2>
          <p className="text-stone-400 max-w-2xl mx-auto">
            Ekte anmeldelser fra fornøyde kunder som har opplevd fordelene med betakaroten
          </p>
        </motion.div>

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
                <AttributeBarometer label="Solbrun glød" value={stats.attributeAverages.solbrunGlod || 0} />
                <AttributeBarometer label="Hudkvalitet" value={stats.attributeAverages.hudkvalitet || 0} />
                <AttributeBarometer label="Hår" value={stats.attributeAverages.har || 0} />
                <AttributeBarometer label="Negler" value={stats.attributeAverages.negler || 0} />
                <AttributeBarometer label="Generell effekt" value={stats.attributeAverages.generellEffekt || 0} />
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
    </section>
  );
}