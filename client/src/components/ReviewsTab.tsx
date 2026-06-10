import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import {
  Star,
  Video,
  CheckCircle,
  XCircle,
  Clock,
  Eye,
  Mail,
  Gift,
  Trash2,
  Play,
  X,
  ChevronLeft,
  ChevronRight,
  ShoppingCart
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

interface ProductReview {
  id: string;
  orderId: string | null;
  productSlug: string | null;
  productLinkReviewed: boolean;
  // Task #1067 — Audit-info for manuell produkt-tilknytning. Backend
  // beriker GET /api/admin/reviews med visningsnavn på admin-en, så
  // UI slipper å gjøre et ekstra oppslag.
  productLinkReviewedBy: string | null;
  productLinkReviewedAt: string | null;
  productLinkReviewedByName: string | null;
  customerEmail: string;
  customerName: string;
  rating: number;
  title: string;
  content: string;
  gyllenGlod: number | null;
  hudkvalitet: number | null;
  opplevdVerdi: number | null;
  brukervennlighet: number | null;
  villeAnbefalt: number | null;
  images: string | null;
  status: string;
  rejectionReason: string | null;
  verifiedPurchase: boolean;
  helpfulCount: number;
  notHelpfulCount: number;
  rewardCode: string | null;
  rewardSent: boolean;
  rewardSentAt: string | null;
  createdAt: string;
  approvedAt: string | null;
}

interface ReviewProductOption {
  slug: string;
  name: string;
  // Task #1066 — kvantum og snapshot-enhetspris (kr) fra
  // `order_items`. 0 for katalog-fallback (allProducts).
  quantity: number;
  unitPrice: number;
}

// Task #1066 — Sammendrag av ordren anmeldelsen tilhører.
// `missing=true` betyr at orderId peker på en slettet ordre.
interface ReviewOrderSummary {
  id: string;
  orderNumber: string | null;
  createdAt: string;
  total: number;
  currency: string | null;
  missing: boolean;
}

interface ReviewProductOptionsResponse {
  reviewId: string;
  currentProductSlug: string | null;
  productLinkReviewed: boolean;
  orderId: string | null;
  order: ReviewOrderSummary | null;
  orderProducts: ReviewProductOption[];
  allProducts: ReviewProductOption[];
}

interface VideoReview {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  birthdate: string | null;
  socialMediaLink: string | null;
  videoUrl: string;
  videoPath: string | null;
  thumbnailUrl: string | null;
  duration: number | null;
  status: string;
  rejectionReason: string | null;
  moderatorNotes: string | null;
  giftCardCode: string | null;
  giftCardSent: boolean;
  giftCardSentAt: string | null;
  termsAccepted: boolean;
  ageConfirmed: boolean;
  createdAt: string;
  approvedAt: string | null;
}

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

function StarRating({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={star <= rating ? "text-[#D4AF37] fill-[#D4AF37]" : "text-stone-500"}
        />
      ))}
    </div>
  );
}

function AttributeBar({ label, value, max = 5 }: { label: string; value: number | null; max?: number }) {
  const percentage = value !== null ? (value / max) * 100 : 0;
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-24 text-stone-600 text-xs">{label}</span>
      <div className="flex-1 h-2 bg-stone-200 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-[#D4AF37] to-[#F4E5A3] rounded-full transition-all"
          style={{ width: `${percentage}%` }}
        />
      </div>
      <span className="w-8 text-right text-xs font-medium">{value !== null ? value.toFixed(1) : "-"}</span>
    </div>
  );
}

