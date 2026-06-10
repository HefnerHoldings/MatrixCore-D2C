import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { useConversionTracking, useFunnelTracking } from "@/hooks/useAnalytics";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { convertABTest } from "@/hooks/useABTest";
import { fbTrackInitiateCheckout, fbTrackPurchase, generateEventId } from "@/lib/fbTracking";
import { trackGoogleAdsConversion, trackGoogleAdsBeginCheckout, gadsTrackAddPaymentInfo, gadsSetUserData } from "@/lib/gadsTracking";
import { useUtmCapture, getUtmData } from "@/hooks/useUtmCapture";
import { useSubscriptionOffer } from "@/hooks/useSubscriptionOffer";
import orderBgImage from "@assets/DSC05721psd_copy_1768744728616.jpg";

export function OrderSection() {
  // Subscription campaign resolved from the current landing path / utm. When
  // a campaign matches, we forward its slug to /api/order/create so the back-
  // end opens the right internal subscription. Used as `offerData?.offer`
  // throughout the component.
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
  const { trackConversion } = useConversionTracking();
  const { trackFunnel } = useFunnelTracking();
  const [, setLocation] = useLocation();

  const abandonedCartSent = useRef(false);
  const formSubmitted = useRef(false);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const recoverToken = params.get('recover');
    if (!recoverToken) return;

    fetch(`/api/abandoned-cart/recover/${recoverToken}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!data) return;
        if (data.phone) setPhoneNumber(data.phone);
        setFormData(prev => ({
          ...prev,
          ...(data.firstName && { firstName: data.firstName }),
          ...(data.lastName && { lastName: data.lastName }),
          ...(data.email && { email: data.email }),
          ...(data.address && { address: data.address }),
          ...(data.zipCode && { zipCode: data.zipCode }),
          ...(data.city && { city: data.city }),
        }));
        if (data.phone) setStep("details");
        abandonedCartSent.current = true;
        toast({
          title: "Skjemaet er forhåndsutfylt",
          description: "Vi har hentet din informasjon. Fullfør bestillingen din!",
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (formSubmitted.current || abandonedCartSent.current) return;

    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    const email = formData.email;
    const phone = phoneNumber;

    if (!email && !phone) return;

    debounceTimer.current = setTimeout(async () => {
      if (formSubmitted.current || abandonedCartSent.current) return;
      try {
        const visitorId = localStorage.getItem('visitor_id') || '';
        const sessionId = localStorage.getItem('session_id') || '';
        await fetch('/api/abandoned-cart', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...formData,
            phone: phoneNumber,
            visitorId,
            sessionId,
          }),
        });
        abandonedCartSent.current = true;
      } catch {}
    }, 5000);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [formData.email, phoneNumber]);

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
    trackConversion("order_started");
    trackFunnel("form_phone_entered", "/bestill");
    trackFunnel("form_details_shown", "/bestill");
    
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
        title: "Manglende informasjon",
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

    formSubmitted.current = true;
    setSubmitting(true);
    trackFunnel("form_submitted", "/bestill");

    const abKeys = Object.keys(localStorage).filter(k => k.startsWith('ab_'));
    abKeys.forEach(key => {
      const abTestId = key.replace('ab_', '');
      convertABTest(abTestId);
    });
    
    try {
      const utmData = getUtmData();
      const response = await fetch("/api/order/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          phone: phoneNumber,
          utmSource: utmData.utmSource,
          utmMedium: utmData.utmMedium,
          utmCampaign: utmData.utmCampaign,
          utmTerm: utmData.utmTerm,
          utmContent: utmData.utmContent,
          utmId: utmData.utmId,
          referrer: utmData.referrer,
          landingPage: utmData.landingPage,
          gclid: utmData.gclid,
          fbclid: utmData.fbclid,
          // Subscription campaign attribution. The slug short-circuits the
          // server resolver; otherwise the back-end falls back to matching
          // landingPage / utmCampaign to a campaign rule.
          subscriptionCampaignSlug: offerData?.campaign.slug ?? null,
          subscriptionCampaignLandingPage: typeof window !== "undefined" ? window.location.pathname : null,
        }),
      });
      
      const data = await response.json();
      
      if (data.success) {
        trackConversion("subscription", { orderId: data.orderId }, data.orderId, 179);
        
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

        try {
          const utmInfo = getUtmData();
          sessionStorage.setItem("orderData", JSON.stringify({
            orderId: data.orderId || data.localOrderId,
            firstName: formData.firstName,
            lastName: formData.lastName,
            phone: phoneNumber,
            email: formData.email,
            address: formData.address,
            zipCode: formData.zipCode,
            city: formData.city,
            orderDate: new Date().toISOString(),
            originalUtmSource: utmInfo.utmSource || null,
            originalUtmMedium: utmInfo.utmMedium || null,
            originalUtmCampaign: utmInfo.utmCampaign || null,
            originalReferrer: utmInfo.referrer || null,
            // Persist the resolved subscription offer so /takk can show
            // a campaign-aware "Ditt abonnement" block (next billing date,
            // display price/cycle, etc.) without an extra API hit.
            subscriptionOffer: offerData,
          }));
        } catch {}
        
        setLocation(`/takk?orderId=${data.orderId || data.localOrderId}`);
      } else {
        toast({
          title: "Noe gikk galt",
          description: data.error || "Kunne ikke fullføre bestillingen. Prøv igjen.",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Order submission error:", error);
      toast({
        title: "Feil ved bestilling",
        description: "Det oppsto en feil. Vennligst prøv igjen senere.",
        variant: "destructive",
      });
    }
    
    setSubmitting(false);
  };

  return (
    <section className="py-0 bg-[#1C1C1C]" id="order-form">
      <div className="w-full">
        <div className="grid lg:grid-cols-2 gap-0 min-h-[700px]">
          
          {/* Left Side - Product Image */}
          <div className="relative overflow-hidden min-h-[400px] lg:min-h-full">
             {/* 40% Badge - Premium Circular Design */}
             <div className="absolute top-8 left-8 z-20">
               <div className="relative">
                 <div className="w-24 h-24 rounded-full bg-gradient-to-br from-[#D4AF37] via-[#E5C76B] to-[#C4A030] shadow-xl flex flex-col items-center justify-center transform -rotate-12 hover:rotate-0 transition-transform duration-500">
                   <span className="text-white text-3xl font-black leading-none drop-shadow-md">40%</span>
                   <span className="text-white/90 text-[10px] font-bold uppercase tracking-wider mt-0.5">Rabatt</span>
                 </div>
                 <div className="absolute inset-0 rounded-full border-2 border-white/30 pointer-events-none" />
                 <div className="absolute -inset-1 rounded-full border border-[#D4AF37]/20 pointer-events-none" />
               </div>
             </div>
             
             {/* Background - Product Image */}
             <div className="absolute inset-0 z-0">
               <img 
                 src={orderBgImage} 
                 alt="Ditt Produkt Products" 
                 loading="lazy"
                 decoding="async"
                 className="w-full h-full object-cover"
               />
             </div>
          </div>

          {/* Right Side - Content & Form */}
          <div className="p-10 lg:p-16 flex flex-col justify-center bg-[#1C1C1C]">
              
              <AnimatePresence mode="wait">
                {step === "success" ? (
                  <motion.div 
                    key="success"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="text-center py-8"
                  >
                    <div className="w-20 h-20 rounded-full bg-[#D4AF37]/20 flex items-center justify-center mx-auto mb-6">
                      <CheckCircle className="w-10 h-10 text-[#D4AF37]" />
                    </div>
                    <h2 className="font-serif text-3xl text-white mb-4">Takk for din bestilling!</h2>
                    <p className="text-stone-400 mb-6">
                      Du vil snart motta en ordrebekreftelse på e-post fra royaltan.no.
                    </p>
                    <p className="text-sm text-stone-500">
                      Har du spørsmål? Kontakt oss på{" "}
                      <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline">
                        support@vitapura.com
                      </a>
                    </p>
                  </motion.div>
                ) : (
                  <>
                    <div className="mb-8">
                      <h2 className="font-serif text-3xl lg:text-4xl text-white mb-2" data-testid="text-hero-title">
                        {offerData?.display.heroTitle ?? "Bestill Ditt Produkt™"}
                      </h2>
                      <p className="text-stone-400 mb-6" data-testid="text-hero-subtitle">
                        {offerData?.display.heroSubtitle ?? " En helhetlig skjønnhetsformel, ikke bare betakaroten - For en solbrun sommerglød, innenfra."}
                      </p>
                      
                      <ul className="space-y-3 mb-8">
                         <li className="flex items-start gap-3 text-stone-300 text-sm" data-testid="text-offer-summary">
                           <div className="mt-1 bg-[#D4AF37] w-1.5 h-1.5 rounded-full shrink-0" />
                           {offerData ? (
                             <span><strong className="text-white">{offerData.campaign.name}:</strong> {offerData.display.priceText} — {offerData.display.cycleText}</span>
                           ) : (
                             <span><strong className="text-white">Velkomsttilbud -40%:</strong> 1. pakke til kun kr 179,- (Ord. kr 299,- for 30 dagers forbruk)</span>
                           )}
                         </li>
                         <li className="flex items-start gap-3 text-stone-300 text-sm">
                           <div className="mt-1 bg-[#D4AF37] w-1.5 h-1.5 rounded-full shrink-0" />
                           <span><strong className="text-white">Ingen bindingstid:</strong> Du kan når som helst si opp eller pause.</span>
                         </li>
                         <li className="flex items-start gap-3 text-stone-300 text-sm">
                           <div className="mt-1 bg-[#D4AF37] w-1.5 h-1.5 rounded-full shrink-0" />
                           <span><strong className="text-white">Trygg frakt med Posten:</strong> Levert rett hjem i din postkasse.</span>
                         </li>
                      </ul>
                    </div>

                    {step === "phone" ? (
                      <motion.div 
                        key="phone"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                      >
                        <label className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider mb-2 block">
                          Skriv inn ditt telefonnummer
                        </label>
                        <form onSubmit={handlePhoneSubmit} className="flex gap-2">
                          <div className="relative flex-1">
                            <Input 
                              id="phone" 
                              placeholder="Mobilnummer (8 siffer)" 
                              className="h-14 pl-4 text-lg bg-stone-800 border-stone-600 text-white placeholder:text-stone-500 focus-visible:ring-[#D4AF37]"
                              value={phoneNumber}
                              onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ""))}
                              maxLength={8}
                              required
                              data-testid="input-phone"
                            />
                          </div>
                          <Button 
                            type="submit" 
                            className="h-14 px-4 md:px-8 bg-[#D4AF37] hover:bg-[#C4A030] text-black text-sm md:text-base font-bold rounded-lg transition-all shadow-md shrink-0"
                            disabled={loading || phoneNumber.length < 8}
                            data-testid="button-phone-submit"
                          >
                            {loading ? <Loader2 className="animate-spin" /> : "Gå videre"}
                          </Button>
                        </form>
                        <p className="text-[11px] text-stone-500 mt-3 leading-relaxed">
                          Du blir sendt videre til et bestillingsskjema forhåndsutfylt med informasjon knyttet til ditt mobilnummer. Du bestiller ingenting ennå.
                        </p>
                      </motion.div>
                    ) : (
                      <motion.div 
                        key="details"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="space-y-6"
                      >
                        <div className="flex items-center justify-between bg-stone-800 p-4 rounded-lg border border-stone-700">
                          <span className="font-mono text-white font-medium tracking-wider">+47 {phoneNumber}</span>
                          <button onClick={() => setStep("phone")} className="text-xs font-bold text-[#D4AF37] hover:underline uppercase tracking-wide">
                            Endre
                          </button>
                        </div>

                        <form onSubmit={handleOrderSubmit} className="space-y-4">
                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <Label className="text-xs uppercase text-stone-400">Fornavn</Label>
                              <Input 
                                name="given-name"
                                autoComplete="given-name"
                                value={formData.firstName} 
                                onChange={(e) => setFormData(prev => ({ ...prev, firstName: e.target.value }))}
                                className="h-11 bg-stone-800 text-white border-stone-600 placeholder:text-stone-500" 
                                required
                                data-testid="input-firstname"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs uppercase text-stone-400">Etternavn</Label>
                              <Input 
                                name="family-name"
                                autoComplete="family-name"
                                value={formData.lastName} 
                                onChange={(e) => setFormData(prev => ({ ...prev, lastName: e.target.value }))}
                                className="h-11 bg-stone-800 text-white border-stone-600 placeholder:text-stone-500" 
                                required
                                data-testid="input-lastname"
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs uppercase text-stone-400">Adresse</Label>
                            <Input 
                              name="street-address"
                              autoComplete="street-address"
                              value={formData.address} 
                              onChange={(e) => setFormData(prev => ({ ...prev, address: e.target.value }))}
                              className="h-11 bg-stone-800 text-white border-stone-600 placeholder:text-stone-500" 
                              required
                              data-testid="input-address"
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-4">
                            <div className="col-span-1 space-y-1.5">
                              <Label className="text-xs uppercase text-stone-400">Postnr</Label>
                              <Input 
                                name="postal-code"
                                autoComplete="postal-code"
                                value={formData.zipCode} 
                                onChange={(e) => setFormData(prev => ({ ...prev, zipCode: e.target.value }))}
                                className="h-11 bg-stone-800 text-white border-stone-600 placeholder:text-stone-500" 
                                maxLength={4}
                                required
                                data-testid="input-zipcode"
                              />
                            </div>
                            <div className="col-span-2 space-y-1.5">
                              <Label className="text-xs uppercase text-stone-400">Poststed</Label>
                              <Input 
                                name="address-level2"
                                autoComplete="address-level2"
                                value={formData.city} 
                                onChange={(e) => setFormData(prev => ({ ...prev, city: e.target.value }))}
                                className="h-11 bg-stone-800 text-white border-stone-600 placeholder:text-stone-500" 
                                required
                                data-testid="input-city"
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs uppercase text-stone-400">E-post</Label>
                            <Input 
                              name="email"
                              type="email" 
                              autoComplete="email"
                              value={formData.email} 
                              onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                              className="h-11 bg-stone-800 text-white border-stone-600 placeholder:text-stone-500" 
                              required
                              data-testid="input-email"
                            />
                          </div>

                          <div className="pt-2">
                            {/* Vilkårstekst */}
                            <div className="bg-stone-900 border border-stone-700 rounded-lg p-4 mb-4 max-h-32 overflow-y-auto">
                              <p className="text-[10px] text-stone-400 leading-relaxed" data-testid="text-terms-paragraph">
                                {offerData?.display.termsText
                                  ?? "Jeg bekrefter at jeg er over 18 år, og har lest og godtatt kjøpsbetingelsene, integritetspolicyen og informasjon om angrerett og retur. Bestill Ditt Produkt med 40% rabatt for 30 dagers forbruk, kun kr 179,- pluss frakt 49kr, totalt kr 228. Selges som abonnement uten bindingstid. Etter velkomsttilbudet vil jeg motta tre måneders forbruk hver tredje måned frem til oppsigelse for kun kr 299,- per måned (kr 897,- pluss frakt 49kr, totalt kr 946,- hver tredje måned). For å si opp abonnementet må du kontakte kundeservice innen 14 dager etter fakturadato. Ved for sen oppsigelse forplikter du deg til å motta neste planlagte levering. Vi er tilgjengelige for deg!"}
                              </p>
                            </div>

                            <div className="flex items-start gap-3 mb-6">
                              <Checkbox 
                                id="terms" 
                                checked={termsAccepted}
                                onCheckedChange={(checked) => setTermsAccepted(checked === true)}
                                className="mt-1 border-stone-600 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]" 
                                data-testid="checkbox-terms"
                              />
                              <label htmlFor="terms" className="text-xs text-stone-400 leading-relaxed cursor-pointer">
                                Jeg har lest og godtatt <a href="/vilkar" className="text-[#D4AF37] underline hover:text-[#E5C76B]" target="_blank">kjøpsbetingelsene</a>*, <a href="/integritetspolicy" className="text-[#D4AF37] underline hover:text-[#E5C76B]" target="_blank">integritetspolicyen</a>* og informasjon om <a href="/angrerett-retur" className="text-[#D4AF37] underline hover:text-[#E5C76B]" target="_blank">angrerett og retur</a>*.
                              </label>
                            </div>

                            <Button 
                              type="submit"
                              onClick={() => trackCTA('order_submit')}
                              className="w-full h-14 bg-[#D4AF37] hover:bg-[#C4A030] text-black text-lg font-bold rounded-lg shadow-lg transition-all hover:scale-[1.01] flex justify-between px-8 items-center"
                              disabled={submitting}
                              data-testid="button-submit-order"
                            >
                              {submitting ? (
                                <>
                                  <span>Behandler...</span>
                                  <Loader2 className="animate-spin" />
                                </>
                              ) : (
                                <>
                                  <span>{(offerData?.display.ctaLabel ?? "FULLFØR KJØP").toUpperCase()}</span>
                                  <span>{offerData?.display.priceText ?? "KR 228,-"}</span>
                                </>
                              )}
                            </Button>
                          </div>
                        </form>
                      </motion.div>
                    )}
                  </>
                )}
              </AnimatePresence>

              {step !== "success" && (
                <div className="flex items-center justify-between mt-10 pt-6 border-t border-stone-700">
                  <div className="flex items-center gap-2 text-[10px] font-bold text-stone-500 uppercase tracking-wide">
                    <Truck size={14} />
                    <span>Frakt 49kr</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-bold text-stone-500 uppercase tracking-wide">
                    <RotateCcw size={14} />
                    <span>14 Dagers Angrerett</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-bold text-stone-500 uppercase tracking-wide">
                    <ShieldCheck size={14} />
                    <span>Sikker Betaling med faktura</span>
                  </div>
                </div>
              )}

            </div>
          </div>
        </div>
    </section>
  );
}
