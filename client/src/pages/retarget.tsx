import { useState, useRef, useEffect } from "react";
import { useLocation, useSearch } from "wouter";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle, Check, Lock, Star, Users, Sparkles, FlaskConical, Heart, MessageCircle, HelpCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import productImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768779638853.webp";
import { fbTrackInitiateCheckout, fbTrackPurchase } from "@/lib/fbTracking";
import { getUtmData } from "@/hooks/useUtmCapture";
import { apiRequest } from "@/lib/queryClient";

type VariantKey = "sosial_bevis" | "pris_usikkerhet" | "troverdighet" | "resultat_tvil" | "praktisk_info" | "generell";

interface VariantConfig {
  slug: string;
  title: string;
  subtitle: string;
  heroHeadline: string;
  heroSub: string;
  badge: string;
  icon: React.ReactNode;
  bullets: { icon: string; text: string }[];
  testimonial?: { name: string; text: string; rating: number };
  extraBlock?: React.ReactNode;
}

const variantConfigs: Record<VariantKey, VariantConfig> = {
  sosial_bevis: {
    slug: "sosial-bevis",
    title: "Tusenvis elsker Royal Tan",
    subtitle: "Se hva våre kunder sier",
    heroHeadline: "12,500+ fornøyde kunder kan ikke ta feil",
    heroSub: "Bli en del av Norges mest populære betakaroten-fellesskap",
    badge: "Mest populær",
    icon: <Users className="w-5 h-5" />,
    bullets: [
      { icon: "⭐", text: "4.8/5 snittkarakter fra 2,847 anmeldelser" },
      { icon: "👥", text: "12,500+ fornøyde kunder i Norge" },
      { icon: "🏆", text: "Nr. 1 betakaroten-tilskudd 2024" },
      { icon: "💛", text: "94% av kundene anbefaler Royal Tan" },
    ],
    testimonial: {
      name: "Camilla R.",
      text: "Jeg har prøvd mange typer betakaroten, men Royal Tan er den første som faktisk gir en dyp brunfarge uten oransje skjær. Elsker at den også gjør håret og neglene sterkere!",
      rating: 5,
    },
  },
  pris_usikkerhet: {
    slug: "pris",
    title: "Spar 40% på Royal Tan",
    subtitle: "Se hva du faktisk får for pengene",
    heroHeadline: "Kun 7,60 kr per dag for en gyllen glød",
    heroSub: "Billigere enn en kopp kaffe — med 21 aktive ingredienser",
    badge: "Beste verdi",
    icon: <Sparkles className="w-5 h-5" />,
    bullets: [
      { icon: "💰", text: "Intropris: kun 179,- (spar 120,-)" },
      { icon: "📊", text: "21 ingredienser = 7,60 kr/dag" },
      { icon: "🔄", text: "Ingen binding — avslutt når som helst" },
      { icon: "💳", text: "Betaling ved levering — ingen risiko" },
    ],
    extraBlock: (
      <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl p-4 border border-green-200">
        <p className="text-sm font-semibold text-green-800 mb-2">Verdiberegning</p>
        <div className="space-y-1.5 text-sm text-green-700">
          <div className="flex justify-between"><span>21 aktive ingredienser</span><span className="font-bold">inkludert</span></div>
          <div className="flex justify-between"><span>Kollagen, Vitamin C, Biotin...</span><span className="font-bold">inkludert</span></div>
          <div className="flex justify-between"><span>Separat = ca. 600-800 kr/mnd</span><span className="line-through text-red-500">800,-</span></div>
          <div className="flex justify-between border-t border-green-300 pt-1.5 mt-1.5"><span className="font-bold">Royal Tan alt-i-ett</span><span className="font-bold text-green-900">228,-</span></div>
        </div>
      </div>
    ),
  },
  troverdighet: {
    slug: "vitenskap",
    title: "Vitenskapelig utviklet",
    subtitle: "Forskning og kvalitet du kan stole på",
    heroHeadline: "EU-godkjent kvalitet med dokumentert effekt",
    heroSub: "Produsert under GMP-standarder med premium råvarer",
    badge: "Vitenskapelig",
    icon: <FlaskConical className="w-5 h-5" />,
    bullets: [
      { icon: "🔬", text: "Produsert i EU-godkjent GMP-fabrikk" },
      { icon: "📋", text: "21 aktive, dokumenterte ingredienser" },
      { icon: "🧪", text: "Tredjepartstestat for renhet og styrke" },
      { icon: "🇳🇴", text: "Utviklet i samarbeid med norske forskere" },
    ],
    extraBlock: (
      <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-xl p-4 border border-blue-200">
        <p className="text-sm font-semibold text-blue-800 mb-2">Kvalitetsgaranti</p>
        <div className="grid grid-cols-2 gap-2 text-xs text-blue-700">
          <div className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> GMP-sertifisert</div>
          <div className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> EU-godkjent</div>
          <div className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Tredjepartstestet</div>
          <div className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Allergivennlig</div>
        </div>
      </div>
    ),
  },
  resultat_tvil: {
    slug: "resultater",
    title: "Ekte resultater fra ekte mennesker",
    subtitle: "Se forvandlingen selv",
    heroHeadline: "Se forskjellen Royal Tan gjør",
    heroSub: "Ekte historier fra nordmenn som deg",
    badge: "Dokumentert",
    icon: <Heart className="w-5 h-5" />,
    bullets: [
      { icon: "✨", text: "Synlig glød etter 2-4 uker" },
      { icon: "🌟", text: "Sterkere hår og negler som bonus" },
      { icon: "☀️", text: "Dypere, mer varig brunfarge" },
      { icon: "💆", text: "Mange rapporterer bedring av soleksem" },
    ],
    testimonial: {
      name: "Marie L.",
      text: "Fantastisk produkt! Fikk raskt farge i syden, og den holdt seg lenge etter at jeg kom hjem. Pluss for at tablettene er lette å svelge.",
      rating: 5,
    },
    extraBlock: (
      <div className="bg-gradient-to-br from-amber-50 to-orange-50 rounded-xl p-4 border border-amber-200">
        <p className="text-sm font-semibold text-amber-800 mb-2">Tidslinje</p>
        <div className="space-y-2 text-sm text-amber-700">
          <div className="flex items-center gap-2"><span className="w-16 text-xs font-bold">Uke 1-2</span><span>Ingrediensene bygger seg opp i kroppen</span></div>
          <div className="flex items-center gap-2"><span className="w-16 text-xs font-bold">Uke 3-4</span><span>Synlig gyllen glød i huden</span></div>
          <div className="flex items-center gap-2"><span className="w-16 text-xs font-bold">Uke 5+</span><span>Full effekt — dypere, varig brunfarge</span></div>
        </div>
      </div>
    ),
  },
  praktisk_info: {
    slug: "praktisk",
    title: "Alt du trenger å vite",
    subtitle: "Enkel bruk, rask levering",
    heroHeadline: "Så enkelt er det å komme i gang",
    heroSub: "2 tabletter daglig — levering på 1-2 dager",
    badge: "Enkel start",
    icon: <HelpCircle className="w-5 h-5" />,
    bullets: [
      { icon: "💊", text: "2 tabletter daglig med mat" },
      { icon: "📦", text: "Levering innen 1-2 virkedager" },
      { icon: "🔄", text: "Ingen binding, avslutt når som helst" },
      { icon: "📞", text: "Norsk kundeservice alle hverdager" },
    ],
    extraBlock: (
      <div className="bg-gradient-to-br from-stone-50 to-stone-100 rounded-xl p-4 border border-stone-200">
        <p className="text-sm font-semibold text-stone-800 mb-2">Vanlige spørsmål</p>
        <div className="space-y-2 text-sm text-stone-600">
          <div><span className="font-semibold">Blir jeg oransje?</span> Nei, Royal Tan gir en naturlig, gyllen tone.</div>
          <div><span className="font-semibold">Når ser jeg effekt?</span> De fleste merker forskjell etter 2-4 uker.</div>
          <div><span className="font-semibold">Allergener?</span> Fri for gluten, laktose og sukker.</div>
        </div>
      </div>
    ),
  },
  generell: {
    slug: "velkommen-tilbake",
    title: "Velkommen tilbake!",
    subtitle: "Vi har spart plassen din",
    heroHeadline: "Klar for en gyllen glød?",
    heroSub: "Norges mest populære betakaroten-tilskudd venter på deg",
    badge: "Velkommen",
    icon: <MessageCircle className="w-5 h-5" />,
    bullets: [
      { icon: "🌟", text: "21 aktive ingredienser for hud, hår og negler" },
      { icon: "⭐", text: "4.8/5 fra tusenvis av kunder" },
      { icon: "📦", text: "Levering 1-2 dager, betal ved levering" },
      { icon: "✨", text: "40% rabatt på første pakke" },
    ],
    testimonial: {
      name: "Silje, Hudpleier",
      text: "Jeg anbefaler Royal Tan til alle mine kunder. Kombinasjonen med Biotin gjør underverker for huden og gir en fantastisk glød.",
      rating: 5,
    },
  },
};