function VideoStoryModal({
  videos,
  initialIndex,
  isOpen,
  onClose
}: {
  videos: VideoReview[];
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

        <div
          className="relative w-full max-w-sm h-full max-h-[90vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <video
            src={currentVideo.videoUrl}
            controls
            autoPlay
            className="w-full h-full object-contain bg-black"
            data-testid="video-player"
          />

          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-[#D4AF37] rounded-full flex items-center justify-center text-black font-bold">
                {currentVideo.firstName[0]}
              </div>
              <div className="flex-1">
                <p className="text-white font-medium text-sm">{currentVideo.firstName} {currentVideo.lastName}</p>
                <p className="text-white/60 text-xs">Ditt Produkt</p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between bg-white/10 backdrop-blur rounded-lg p-2">
              <div>
                <p className="text-white font-medium text-sm">Ditt Produkt Betakaroten</p>
                <p className="text-[#D4AF37] text-sm">kr 399,-</p>
              </div>
              <Button size="sm" className="bg-[#D4AF37] hover:bg-[#C9A432] text-black font-medium">
                <ShoppingCart size={14} className="mr-1" />
                Kjøp nå
              </Button>
            </div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

export function ReviewsTab() {
  const [activeSubTab, setActiveSubTab] = useState<"written" | "video">("written");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  // Task #1057 — Eget filter for "anmeldelser uten produkt-tilknytning".
  // Holdes som egen state ved siden av status-filteret slik at en
  // moderator kan kombinere "venter" + "mangler produkt", eller bare
  // se hele restansen på tvers av status.
  const [missingProductOnly, setMissingProductOnly] = useState(false);
  const [selectedReview, setSelectedReview] = useState<ProductReview | null>(null);
  const [selectedVideoReview, setSelectedVideoReview] = useState<VideoReview | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [showRejectionDialog, setShowRejectionDialog] = useState(false);
  const [videoPlayerOpen, setVideoPlayerOpen] = useState(false);
  const [videoPlayerIndex, setVideoPlayerIndex] = useState(0);
  // Task #1057 — Lokal state for "Knytt til produkt"-dialogen.
  const [linkDialogReview, setLinkDialogReview] = useState<ProductReview | null>(null);
  const [linkSlugChoice, setLinkSlugChoice] = useState<string>("");

  const queryClient = useQueryClient();

  const { data: reviews = [], isLoading: reviewsLoading } = useQuery<ProductReview[]>({
    queryKey: ["admin-reviews", statusFilter, missingProductOnly],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (missingProductOnly) params.set("missingProductLink", "1");
      const qs = params.toString();
      const url = qs ? `/api/admin/reviews?${qs}` : "/api/admin/reviews";
      const res = await fetch(url);
      return res.json();
    },
  });

  const { data: missingCountData } = useQuery<{ count: number }>({
    queryKey: ["admin-reviews-missing-product-count"],
    queryFn: async () => {
      const res = await fetch("/api/admin/reviews/missing-product-link/count");
      return res.json();
    },
  });
  const missingProductCount = missingCountData?.count ?? 0;

  const { data: videoReviews = [], isLoading: videoLoading } = useQuery<VideoReview[]>({
    queryKey: ["admin-video-reviews", statusFilter],
    queryFn: async () => {
      const url = statusFilter === "all" ? "/api/admin/video-reviews" : `/api/admin/video-reviews?status=${statusFilter}`;
      const res = await fetch(url);
      return res.json();
    },
  });

  const { data: stats } = useQuery<ReviewStats>({
    queryKey: ["review-stats"],
    queryFn: async () => {
      const res = await fetch("/api/admin/reviews/stats");
      return res.json();
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/reviews/${id}/approve`, { method: "POST" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-reviews"] });
      queryClient.invalidateQueries({ queryKey: ["review-stats"] });
      setSelectedReview(null);
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await fetch(`/api/admin/reviews/${id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-reviews"] });
      queryClient.invalidateQueries({ queryKey: ["review-stats"] });
      setSelectedReview(null);
      setShowRejectionDialog(false);
      setRejectionReason("");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/admin/reviews/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-reviews"] });
      queryClient.invalidateQueries({ queryKey: ["review-stats"] });
    },
  });

  const markRewardSentMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/reviews/${id}/mark-reward-sent`, { method: "POST" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-reviews"] });
    },
  });

  // Task #1057 — Henter produkt-valg når link-dialogen åpnes for en
  // konkret anmeldelse. `enabled` slår av spørringen når dialogen er
  // lukket så vi ikke fyrer av et kall ved hver render.
  const { data: linkOptions, isLoading: linkOptionsLoading } = useQuery<ReviewProductOptionsResponse>({
    queryKey: ["admin-review-product-options", linkDialogReview?.id],
    queryFn: async () => {
      const res = await fetch(`/api/admin/reviews/${linkDialogReview!.id}/product-options`);
      if (!res.ok) throw new Error("Kunne ikke hente produkter");
      return res.json();
    },
    enabled: !!linkDialogReview,
  });

  const linkProductMutation = useMutation({
    mutationFn: async ({ id, productSlug }: { id: string; productSlug: string | null }) => {
      const res = await fetch(`/api/admin/reviews/${id}/link-product`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productSlug }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || "Kunne ikke lenke");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-reviews"] });
      queryClient.invalidateQueries({ queryKey: ["admin-reviews-missing-product-count"] });
      setLinkDialogReview(null);
      setLinkSlugChoice("");
    },
  });

  const approveVideoMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/video-reviews/${id}/approve`, { method: "POST" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-video-reviews"] });
      setSelectedVideoReview(null);
    },
  });

  const rejectVideoMutation = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await fetch(`/api/admin/video-reviews/${id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-video-reviews"] });
      setSelectedVideoReview(null);
      setShowRejectionDialog(false);
      setRejectionReason("");
    },
  });

  const deleteVideoMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/admin/video-reviews/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-video-reviews"] });
    },
  });

  const markGiftSentMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/video-reviews/${id}/mark-gift-sent`, { method: "POST" });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-video-reviews"] });
    },
  });

  const approvedVideos = videoReviews.filter(v => v.status === "approved");

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "approved":
        return <span className="px-2 py-0.5 text-xs bg-green-100 text-green-700">Godkjent</span>;
      case "rejected":
        return <span className="px-2 py-0.5 text-xs bg-red-100 text-red-700">Avvist</span>;
      default:
        return <span className="px-2 py-0.5 text-xs bg-amber-100 text-amber-700">Venter</span>;
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Anmeldelser</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveSubTab("written")}
            className={`px-4 py-2 text-sm rounded-lg transition-colors flex items-center gap-2 ${
              activeSubTab === "written"
                ? "bg-[#D4AF37] text-black font-medium"
                : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid="tab-written-reviews"
          >
            <Star size={16} />
            Skriftlige ({reviews.length})
          </button>
          <button
            onClick={() => setActiveSubTab("video")}
            className={`px-4 py-2 text-sm rounded-lg transition-colors flex items-center gap-2 ${
              activeSubTab === "video"
                ? "bg-[#D4AF37] text-black font-medium"
                : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid="tab-video-reviews"
          >
            <Video size={16} />
            Video ({videoReviews.length})
          </button>
        </div>
      </div>

      {/* Stats Overview */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-px bg-stone-200 border border-stone-200 mb-8">
          <div className="bg-white p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-stone-500 text-sm">Totalt</span>
              <Star size={18} className="text-[#D4AF37]" />
            </div>
            <p className="text-2xl font-bold text-[#1C1C1C]">{stats.totalReviews}</p>
          </div>
          <div className="bg-white p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-stone-500 text-sm">Venter</span>
              <Clock size={18} className="text-amber-500" />
            </div>
            <p className="text-2xl font-bold text-[#1C1C1C]">{stats.pendingReviews}</p>
          </div>
          <div className="bg-white p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-stone-500 text-sm">Godkjent</span>
              <CheckCircle size={18} className="text-green-500" />
            </div>
            <p className="text-2xl font-bold text-[#1C1C1C]">{stats.approvedReviews}</p>
          </div>
          <div className="bg-white p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-stone-500 text-sm">Snitt</span>
              <Star size={18} className="text-[#D4AF37] fill-[#D4AF37]" />
            </div>
            <div className="flex items-center gap-2">
              <p className="text-2xl font-bold text-[#1C1C1C]">{stats.averageRating}</p>
              <StarRating rating={Math.round(stats.averageRating)} size={14} />
            </div>
          </div>
        </div>
      )}

      {/* Status Filter */}
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        <span className="text-sm text-stone-500">Status:</span>
        {["all", "pending", "approved", "rejected"].map((status) => (
          <button
            key={status}
            onClick={() => setStatusFilter(status)}
            className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
              statusFilter === status
                ? "bg-[#D4AF37] text-black font-medium"
                : "bg-stone-100 text-stone-600 hover:bg-stone-200"
            }`}
            data-testid={`filter-${status}`}
          >
            {status === "all" ? "Alle" : status === "pending" ? "Venter" : status === "approved" ? "Godkjent" : "Avvist"}
          </button>
        ))}
        {/* Task #1057 — toggle for å se anmeldelser uten produkt-link.
            Badge-tallet kommer fra det dedikerte count-endepunktet
            (uavhengig av status-filter) så moderator alltid ser hvor
            stor køen er, selv når den ikke er valgt. */}
        <span className="text-sm text-stone-500 ml-3">Produkt:</span>
        <button
          type="button"
          onClick={() => setMissingProductOnly((v) => !v)}
          className={`px-3 py-1.5 text-sm rounded-lg transition-colors flex items-center gap-1.5 ${
            missingProductOnly
              ? "bg-amber-500 text-black font-medium"
              : "bg-stone-100 text-stone-600 hover:bg-stone-200"
          }`}
          data-testid="filter-missing-product"
          aria-pressed={missingProductOnly}
        >
          Mangler produkt
          <span
            className={`text-[11px] px-1.5 py-0.5 rounded-full tabular-nums ${
              missingProductOnly ? "bg-amber-700/30 text-black" : "bg-amber-100 text-amber-700"
            }`}
            data-testid="badge-missing-product-count"
          >
            {missingProductCount}
          </span>
        </button>
      </div>

      {/* Written Reviews Tab */}
      {activeSubTab === "written" && (
        <div className="space-y-4">
          {reviewsLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-white border border-stone-200 p-6 animate-pulse">
                  <div className="h-4 bg-stone-200 w-1/3 mb-2" />
                  <div className="h-4 bg-stone-200 w-2/3" />
                </div>
              ))}
            </div>
          ) : reviews.length === 0 ? (
            <div className="bg-white border border-stone-200 p-12 text-center">
              <Star size={48} className="mx-auto text-stone-500 mb-4" />
              <p className="text-stone-500">Ingen anmeldelser funnet</p>
            </div>
          ) : (
            reviews.map((review) => (
              <div key={review.id} className="bg-white border border-stone-200 p-6" data-testid={`review-card-${review.id}`}>
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2 flex-wrap">
                      <span className="font-medium text-[#1C1C1C]">{review.customerName}</span>
                      <StarRating rating={review.rating} />
                      {getStatusBadge(review.status)}
                      {review.verifiedPurchase && (
                        <span className="px-2 py-0.5 text-xs bg-stone-100 text-stone-700 flex items-center gap-1">
                          <CheckCircle size={10} /> Verifisert kjøp
                        </span>
                      )}
                      {/* Task #1057 — Visuell indikator for produkt-tilknytning.
                          Tre tilstander: lenket (grønn), bekreftet ingen
                          tilknytning (grå), eller fortsatt uavklart (gul). */}
                      {review.productSlug ? (
                        <span
                          className="px-2 py-0.5 text-xs bg-green-50 text-green-700 flex items-center gap-1"
                          data-testid={`badge-product-linked-${review.id}`}
                        >
                          <CheckCircle size={10} /> Produkt: {review.productSlug}
                        </span>
                      ) : review.productLinkReviewed ? (
                        <span
                          className="px-2 py-0.5 text-xs bg-stone-100 text-stone-600"
                          data-testid={`badge-product-none-${review.id}`}
                        >
                          Ingen produkt-tilknytning
                        </span>
                      ) : (
                        <span
                          className="px-2 py-0.5 text-xs bg-amber-100 text-amber-800 flex items-center gap-1"
                          data-testid={`badge-product-missing-${review.id}`}
                        >
                          Mangler produkt
                        </span>
                      )}
                    </div>
                    {/* Task #1067 — Liten audit-linje under badgen for
                        anmeldelser som er manuelt vurdert (lenket eller
                        bekreftet uten tilknytning). Vises kun når vi
                        har en aktør, så automatiske backfills/eldre
                        rader ikke får misvisende "Lenket av —". */}
                    {review.productLinkReviewed && review.productLinkReviewedAt && (
                      <div
                        className="text-xs text-stone-500 mb-2"
                        data-testid={`text-product-link-audit-${review.id}`}
                      >
                        Lenket av {review.productLinkReviewedByName ?? "ukjent"} den{" "}
                        {formatDate(review.productLinkReviewedAt)}
                      </div>
                    )}
                    <h4 className="font-medium text-[#1C1C1C] mb-1">{review.title}</h4>
                    <p className="text-stone-600 text-sm mb-3">{review.content}</p>

                    {review.images && (() => {
                      try {
                        const imgs: string[] = JSON.parse(review.images);
                        if (imgs.length > 0) {
                          return (
                            <div className="flex flex-wrap gap-2 mb-3" data-testid={`review-images-${review.id}`}>
                              {imgs.map((url, idx) => (
                                <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-stone-200">
                                  {url.endsWith(".mp4") ? (
                                    <div className="w-full h-full bg-stone-100 flex items-center justify-center">
                                      <Play size={16} className="text-stone-500" />
                                    </div>
                                  ) : (
                                    <img src={url} alt={`Bilde ${idx + 1}`} className="w-full h-full object-cover" />
                                  )}
                                </div>
                              ))}
                            </div>
                          );
                        }
                      } catch {}
                      return null;
                    })()}

                    {/* Attribute Ratings */}
                    <div className="grid grid-cols-2 gap-2 mb-3">
                      <AttributeBar label="Gyllen glød" value={review.gyllenGlod} />
                      <AttributeBar label="Hudkvalitet" value={review.hudkvalitet} />
                      <AttributeBar label="Opplevd verdi" value={review.opplevdVerdi} />
                      <AttributeBar label="Brukervennlighet" value={review.brukervennlighet} />
                      <AttributeBar label="Ville anbefalt" value={review.villeAnbefalt} />
                    </div>

                    <div className="flex items-center gap-4 text-xs text-stone-500">
                      <span>{formatDate(review.createdAt)}</span>
                      <span>{review.customerEmail}</span>
                      {review.helpfulCount > 0 && (
                        <span className="text-green-600">{review.helpfulCount} fant dette nyttig</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 ml-4">
                    {review.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => approveMutation.mutate(review.id)}
                          className="bg-green-500 hover:bg-green-600 text-white"
                          data-testid={`approve-review-${review.id}`}
                        >
                          <CheckCircle size={14} className="mr-1" /> Godkjenn
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedReview(review);
                            setShowRejectionDialog(true);
                          }}
                          className="border-red-300 text-red-600 hover:bg-red-50"
                          data-testid={`reject-review-${review.id}`}
                        >
                          <XCircle size={14} className="mr-1" /> Avvis
                        </Button>
                      </>
                    )}
                    {review.status === "approved" && review.rewardCode && !review.rewardSent && (
                      <Button
                        size="sm"
                        onClick={() => markRewardSentMutation.mutate(review.id)}
                        className="bg-[#D4AF37] hover:bg-[#C9A432] text-black"
                        data-testid={`send-reward-${review.id}`}
                      >
                        <Gift size={14} className="mr-1" /> Send belønning
                      </Button>
                    )}
                    {review.rewardCode && review.rewardSent && (
                      <span className="text-xs text-green-600 flex items-center gap-1">
                        <CheckCircle size={12} /> Sendt: {review.rewardCode}
                      </span>
                    )}
                    {/* Task #1057 — Knapp for å åpne produkt-link-dialogen.
                        Vises på alle anmeldelser uten slug, slik at en
                        moderator kan rette opp historiske rader hvor
                        backfill-jobben ikke fant en match. */}
                    {!review.productSlug && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setLinkDialogReview(review);
                          setLinkSlugChoice("");
                        }}
                        className="border-amber-400 text-amber-700 hover:bg-amber-50"
                        data-testid={`link-product-${review.id}`}
                      >
                        Knytt til produkt
                      </Button>
                    )}
                    {/* Task #1191 — Ett-klikks snarvei for å markere
                        anmeldelsen som "ingen produkt-tilknytning"
                        uten å gå via dialogen. Skjules når raden
                        allerede er vurdert (lenket eller bekreftet
                        uten tilknytning) så moderator ikke trigger
                        unødige POST-er på ferdige rader. */}
                    {!review.productSlug && !review.productLinkReviewed && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={linkProductMutation.isPending}
                        onClick={() => linkProductMutation.mutate({
                          id: review.id,
                          productSlug: null,
                        })}
                        className="text-stone-600 hover:bg-stone-100"
                        data-testid={`mark-no-product-${review.id}`}
                      >
                        Ingen produkt-tilknytning
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (confirm("Er du sikker på at du vil slette denne anmeldelsen?")) {
                          deleteMutation.mutate(review.id);
                        }
                      }}
                      className="text-stone-500 hover:text-red-600"
                      data-testid={`delete-review-${review.id}`}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Video Reviews Tab */}
      {activeSubTab === "video" && (
        <div className="space-y-4">
          {/* Video Story Carousel Preview */}
          {approvedVideos.length > 0 && (
            <div className="bg-gradient-to-r from-[#1C1C1C] to-stone-800 border border-stone-200 p-6 mb-6">
              <h3 className="text-white font-medium mb-4 flex items-center gap-2">
                <Eye size={18} /> Forhåndsvisning (Story-karusell)
              </h3>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {approvedVideos.slice(0, 6).map((video, index) => (
                  <div
                    key={video.id}
                    className="relative w-20 h-36 flex-shrink-0 rounded-lg overflow-hidden cursor-pointer group"
                    onClick={() => {
                      setVideoPlayerIndex(index);
                      setVideoPlayerOpen(true);
                    }}
                    data-testid={`video-thumbnail-${video.id}`}
                  >
                    {video.thumbnailUrl ? (
                      <img src={video.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-b from-[#D4AF37]/30 to-[#1C1C1C] flex items-center justify-center">
                        <span className="text-white text-xl font-bold">{video.firstName[0]}</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/30 group-hover:bg-black/50 transition-colors flex items-center justify-center">
                      <Play size={24} className="text-white opacity-80 group-hover:opacity-100" />
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 p-1">
                      <p className="text-white text-[10px] truncate">{video.firstName}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {videoLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-white border border-stone-200 p-6 animate-pulse">
                  <div className="h-4 bg-stone-200 w-1/3 mb-2" />
                  <div className="h-4 bg-stone-200 w-2/3" />
                </div>
              ))}
            </div>
          ) : videoReviews.length === 0 ? (
            <div className="bg-white border border-stone-200 p-12 text-center">
              <Video size={48} className="mx-auto text-stone-500 mb-4" />
              <p className="text-stone-500">Ingen videoanmeldelser funnet</p>
            </div>
          ) : (
            videoReviews.map((video) => (
              <div key={video.id} className="bg-white border border-stone-200 p-6" data-testid={`video-review-card-${video.id}`}>
                <div className="flex items-start gap-4">
                  <div
                    className="relative w-24 h-40 flex-shrink-0 rounded-lg overflow-hidden cursor-pointer group"
                    onClick={() => {
                      const idx = videoReviews.findIndex(v => v.id === video.id);
                      setVideoPlayerIndex(idx);
                      setVideoPlayerOpen(true);
                    }}
                  >
                    {video.thumbnailUrl ? (
                      <img src={video.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <video src={video.videoUrl} className="w-full h-full object-cover" muted />
                    )}
                    <div className="absolute inset-0 bg-black/30 group-hover:bg-black/50 transition-colors flex items-center justify-center">
                      <Play size={28} className="text-white" />
                    </div>
                  </div>

                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <span className="font-medium text-[#1C1C1C]">{video.firstName} {video.lastName}</span>
                      {getStatusBadge(video.status)}
                    </div>
                    <div className="space-y-1 text-sm text-stone-600 mb-3">
                      <p className="flex items-center gap-2"><Mail size={14} /> {video.email}</p>
                      <p>{video.phone}</p>
                      {video.socialMediaLink && (
                        <a href={video.socialMediaLink} target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] hover:underline">
                          {video.socialMediaLink}
                        </a>
                      )}
                    </div>
                    <div className="text-xs text-stone-500">
                      Lastet opp: {formatDate(video.createdAt)}
                      {video.termsAccepted && " • Vilkår akseptert"}
                      {video.ageConfirmed && " • 18+ bekreftet"}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    {video.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => approveVideoMutation.mutate(video.id)}
                          className="bg-green-500 hover:bg-green-600 text-white"
                          data-testid={`approve-video-${video.id}`}
                        >
                          <CheckCircle size={14} className="mr-1" /> Godkjenn
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedVideoReview(video);
                            setShowRejectionDialog(true);
                          }}
                          className="border-red-300 text-red-600 hover:bg-red-50"
                          data-testid={`reject-video-${video.id}`}
                        >
                          <XCircle size={14} className="mr-1" /> Avvis
                        </Button>
                      </>
                    )}
                    {video.status === "approved" && video.giftCardCode && !video.giftCardSent && (
                      <Button
                        size="sm"
                        onClick={() => markGiftSentMutation.mutate(video.id)}
                        className="bg-[#D4AF37] hover:bg-[#C9A432] text-black"
                        data-testid={`send-gift-${video.id}`}
                      >
                        <Gift size={14} className="mr-1" /> Send gavekort
                      </Button>
                    )}
                    {video.giftCardCode && video.giftCardSent && (
                      <span className="text-xs text-green-600 flex items-center gap-1">
                        <CheckCircle size={12} /> Sendt: {video.giftCardCode}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (confirm("Er du sikker på at du vil slette denne videoanmeldelsen?")) {
                          deleteVideoMutation.mutate(video.id);
                        }
                      }}
                      className="text-stone-500 hover:text-red-600"
                      data-testid={`delete-video-${video.id}`}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Rejection Dialog */}
      <Dialog open={showRejectionDialog} onOpenChange={setShowRejectionDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Avvis anmeldelse</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea
              placeholder="Begrunnelse for avvisning (valgfritt)..."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              rows={3}
              data-testid="input-rejection-reason"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowRejectionDialog(false)}>
                Avbryt
              </Button>
              <Button
                onClick={() => {
                  if (selectedReview) {
                    rejectMutation.mutate({ id: selectedReview.id, reason: rejectionReason });
                  } else if (selectedVideoReview) {
                    rejectVideoMutation.mutate({ id: selectedVideoReview.id, reason: rejectionReason });
                  }
                }}
                className="bg-red-500 hover:bg-red-600 text-white"
                data-testid="confirm-reject"
              >
                Avvis
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Task #1057 — Dialog for manuell produkt-tilknytning. Viser
          ordrelinjer som primære valg (klikk for å lenke direkte),
          deretter en katalog-velger for fri-pick, og til sist en
          "Ingen tilknytning"-knapp som markerer raden som vurdert
          uten å sette en slug. */}
      <Dialog
        open={!!linkDialogReview}
        onOpenChange={(open) => {
          if (!open) {
            setLinkDialogReview(null);
            setLinkSlugChoice("");
          }
        }}
      >
        <DialogContent data-testid="dialog-link-product">
          <DialogHeader>
            <DialogTitle>Knytt anmeldelse til produkt</DialogTitle>
          </DialogHeader>
          {linkDialogReview && (
            <div className="space-y-4">
              <div className="text-sm text-stone-600">
                <div className="font-medium text-[#1C1C1C]">{linkDialogReview.title}</div>
                <div className="text-xs text-stone-500">
                  {linkDialogReview.customerName} · {linkDialogReview.customerEmail}
                </div>
                {/* Task #1066 — Ordrenr / dato / total ved siden av kunden,
                    så moderator får ekstra kontekst når flere linjer
                    har like navn. */}
                {linkOptions?.order && !linkOptions.order.missing && (
                  <div className="text-xs text-stone-500 mt-1" data-testid="text-link-order-summary">
                    Ordre {linkOptions.order.orderNumber ? `#${linkOptions.order.orderNumber}` : `${linkOptions.order.id.slice(0, 8)}…`}
                    {linkOptions.order.createdAt && (
                      <> · {new Date(linkOptions.order.createdAt).toLocaleDateString("nb-NO", {
                        day: "2-digit", month: "2-digit", year: "numeric",
                      })}</>
                    )}
                    {" · "}
                    {linkOptions.order.total.toLocaleString("nb-NO")} {linkOptions.order.currency || "NOK"}
                  </div>
                )}
                {linkOptions?.order?.missing && (
                  <div className="text-xs text-amber-600 mt-1" data-testid="text-link-order-missing">
                    Ordren denne anmeldelsen var knyttet til er slettet.
                  </div>
                )}
              </div>

              {linkOptionsLoading && (
                <div className="text-sm text-stone-500">Laster produkter…</div>
              )}

              {linkOptions && (
                <>
                  {linkOptions.orderProducts.length > 0 ? (
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-stone-500 uppercase tracking-wide">
                        Produkter på ordren
                      </div>
                      <div className="flex flex-col gap-2">
                        {linkOptions.orderProducts.map((p) => (
                          <Button
                            key={p.slug}
                            variant="outline"
                            disabled={linkProductMutation.isPending}
                            onClick={() => linkProductMutation.mutate({
                              id: linkDialogReview.id,
                              productSlug: p.slug,
                            })}
                            className="justify-between"
                            data-testid={`link-order-product-${p.slug}`}
                          >
                            <span className="text-left flex-1 min-w-0 truncate">{p.name}</span>
                            {/* Task #1066 — kvantum × snapshot-pris fra
                                ordrelinjen, så moderator kan skille
                                like navn. */}
                            <span
                              className="text-xs text-stone-500 ml-2 shrink-0"
                              data-testid={`text-order-product-qty-${p.slug}`}
                            >
                              {p.quantity} × {p.unitPrice.toLocaleString("nb-NO")} kr
                            </span>
                            <span className="text-xs text-stone-400 ml-2 shrink-0">{p.slug}</span>
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-stone-500">
                      {linkOptions.orderId
                        ? "Fant ingen produkt-linjer på ordren — velg fra katalogen under."
                        : "Anmeldelsen er ikke knyttet til en ordre — velg fra katalogen under."}
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-stone-500 uppercase tracking-wide">
                      Velg fra katalog
                    </div>
                    <div className="flex gap-2">
                      <select
                        value={linkSlugChoice}
                        onChange={(e) => setLinkSlugChoice(e.target.value)}
                        className="flex-1 px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                        data-testid="select-catalog-product"
                      >
                        <option value="">— Velg produkt —</option>
                        {linkOptions.allProducts.map((p) => (
                          <option key={p.slug} value={p.slug}>
                            {p.name} ({p.slug})
                          </option>
                        ))}
                      </select>
                      <Button
                        onClick={() => linkProductMutation.mutate({
                          id: linkDialogReview.id,
                          productSlug: linkSlugChoice,
                        })}
                        disabled={!linkSlugChoice || linkProductMutation.isPending}
                        className="bg-[#D4AF37] hover:bg-[#C9A432] text-black"
                        data-testid="confirm-link-catalog"
                      >
                        Lenke
                      </Button>
                    </div>
                  </div>

                  {linkProductMutation.isError && (
                    <div className="text-xs text-red-600" data-testid="link-error">
                      {(linkProductMutation.error as Error)?.message ?? "Noe gikk galt"}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                    <Button
                      variant="ghost"
                      disabled={linkProductMutation.isPending}
                      onClick={() => linkProductMutation.mutate({
                        id: linkDialogReview.id,
                        productSlug: null,
                      })}
                      className="text-stone-600"
                      data-testid="confirm-link-none"
                    >
                      Bekreft "ingen tilknytning"
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setLinkDialogReview(null);
                        setLinkSlugChoice("");
                      }}
                    >
                      Avbryt
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Video Story Player */}
      <VideoStoryModal
        videos={activeSubTab === "video" ? videoReviews : approvedVideos}
        initialIndex={videoPlayerIndex}
        isOpen={videoPlayerOpen}
        onClose={() => setVideoPlayerOpen(false)}
      />
    </motion.div>
  );
}