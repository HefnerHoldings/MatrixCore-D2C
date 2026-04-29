import { useState, useRef } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle, Check, Lock, Star, Users, Sparkles } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import productImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768779638853.webp";
import heroVideo from "../assets/videos/beach-club-hero.mp4";
import { fbTrackInitiateCheckout, fbTrackPurchase, generateEventId } from "@/lib/fbTracking";
import { trackGoogleAdsConversion, trackGoogleAdsBeginCheckout, gadsTrackAddPaymentInfo, gadsSetUserData } from "@/lib/gadsTracking";
import { useUtmCapture, getUtmData } from "@/hooks/useUtmCapture";
import { useSubscriptionOffer } from "@/hooks/useSubscriptionOffer";
import { apiRequest } from "@/lib/queryClient";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

export default function Bestill() {
  // Subscription campaign resolved from /bestill (or matching utm_campaign).
  // When matched, its slug is forwarded so /api/order/create opens the
  // correct internal subscription with the right starting phase.
  const subscriptionOfferQuery = useSubscriptionOffer();
  const offerData = subscriptionOfferQuery.data?.offer ?? null;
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
    email: ""
  });
  const { toast } = useToast();
  const formRef = useRef<HTMLDivElement>(null);

  const scrollToForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    } catch (error) {
      console.error("Phone lookup error:", error);
    }
    
    setLoading(false);
    setStep("details");
    
    trackGoogleAdsBeginCheckout(228);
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
      toast({
        title: "Vilkår ikke godkjent",
        description: "Du må godta vilkårene for å fullføre kjøpet.",
        variant: "destructive",
      });
      return;
    }

    if (!formData.firstName || !formData.lastName || !formData.address || 
        !formData.zipCode || !formData.city || !formData.email) {
      toast({
        title: "Mangler informasjon",
        description: "Vennligst fyll ut alle feltene.",
        variant: "destructive",
      });
      return;
    }

    gadsTrackAddPaymentInfo();
    gadsSetUserData({
      email: formData.email,
      phone: phoneNumber,
      firstName: formData.firstName,
      lastName: formData.lastName,
    });

    setSubmitting(true);
    
    try {
      const utmData = getUtmData();
      const response = await apiRequest("POST", "/api/order/create", {
        phone: phoneNumber,
        ...formData,
        utmSource: utmData.utmSource,
        utmMedium: utmData.utmMedium,
        utmCampaign: utmData.utmCampaign,
        utmTerm: utmData.utmTerm,
        utmContent: utmData.utmContent,
        referrer: utmData.referrer,
        landingPage: utmData.landingPage,
        gclid: utmData.gclid,
        fbclid: utmData.fbclid,
        // Subscription campaign attribution (task #194). Slug shortcuts the
        // server resolver; landingPage is the explicit fallback used when no
        // slug matched on the client.
        subscriptionCampaignSlug: offerData?.campaign.slug ?? null,
        subscriptionCampaignLandingPage: typeof window !== "undefined" ? window.location.pathname : null,
      });
      const data = await response.json();
      
      if (data.success) {
        setStep("success");
        
        if (!data.fraudHeld) {
          fbTrackPurchase(228, data.orderId?.toString() || '', {
            phone: phoneNumber,
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            city: formData.city,
            zipCode: formData.zipCode,
          });
          trackGoogleAdsConversion({
            orderId: data.orderId?.toString() || '',
            value: 228,
          });
        }
      } else {
        toast({
          title: "Noe gikk galt",
          description: data.message || "Kunne ikke opprette bestillingen. Prøv igjen.",
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "Nettverksfeil",
        description: "Kunne ikke koble til serveren. Sjekk internettforbindelsen din.",
        variant: "destructive",
      });
    }
    
    setSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-[#F5F2ED]">
      <SEOHead 
        title="Bestill Royal Tan | Betakaroten.plus"
        description="Bestill Royal Tan i dag og få 40% rabatt på første pakke. Naturlig betakaroten-tilskudd for en gyllen glød. Rask levering, ingen binding."
        keywords="bestill royal tan, kjøp betakaroten, bestill betakaroten tilskudd"
        canonicalPath="/bestill"
      />
      <Header />
      
      <main className="pt-24 pb-16 relative overflow-hidden">
        {/* Video Background Hero Section */}
        <div className="absolute inset-0 h-[500px] md:h-[600px] overflow-hidden">
          <video 
            autoPlay 
            loop 
            muted 
            playsInline
            className="absolute inset-0 w-full h-full object-cover"
          >
            <source src={heroVideo} type="video/mp4" />
          </video>
          {/* Dark overlay for text readability */}
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/40 to-[#F5F2ED]" />
        </div>
        
        <div className="container mx-auto px-4 max-w-6xl relative z-10">
          
          {/* Enhanced Hero with Social Proof */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center mb-8 pt-8"
          >
            {/* Live Activity Badge */}
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3 }}
              className="inline-flex items-center gap-2 bg-black/40 backdrop-blur-sm border border-white/20 rounded-full px-4 py-2 mb-4 shadow-lg"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
              </span>
              <span className="text-xs text-white/80">
                <span className="font-semibold text-white">23 personer</span> ser på dette nå
              </span>
            </motion.div>
            
            <motion.span 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="inline-flex items-center gap-1.5 bg-gradient-to-r from-[#D4AF37] to-[#E5C56B] text-black font-bold tracking-wide uppercase text-xs px-4 py-2 rounded-full mb-4 shadow-lg"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Spar 40% i dag
            </motion.span>
            <h1 className="font-serif text-3xl md:text-5xl text-white mb-3 leading-tight drop-shadow-lg">
              Bestill <span className="text-[#D4AF37]">Royal Tan</span>
            </h1>
            <p className="text-white/80 max-w-lg mx-auto leading-relaxed text-base md:text-lg drop-shadow">
              Norges mest populære betakaroten-tilskudd for en naturlig, gyllen glød
            </p>
            
            {/* Star Rating */}
            <div className="flex items-center justify-center gap-2 mt-4">
              <div className="flex">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="w-4 h-4 text-[#D4AF37] fill-[#D4AF37]" />
                ))}
              </div>
              <span className="text-sm text-white/80">
                <span className="font-semibold text-white">4.8/5</span> fra 2,847 kunder
              </span>
            </div>
          </motion.div>

          {/* Main Checkout Module */}
          <div className="grid lg:grid-cols-2 gap-6 lg:gap-8 items-start mb-10">
            
            {/* Left: Product + Price Summary */}
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="bg-white rounded-2xl p-6 lg:p-8 border border-stone-200 shadow-xl relative overflow-hidden"
            >
              {/* Premium corner badge */}
              <div className="absolute -top-1 -right-1 bg-gradient-to-br from-[#D4AF37] to-[#B8962E] text-black text-[10px] font-bold px-6 py-1 rotate-45 translate-x-6 -translate-y-1 shadow-md">
                POPULÆR
              </div>
              
              {/* Animated glow behind product */}
              <div className="absolute top-10 left-1/2 -translate-x-1/2 w-72 h-72 bg-gradient-to-br from-[#D4AF37]/20 via-[#E5C56B]/10 to-transparent rounded-full blur-3xl pointer-events-none animate-pulse" />
              
              {/* Product Image with hover effect */}
              <motion.div 
                className="relative flex justify-center mb-6"
                whileHover={{ scale: 1.02 }}
                transition={{ type: "spring", stiffness: 300 }}
              >
                <img 
                  src={productImage} 
                  alt="Royal Tan produkt" 
                  className="w-56 lg:w-64 drop-shadow-2xl relative z-10"
                />
                {/* Shine effect */}
                <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/20 to-transparent opacity-0 hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
              </motion.div>
              
              {/* Price Block - Enhanced */}
              <div className="text-center mb-6 relative">
                <div className="inline-block bg-red-500/10 text-red-600 text-xs font-bold px-3 py-1 rounded-full mb-3">
                  Spar 120,-
                </div>
                <div className="flex items-baseline justify-center gap-3 mb-2" data-testid="text-price-hero">
                  <span className="text-5xl lg:text-6xl font-bold text-stone-900">{offerData?.display.priceText ?? "179,-"}</span>
                  {!offerData && <span className="text-xl text-stone-400 line-through">299,-</span>}
                </div>
                <p className="text-stone-500 text-sm">{offerData ? offerData.display.cycleText : <>+ 49,- frakt = <span className="font-bold text-[#D4AF37]">228,- totalt</span></>}</p>
              </div>
              
              {/* CTA Button - Enhanced */}
              <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
                <Button 
                  onClick={scrollToForm}
                  className="w-full h-14 bg-gradient-to-r from-[#D4AF37] to-[#E5C56B] hover:from-[#C4A030] hover:to-[#D4AF37] text-black font-bold text-lg rounded-xl shadow-lg mb-4 ring-2 ring-[#D4AF37]/40"
                >
                  Start bestilling
                </Button>
              </motion.div>
              
              {/* Trust microcopy */}
              <div className="flex items-center justify-center gap-2 text-stone-500 text-xs mb-6">
                <Lock className="w-4 h-4" />
                <span>Trygt og sikkert kjøp</span>
                <span className="text-stone-300">•</span>
                <span>Betaling ved levering</span>
              </div>
              
              {/* Benefits - Enhanced with icons */}
              <div className="space-y-3 mb-6">
                {[
                  { icon: "📦", text: "30 dagers forbruk per pakke" },
                  { icon: "🥕", text: "21 aktive ingredienser inkl. Black Carrot" },
                  { icon: "✨", text: "Ingen binding – avslutt når som helst" },
                ].map((item, i) => (
                  <motion.div 
                    key={i}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.2 + i * 0.1 }}
                    className="flex items-center gap-3 text-sm bg-stone-50 rounded-lg px-4 py-2.5"
                  >
                    <span className="text-lg">{item.icon}</span>
                    <span className="text-stone-700">{item.text}</span>
                  </motion.div>
                ))}
              </div>
              
              {/* Subscription Note - Enhanced */}
              <div className="bg-gradient-to-r from-stone-50 to-stone-100 rounded-xl p-4 text-center border border-stone-200" data-testid="text-cycle-note">
                <p className="text-stone-600 text-sm">
                  {offerData ? (
                    <>Fornyes <span className="font-bold text-stone-800">{offerData.display.cycleText}</span></>
                  ) : (
                    <>Etter intro: <span className="font-bold text-stone-800">299,-/mnd</span></>
                  )}
                </p>
                <p className="text-stone-400 text-xs mt-1">Avslutt når som helst</p>
              </div>
            </motion.div>

            {/* Right: Order Form */}
            <motion.div
              ref={formRef}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="scroll-mt-24"
            >
              <div className="bg-white rounded-2xl border border-stone-300 shadow-xl overflow-hidden">
                {/* Step Indicator */}
                <div className="bg-stone-50 px-5 py-3.5 border-b border-stone-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                        step === "phone" ? "bg-[#D4AF37] text-black" : "bg-[#D4AF37] text-black"
                      }`}>
                        {step !== "phone" ? <Check className="w-3.5 h-3.5" /> : "1"}
                      </div>
                      <div className="w-10 h-0.5 bg-stone-200 overflow-hidden">
                        <div className={`h-full bg-[#D4AF37] transition-all duration-500 ${step !== "phone" ? "w-full" : "w-0"}`} />
                      </div>
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                        step === "details" ? "bg-[#D4AF37] text-black" : step === "success" ? "bg-[#D4AF37] text-black" : "bg-stone-200 text-stone-500"
                      }`}>
                        {step === "success" ? <Check className="w-3.5 h-3.5" /> : "2"}
                      </div>
                    </div>
                    <span className="text-stone-400 text-xs font-medium">
                      {step === "phone" ? "Steg 1 av 2" : step === "details" ? "Steg 2 av 2" : "Fullført"}
                    </span>
                  </div>
                </div>
                
                {/* Form Content */}
                <div className="p-5 lg:p-7">
                  <AnimatePresence mode="wait">
                    {step === "phone" && (
                      <motion.div
                        key="phone"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                      >
                        <h2 className="text-lg font-semibold text-stone-900 mb-1">Skriv inn mobilnummer</h2>
                        <p className="text-stone-500 text-sm mb-5">Vi bruker dette for å sende ordrebekreftelse</p>
                        
                        <form onSubmit={handlePhoneSubmit} autoComplete="on" className="space-y-4">
                          <div>
                            <Input
                              id="phone"
                              name="phone"
                              type="tel"
                              autoComplete="tel"
                              placeholder="Mobilnummer"
                              value={phoneNumber}
                              onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ""))}
                              className="h-12 text-base border-stone-300 focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
                              data-testid="input-phone"
                            />
                          </div>
                          
                          <Button 
                            type="submit" 
                            className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-base rounded-lg shadow-md ring-2 ring-[#D4AF37]/30"
                            disabled={phoneNumber.length < 8 || loading}
                            data-testid="button-continue"
                          >
                            {loading ? (
                              <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                              "Fortsett til levering"
                            )}
                          </Button>
                        </form>
                      </motion.div>
                    )}

                    {step === "details" && (
                      <motion.div
                        key="details"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                      >
                        <h2 className="text-lg font-semibold text-stone-900 mb-1">Leveringsadresse</h2>
                        <p className="text-stone-500 text-sm mb-5">Hvor skal vi sende pakken?</p>
                        
                        <form onSubmit={handleOrderSubmit} autoComplete="on" className="space-y-4">
                          <div className="grid grid-cols-2 gap-3">
                            <Input
                              id="firstName"
                              name="given-name"
                              autoComplete="given-name"
                              placeholder="Fornavn"
                              value={formData.firstName}
                              onChange={(e) => setFormData({...formData, firstName: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-firstname"
                            />
                            <Input
                              id="lastName"
                              name="family-name"
                              autoComplete="family-name"
                              placeholder="Etternavn"
                              value={formData.lastName}
                              onChange={(e) => setFormData({...formData, lastName: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-lastname"
                            />
                          </div>

                          <Input
                            id="address"
                            name="street-address"
                            autoComplete="street-address"
                            placeholder="Adresse"
                            value={formData.address}
                            onChange={(e) => setFormData({...formData, address: e.target.value})}
                            className="border-stone-300 focus:border-[#D4AF37]"
                            data-testid="input-address"
                          />

                          <div className="grid grid-cols-2 gap-3">
                            <Input
                              id="zipCode"
                              name="postal-code"
                              autoComplete="postal-code"
                              placeholder="Postnr"
                              value={formData.zipCode}
                              onChange={(e) => setFormData({...formData, zipCode: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-zipcode"
                            />
                            <Input
                              id="city"
                              name="address-level2"
                              autoComplete="address-level2"
                              placeholder="Poststed"
                              value={formData.city}
                              onChange={(e) => setFormData({...formData, city: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-city"
                            />
                          </div>

                          <Input
                            id="email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            placeholder="E-post"
                            value={formData.email}
                            onChange={(e) => setFormData({...formData, email: e.target.value})}
                            className="border-stone-300 focus:border-[#D4AF37]"
                            data-testid="input-email"
                          />

                          <div className="flex items-start gap-2.5 py-1">
                            <Checkbox
                              id="terms"
                              checked={termsAccepted}
                              onCheckedChange={(checked) => setTermsAccepted(checked as boolean)}
                              className="mt-0.5 border-stone-300 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]"
                              data-testid="checkbox-terms"
                            />
                            <label htmlFor="terms" className="text-xs text-stone-500 leading-relaxed cursor-pointer" data-testid="text-terms">
                              {offerData ? (
                                <>Jeg godtar <a href="/vilkar" target="_blank" className="text-[#B8962E] underline">vilkårene</a>. {offerData.display.termsText}</>
                              ) : (
                                <>Jeg godtar <a href="/vilkar" target="_blank" className="text-[#B8962E] underline">vilkårene</a> og starter abonnement på 299,-/mnd etter intro.</>
                              )}
                            </label>
                          </div>

                          {/* Order Summary */}
                          <div className="bg-stone-50 rounded-lg p-4 space-y-2 border border-stone-100" data-testid="text-order-summary">
                            <div className="flex justify-between text-sm">
                              <span className="text-stone-600">{offerData?.plan.productName ?? "Royal Tan"}</span>
                              <span className="text-stone-800">{offerData?.display.priceText ?? "179,-"}</span>
                            </div>
                            {!offerData && (
                              <>
                                <div className="flex justify-between text-sm">
                                  <span className="text-stone-600">Frakt</span>
                                  <span className="text-stone-800">49,-</span>
                                </div>
                                <div className="flex justify-between text-base font-bold pt-2 border-t border-stone-200">
                                  <span className="text-stone-900">Totalt</span>
                                  <span className="text-stone-900">228,-</span>
                                </div>
                              </>
                            )}
                            {offerData && (
                              <div className="flex justify-between text-xs pt-2 border-t border-stone-200">
                                <span className="text-stone-500">Fornyes</span>
                                <span className="text-stone-600">{offerData.display.cycleText}</span>
                              </div>
                            )}
                          </div>

                          <Button 
                            type="submit" 
                            className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-base rounded-lg shadow-md ring-2 ring-[#D4AF37]/30"
                            disabled={submitting}
                            data-testid="button-submit-order"
                          >
                            {submitting ? (
                              <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                              offerData
                                ? `${offerData.display.ctaLabel} – ${offerData.display.priceText}`
                                : "Fullfør bestilling – 228,-"
                            )}
                          </Button>
                          
                          <div className="flex items-center justify-center gap-1.5 text-stone-400 text-xs">
                            <Lock className="w-3 h-3" />
                            <span>Sikker betaling</span>
                          </div>
                        </form>
                      </motion.div>
                    )}

                    {step === "success" && (
                      <motion.div
                        key="success"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="text-center py-8"
                      >
                        <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                          <CheckCircle className="w-8 h-8 text-green-600" />
                        </div>
                        <h2 className="text-xl font-semibold text-stone-900 mb-2">Takk for bestillingen!</h2>
                        <p className="text-stone-500 text-sm mb-5">
                          Bekreftelse sendes på e-post. Levering innen 1-2 dager.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2 justify-center">
                          <Link href={`/min-side${phoneNumber ? `?phone=${encodeURIComponent(phoneNumber)}` : ""}`}>
                            <Button className="rounded-lg bg-[#D4AF37] hover:bg-[#B8962E] text-black w-full sm:w-auto" data-testid="button-go-to-min-side">
                              Gå til Min side
                            </Button>
                          </Link>
                          <Link href="/">
                            <Button variant="outline" className="rounded-lg w-full sm:w-auto" data-testid="button-back-home">
                              Til forsiden
                            </Button>
                          </Link>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Trust Bar - Enhanced */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="bg-gradient-to-r from-white via-stone-50 to-white rounded-2xl p-6 border border-stone-200 shadow-lg"
          >
            <div className="grid grid-cols-3 gap-4 md:gap-8 text-center">
              {[
                { icon: RotateCcw, title: "14 dagers angrerett", sub: "Full refusjon" },
                { icon: Truck, title: "Rask levering", sub: "1-2 virkedager" },
                { icon: ShieldCheck, title: "Trygt kjøp", sub: "Sikker betaling" },
              ].map((item, i) => (
                <motion.div 
                  key={i}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 + i * 0.1 }}
                  className="flex flex-col items-center gap-3"
                >
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#D4AF37]/20 to-[#E5C56B]/10 flex items-center justify-center shadow-sm">
                    <item.icon className="w-5 h-5 text-[#B8962E]" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-stone-800">{item.title}</p>
                    <p className="text-xs text-stone-500">{item.sub}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
          
          {/* Social Proof Strip */}
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
            className="flex items-center justify-center gap-3 mt-6 text-sm text-stone-500"
          >
            <Users className="w-4 h-4 text-[#D4AF37]" />
            <span><span className="font-semibold text-stone-700">12,500+</span> fornøyde kunder siden 2019</span>
          </motion.div>
          
        </div>
      </main>
      <Footer />
    </div>
  );
}
