import { useState, useRef } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle, Check, Lock } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import productImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768779638853.png";
import { fbTrackInitiateCheckout, fbTrackSubscribe } from "@/lib/fbTracking";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

export default function Bestill() {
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
      const response = await fetch("/api/order/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
    
    // Meta Pixel: InitiateCheckout event (client-side)
    if (window.fbq) {
      window.fbq('track', 'InitiateCheckout', {
        content_name: 'Royal Tan Betakaroten',
        content_category: 'Kosttilskudd',
        content_ids: ['royal-tan-betakaroten'],
        content_type: 'product',
        num_items: 1,
        currency: 'NOK',
        value: 228
      });
    }
    
    // Server-side Conversions API tracking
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

    setSubmitting(true);
    
    try {
      const response = await fetch("/api/order/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phoneNumber,
          ...formData,
        }),
      });
      
      const data = await response.json();
      
      if (data.success) {
        setStep("success");
        
        // Meta Pixel: Purchase event (client-side)
        if (window.fbq) {
          window.fbq('track', 'Purchase', {
            content_name: 'Royal Tan Betakaroten',
            content_category: 'Kosttilskudd',
            currency: 'NOK',
            value: 228,
            content_type: 'product',
            content_ids: ['royal-tan-betakaroten'],
            num_items: 1,
            order_id: data.orderId?.toString()
          });
        }
        
        // Server-side Conversions API tracking
        fbTrackSubscribe(179, data.orderId?.toString(), {
          phone: phoneNumber,
          firstName: formData.firstName,
          lastName: formData.lastName,
          email: formData.email,
          city: formData.city,
          zipCode: formData.zipCode,
        });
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
        title="Bestill Royal Tan | Betakaroten.pro"
        description="Bestill Royal Tan i dag og få 40% rabatt på første pakke. Naturlig betakaroten-tilskudd for en gyllen glød. Rask levering, ingen binding."
        keywords="bestill royal tan, kjøp betakaroten, bestill betakaroten tilskudd"
        canonicalPath="/bestill"
      />
      <Header />
      
      <main className="pt-24 pb-16">
        <div className="container mx-auto px-4 max-w-6xl">
          
          {/* Compact Hero */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center mb-6"
          >
            <span className="inline-block bg-[#D4AF37] text-black font-bold tracking-wide uppercase text-xs px-4 py-1.5 rounded-full mb-3">
              Spar 40% i dag
            </span>
            <h1 className="font-serif text-3xl md:text-4xl text-stone-900 mb-2 leading-snug">
              Bestill Royal Tan
            </h1>
            <p className="text-stone-500 max-w-md mx-auto leading-snug">
              Norges mest populære betakaroten-tilskudd for en naturlig, gyllen glød
            </p>
          </motion.div>

          {/* Main Checkout Module */}
          <div className="grid lg:grid-cols-2 gap-6 lg:gap-8 items-start mb-10">
            
            {/* Left: Product + Price Summary */}
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="bg-white rounded-2xl p-6 lg:p-7 border border-stone-200 shadow-md relative overflow-hidden"
            >
              {/* Subtle glow behind product */}
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-80 h-80 bg-gradient-radial from-[#D4AF37]/10 to-transparent rounded-full blur-3xl pointer-events-none" />
              
              {/* Product Image */}
              <div className="relative flex justify-center mb-4">
                <img 
                  src={productImage} 
                  alt="Royal Tan produkt" 
                  className="w-56 lg:w-64 drop-shadow-xl relative z-10"
                />
              </div>
              
              {/* Price Block */}
              <div className="text-center mb-5">
                <div className="flex items-baseline justify-center gap-2 mb-1">
                  <span className="text-5xl font-bold text-stone-900">179,-</span>
                  <span className="text-xl text-stone-400 line-through">299,-</span>
                </div>
                <p className="text-stone-500 text-sm">+ 49,- frakt = <span className="font-semibold text-stone-700">228,- totalt</span></p>
              </div>
              
              {/* CTA Button */}
              <Button 
                onClick={scrollToForm}
                className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-base rounded-lg shadow-md mb-4 ring-2 ring-[#D4AF37]/30"
              >
                Start bestilling
              </Button>
              
              {/* Trust microcopy */}
              <div className="flex items-center justify-center gap-1.5 text-stone-500 text-xs mb-5">
                <Lock className="w-3.5 h-3.5" />
                <span>Trygt og sikkert kjøp</span>
              </div>
              
              {/* Benefits */}
              <div className="space-y-2.5 mb-5">
                <div className="flex items-center gap-2.5 text-sm">
                  <Check className="w-4 h-4 text-[#B8962E]" />
                  <span className="text-stone-700">30 dagers forbruk per pakke</span>
                </div>
                <div className="flex items-center gap-2.5 text-sm">
                  <Check className="w-4 h-4 text-[#B8962E]" />
                  <span className="text-stone-700">21 aktive ingredienser inkl. Black Carrot</span>
                </div>
                <div className="flex items-center gap-2.5 text-sm">
                  <Check className="w-4 h-4 text-[#B8962E]" />
                  <span className="text-stone-700">Ingen binding – avslutt når som helst</span>
                </div>
              </div>
              
              {/* Subscription Note */}
              <div className="bg-stone-50 rounded-lg p-3 text-center border border-stone-100">
                <p className="text-stone-600 text-sm">
                  Etter intro: <span className="font-semibold text-stone-800">299,-/mnd</span>
                </p>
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
                        
                        <form onSubmit={handlePhoneSubmit} className="space-y-4">
                          <div>
                            <Input
                              id="phone"
                              type="tel"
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
                        
                        <form onSubmit={handleOrderSubmit} className="space-y-4">
                          <div className="grid grid-cols-2 gap-3">
                            <Input
                              id="firstName"
                              placeholder="Fornavn"
                              value={formData.firstName}
                              onChange={(e) => setFormData({...formData, firstName: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-firstname"
                            />
                            <Input
                              id="lastName"
                              placeholder="Etternavn"
                              value={formData.lastName}
                              onChange={(e) => setFormData({...formData, lastName: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-lastname"
                            />
                          </div>

                          <Input
                            id="address"
                            placeholder="Adresse"
                            value={formData.address}
                            onChange={(e) => setFormData({...formData, address: e.target.value})}
                            className="border-stone-300 focus:border-[#D4AF37]"
                            data-testid="input-address"
                          />

                          <div className="grid grid-cols-2 gap-3">
                            <Input
                              id="zipCode"
                              placeholder="Postnr"
                              value={formData.zipCode}
                              onChange={(e) => setFormData({...formData, zipCode: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-zipcode"
                            />
                            <Input
                              id="city"
                              placeholder="Poststed"
                              value={formData.city}
                              onChange={(e) => setFormData({...formData, city: e.target.value})}
                              className="border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-city"
                            />
                          </div>

                          <Input
                            id="email"
                            type="email"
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
                            <label htmlFor="terms" className="text-xs text-stone-500 leading-relaxed cursor-pointer">
                              Jeg godtar <a href="/vilkar" target="_blank" className="text-[#B8962E] underline">vilkårene</a> og starter abonnement på 299,-/mnd etter intro.
                            </label>
                          </div>

                          {/* Order Summary */}
                          <div className="bg-stone-50 rounded-lg p-4 space-y-2 border border-stone-100">
                            <div className="flex justify-between text-sm">
                              <span className="text-stone-600">Royal Tan</span>
                              <span className="text-stone-800">179,-</span>
                            </div>
                            <div className="flex justify-between text-sm">
                              <span className="text-stone-600">Frakt</span>
                              <span className="text-stone-800">49,-</span>
                            </div>
                            <div className="flex justify-between text-base font-bold pt-2 border-t border-stone-200">
                              <span className="text-stone-900">Totalt</span>
                              <span className="text-stone-900">228,-</span>
                            </div>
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
                              "Fullfør bestilling – 228,-"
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
                        <Link href="/">
                          <Button variant="outline" className="rounded-lg" data-testid="button-back-home">
                            Til forsiden
                          </Button>
                        </Link>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Trust Bar */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm"
          >
            <div className="grid grid-cols-3 gap-6 text-center">
              <div className="flex flex-col items-center gap-2">
                <div className="w-10 h-10 rounded-full bg-stone-100 flex items-center justify-center">
                  <RotateCcw className="w-5 h-5 text-stone-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-stone-800">14 dagers angrerett</p>
                  <p className="text-xs text-stone-500">Full refusjon</p>
                </div>
              </div>
              <div className="flex flex-col items-center gap-2">
                <div className="w-10 h-10 rounded-full bg-stone-100 flex items-center justify-center">
                  <Truck className="w-5 h-5 text-stone-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-stone-800">Rask levering</p>
                  <p className="text-xs text-stone-500">1-2 virkedager</p>
                </div>
              </div>
              <div className="flex flex-col items-center gap-2">
                <div className="w-10 h-10 rounded-full bg-stone-100 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-stone-600" />
                </div>
                <div>
                  <p className="text-sm font-medium text-stone-800">Trygt kjøp</p>
                  <p className="text-xs text-stone-500">Sikker betaling</p>
                </div>
              </div>
            </div>
          </motion.div>
          
        </div>
      </main>
      <Footer />
    </div>
  );
}