function getVariantFromParams(search: string): VariantKey {
  const params = new URLSearchParams(search);
  const v = params.get("v") || params.get("variant") || "generell";
  if (v in variantConfigs) return v as VariantKey;
  const slugMatch = Object.entries(variantConfigs).find(([, cfg]) => cfg.slug === v);
  if (slugMatch) return slugMatch[0] as VariantKey;
  return "generell";
}

export default function RetargetPage() {
  const search = useSearch();
  const variant = getVariantFromParams(search);
  const config = variantConfigs[variant];
  const params = new URLSearchParams(search);
  const recoveryToken = params.get("token") || params.get("recovery") || "";
  const visitorId = params.get("vid") || "";

  const [step, setStep] = useState<"phone" | "details" | "success">("phone");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    address: "",
    zipCode: "",
    city: "",
    email: "",
  });
  const { toast } = useToast();
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      fetch("/api/track/retarget-view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variant,
          visitorId: visitorId || undefined,
          recoveryToken: recoveryToken || undefined,
          referrer: document.referrer,
          url: window.location.href,
        }),
      }).catch(() => {});
    } catch {}
  }, [variant, visitorId, recoveryToken]);

  useEffect(() => {
    if (recoveryToken) {
      fetch("/api/order/lookup-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: recoveryToken }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (data.found && data.customer) {
            setPhoneNumber(data.customer.phone || "");
            setFormData({
              firstName: data.customer.firstName || "",
              lastName: data.customer.lastName || "",
              address: data.customer.address || "",
              zipCode: data.customer.zipCode || "",
              city: data.customer.city || "",
              email: data.customer.email || "",
            });
            if (data.customer.phone) setStep("details");
          }
        })
        .catch(() => {});
    }
  }, [recoveryToken]);

  const scrollToForm = () => {
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneNumber.length < 8) return;
    setLoading(true);
    try {
      const lookupToken = await (await import("@/lib/lookupToken")).getLookupToken();
      const response = await fetch("/api/order/lookup", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(lookupToken ? { "X-Lookup-Token": lookupToken } : {}),
        },
        body: JSON.stringify({ phone: phoneNumber }),
      });
      const data = await response.json();
      if (data.found && data.customer) {
        setFormData({
          firstName: data.customer.firstName || "",
          lastName: data.customer.lastName || "",
          address: data.customer.address || "",
          zipCode: data.customer.zipCode || "",
          city: data.customer.city || "",
          email: data.customer.email || "",
        });
      }
    } catch {}
    setLoading(false);
    setStep("details");
    fbTrackInitiateCheckout(228, {
      phone: phoneNumber,
      firstName: formData.firstName || undefined,
      lastName: formData.lastName || undefined,
      email: formData.email || undefined,
    });
  };

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termsAccepted) {
      toast({ title: "Vilkår ikke godkjent", description: "Du må godta vilkårene for å fullføre kjøpet.", variant: "destructive" });
      return;
    }
    if (!formData.firstName || !formData.lastName || !formData.address || !formData.zipCode || !formData.city || !formData.email) {
      toast({ title: "Mangler informasjon", description: "Vennligst fyll ut alle feltene.", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const utmData = getUtmData();
      const response = await apiRequest("POST", "/api/order/create", {
        phone: phoneNumber,
        ...formData,
        utmSource: utmData.utmSource || "retarget",
        utmMedium: utmData.utmMedium || "retarget",
        utmCampaign: utmData.utmCampaign || `retarget_${variant}`,
        utmTerm: utmData.utmTerm,
        utmContent: utmData.utmContent || variant,
        referrer: utmData.referrer,
        landingPage: `/retarget?v=${variant}`,
        gclid: utmData.gclid,
        fbclid: utmData.fbclid,
      });
      const data = await response.json();
      if (data.success) {
        setStep("success");
        fetch("/api/track/retarget-conversion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ variant, visitorId: visitorId || undefined, orderId: data.orderId, recoveryToken: recoveryToken || undefined }),
        }).catch(() => {});
        if (!data.fraudHeld) {
          fbTrackPurchase(228, data.orderId?.toString() || "", {
            phone: phoneNumber,
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            city: formData.city,
            zipCode: formData.zipCode,
          });
        }
      } else {
        toast({ title: "Noe gikk galt", description: data.message || "Kunne ikke opprette bestillingen. Prøv igjen.", variant: "destructive" });
      }
    } catch {
      toast({ title: "Nettverksfeil", description: "Kunne ikke koble til serveren. Sjekk internettforbindelsen din.", variant: "destructive" });
    }
    setSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-[#F5F2ED]">
      <SEOHead
        title={`${config.title} | Royal Tan`}
        description={config.heroSub}
        canonicalPath={`/retarget?v=${variant}`}
        noIndex
      />
      <Header />

      <main className="pt-24 pb-16 relative overflow-hidden">
        <div className="absolute inset-0 h-[420px] md:h-[500px] overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-stone-900 via-stone-800 to-stone-900" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#F5F2ED]" />
          <div className="absolute top-20 left-1/2 -translate-x-1/2 w-96 h-96 bg-[#D4AF37]/10 rounded-full blur-3xl" />
        </div>

        <div className="container mx-auto px-4 max-w-5xl relative z-10">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center mb-8 pt-6">
            <motion.span
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.1 }}
              className="inline-flex items-center gap-2 bg-gradient-to-r from-[#D4AF37] to-[#E5C56B] text-black font-bold tracking-wide uppercase text-xs px-4 py-2 rounded-full mb-4 shadow-lg"
              data-testid="badge-variant"
            >
              {config.icon}
              {config.badge}
            </motion.span>
            <h1 className="font-serif text-3xl md:text-5xl text-white mb-3 leading-tight drop-shadow-lg" data-testid="text-hero-headline">
              {config.heroHeadline}
            </h1>
            <p className="text-white/70 max-w-lg mx-auto leading-relaxed text-base md:text-lg" data-testid="text-hero-sub">
              {config.heroSub}
            </p>
            <div className="flex items-center justify-center gap-2 mt-4">
              <div className="flex">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="w-4 h-4 text-[#D4AF37] fill-[#D4AF37]" />
                ))}
              </div>
              <span className="text-sm text-white/70">
                <span className="font-semibold text-white">4.8/5</span> fra 2,847 kunder
              </span>
            </div>
          </motion.div>

          <div className="grid lg:grid-cols-2 gap-6 lg:gap-8 items-start mb-10">
            <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="bg-white rounded-2xl p-6 lg:p-8 border border-stone-200 shadow-xl relative overflow-hidden">
              <div className="absolute -top-1 -right-1 bg-gradient-to-br from-[#D4AF37] to-[#B8962E] text-black text-[10px] font-bold px-6 py-1 rotate-45 translate-x-6 -translate-y-1 shadow-md">
                {config.badge.toUpperCase()}
              </div>
              <div className="absolute top-10 left-1/2 -translate-x-1/2 w-56 h-56 bg-gradient-to-br from-[#D4AF37]/15 via-[#E5C56B]/10 to-transparent rounded-full blur-3xl pointer-events-none" />

              <motion.div className="relative flex justify-center mb-5" whileHover={{ scale: 1.02 }} transition={{ type: "spring", stiffness: 300 }}>
                <img src={productImage} alt="Royal Tan produkt" className="w-44 lg:w-52 drop-shadow-2xl relative z-10" data-testid="img-product" />
              </motion.div>

              <div className="text-center mb-5">
                <div className="inline-block bg-red-500/10 text-red-600 text-xs font-bold px-3 py-1 rounded-full mb-2">Spar 120,-</div>
                <div className="flex items-baseline justify-center gap-3 mb-1">
                  <span className="text-4xl lg:text-5xl font-bold text-stone-900" data-testid="text-price">179,-</span>
                  <span className="text-lg text-stone-400 line-through">299,-</span>
                </div>
                <p className="text-stone-500 text-sm">+ 49,- frakt = <span className="font-bold text-[#D4AF37]">228,- totalt</span></p>
              </div>

              <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
                <Button onClick={scrollToForm} className="w-full h-12 bg-gradient-to-r from-[#D4AF37] to-[#E5C56B] hover:from-[#C4A030] hover:to-[#D4AF37] text-black font-bold text-base rounded-xl shadow-lg mb-4 ring-2 ring-[#D4AF37]/40" data-testid="button-scroll-to-form">
                  Bestill nå — 228,-
                </Button>
              </motion.div>

              <div className="flex items-center justify-center gap-2 text-stone-500 text-xs mb-5">
                <Lock className="w-4 h-4" />
                <span>Trygt og sikkert kjøp</span>
                <span className="text-stone-300">•</span>
                <span>Betaling ved levering</span>
              </div>

              <div className="space-y-2.5 mb-5">
                {config.bullets.map((item, i) => (
                  <motion.div key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.08 }} className="flex items-center gap-3 text-sm bg-stone-50 rounded-lg px-4 py-2.5" data-testid={`text-bullet-${i}`}>
                    <span className="text-lg">{item.icon}</span>
                    <span className="text-stone-700">{item.text}</span>
                  </motion.div>
                ))}
              </div>

              {config.extraBlock && <div className="mb-4">{config.extraBlock}</div>}

              {config.testimonial && (
                <div className="bg-stone-50 rounded-xl p-4 border border-stone-100">
                  <div className="flex items-center gap-1 mb-2">
                    {[...Array(config.testimonial.rating)].map((_, i) => (
                      <Star key={i} className="w-3.5 h-3.5 text-[#D4AF37] fill-[#D4AF37]" />
                    ))}
                  </div>
                  <p className="text-sm text-stone-600 italic mb-2" data-testid="text-testimonial">"{config.testimonial.text}"</p>
                  <p className="text-xs text-stone-500 font-semibold">— {config.testimonial.name}</p>
                </div>
              )}
            </motion.div>

            <motion.div ref={formRef} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 }} className="scroll-mt-24">
              <div className="bg-white rounded-2xl border border-stone-300 shadow-xl overflow-hidden">
                <div className="bg-stone-50 px-5 py-3.5 border-b border-stone-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${step === "phone" ? "bg-[#D4AF37] text-black" : "bg-[#D4AF37] text-black"}`}>
                        {step !== "phone" ? <Check className="w-3.5 h-3.5" /> : "1"}
                      </div>
                      <div className="w-10 h-0.5 bg-stone-200 overflow-hidden">
                        <div className={`h-full bg-[#D4AF37] transition-all duration-500 ${step !== "phone" ? "w-full" : "w-0"}`} />
                      </div>
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${step === "details" ? "bg-[#D4AF37] text-black" : step === "success" ? "bg-[#D4AF37] text-black" : "bg-stone-200 text-stone-500"}`}>
                        {step === "success" ? <Check className="w-3.5 h-3.5" /> : "2"}
                      </div>
                    </div>
                    <span className="text-stone-400 text-xs font-medium">
                      {step === "phone" ? "Steg 1 av 2" : step === "details" ? "Steg 2 av 2" : "Fullført"}
                    </span>
                  </div>
                </div>

                <div className="p-5 lg:p-7">
                  <AnimatePresence mode="wait">
                    {step === "phone" && (
                      <motion.div key="phone" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <h2 className="text-lg font-semibold text-stone-900 mb-1">{config.title}</h2>
                        <p className="text-stone-500 text-sm mb-5">{config.subtitle}</p>
                        <form onSubmit={handlePhoneSubmit} autoComplete="on" className="space-y-4">
                          <Input
                            type="tel"
                            name="phone"
                            autoComplete="tel"
                            placeholder="Mobilnummer"
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ""))}
                            className="h-12 text-base border-stone-300 focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
                            data-testid="input-phone-retarget"
                          />
                          <Button type="submit" className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-base rounded-lg shadow-md ring-2 ring-[#D4AF37]/30" disabled={phoneNumber.length < 8 || loading} data-testid="button-continue-retarget">
                            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : "Fortsett til levering"}
                          </Button>
                        </form>
                      </motion.div>
                    )}

                    {step === "details" && (
                      <motion.div key="details" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <h2 className="text-lg font-semibold text-stone-900 mb-1">Leveringsadresse</h2>
                        <p className="text-stone-500 text-sm mb-5">Hvor skal vi sende pakken?</p>
                        <form onSubmit={handleOrderSubmit} autoComplete="on" className="space-y-4">
                          <div className="grid grid-cols-2 gap-3">
                            <Input name="given-name" autoComplete="given-name" placeholder="Fornavn" value={formData.firstName} onChange={(e) => setFormData({ ...formData, firstName: e.target.value })} className="border-stone-300 focus:border-[#D4AF37]" data-testid="input-firstname-retarget" />
                            <Input name="family-name" autoComplete="family-name" placeholder="Etternavn" value={formData.lastName} onChange={(e) => setFormData({ ...formData, lastName: e.target.value })} className="border-stone-300 focus:border-[#D4AF37]" data-testid="input-lastname-retarget" />
                          </div>
                          <Input name="street-address" autoComplete="street-address" placeholder="Adresse" value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} className="border-stone-300 focus:border-[#D4AF37]" data-testid="input-address-retarget" />
                          <div className="grid grid-cols-2 gap-3">
                            <Input name="postal-code" autoComplete="postal-code" placeholder="Postnr" value={formData.zipCode} onChange={(e) => setFormData({ ...formData, zipCode: e.target.value })} className="border-stone-300 focus:border-[#D4AF37]" data-testid="input-zipcode-retarget" />
                            <Input name="address-level2" autoComplete="address-level2" placeholder="Poststed" value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} className="border-stone-300 focus:border-[#D4AF37]" data-testid="input-city-retarget" />
                          </div>
                          <Input name="email" type="email" autoComplete="email" placeholder="E-post" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="border-stone-300 focus:border-[#D4AF37]" data-testid="input-email-retarget" />

                          <div className="flex items-start gap-2.5 py-1">
                            <Checkbox
                              id="terms-retarget"
                              checked={termsAccepted}
                              onCheckedChange={(checked) => setTermsAccepted(checked as boolean)}
                              className="mt-0.5 border-stone-300 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]"
                              data-testid="checkbox-terms-retarget"
                            />
                            <label htmlFor="terms-retarget" className="text-xs text-stone-500 leading-relaxed cursor-pointer">
                              Jeg godtar <a href="/vilkar" target="_blank" className="text-[#B8962E] underline">vilkårene</a> og starter abonnement på 299,-/mnd etter intro.
                            </label>
                          </div>

                          <div className="bg-stone-50 rounded-lg p-4 space-y-2 border border-stone-100">
                            <div className="flex justify-between text-sm"><span className="text-stone-600">Royal Tan</span><span className="text-stone-800">179,-</span></div>
                            <div className="flex justify-between text-sm"><span className="text-stone-600">Frakt</span><span className="text-stone-800">49,-</span></div>
                            <div className="flex justify-between text-base font-bold pt-2 border-t border-stone-200"><span className="text-stone-900">Totalt</span><span className="text-stone-900">228,-</span></div>
                          </div>

                          <Button type="submit" className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-base rounded-lg shadow-md ring-2 ring-[#D4AF37]/30" disabled={submitting} data-testid="button-submit-order-retarget">
                            {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : "Fullfør bestilling — 228,-"}
                          </Button>
                          <div className="flex items-center justify-center gap-1.5 text-stone-400 text-xs">
                            <Lock className="w-3 h-3" />
                            <span>Sikker betaling</span>
                          </div>
                        </form>
                      </motion.div>
                    )}

                    {step === "success" && (
                      <motion.div key="success" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="text-center py-8">
                        <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                          <CheckCircle className="w-8 h-8 text-green-600" />
                        </div>
                        <h2 className="text-xl font-semibold text-stone-900 mb-2" data-testid="text-success-title">Takk for bestillingen!</h2>
                        <p className="text-stone-500 text-sm mb-5">Bekreftelse sendes på e-post. Levering innen 1-2 dager.</p>
                        <Link href="/">
                          <Button variant="outline" className="rounded-lg" data-testid="button-back-home-retarget">Til forsiden</Button>
                        </Link>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="bg-gradient-to-r from-white via-stone-50 to-white rounded-2xl p-6 border border-stone-200 shadow-lg">
            <div className="grid grid-cols-3 gap-4 md:gap-8 text-center">
              {[
                { icon: RotateCcw, title: "14 dagers angrerett", sub: "Full refusjon" },
                { icon: Truck, title: "Rask levering", sub: "1-2 virkedager" },
                { icon: ShieldCheck, title: "Trygt kjøp", sub: "Sikker betaling" },
              ].map((item, i) => (
                <div key={i} className="flex flex-col items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#D4AF37]/20 to-[#E5C56B]/10 flex items-center justify-center shadow-sm">
                    <item.icon className="w-5 h-5 text-[#B8962E]" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-stone-800">{item.title}</p>
                    <p className="text-xs text-stone-500">{item.sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="flex items-center justify-center gap-3 mt-6 text-sm text-stone-500">
            <Users className="w-4 h-4 text-[#D4AF37]" />
            <span><span className="font-semibold text-stone-700">12,500+</span> fornøyde kunder siden 2019</span>
          </motion.div>
        </div>
      </main>
      <Footer />
    </div>
  );
}