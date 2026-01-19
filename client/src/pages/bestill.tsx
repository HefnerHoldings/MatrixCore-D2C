import { useState } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle, Check } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import productImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768779638853.png";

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
    <div className="min-h-screen bg-[#F8F6F3]">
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
            className="text-center mb-8"
          >
            <span className="inline-block bg-[#D4AF37] text-black font-bold tracking-wide uppercase text-xs px-4 py-1.5 rounded-full mb-4">
              Spar 40% i dag
            </span>
            <h1 className="font-serif text-3xl md:text-4xl text-stone-900 mb-2">
              Bestill Royal Tan
            </h1>
            <p className="text-stone-500 max-w-md mx-auto">
              Norges mest populære betakaroten-tilskudd for en naturlig, gyllen glød
            </p>
          </motion.div>

          {/* Main Checkout Module */}
          <div className="grid lg:grid-cols-2 gap-8 items-start mb-12">
            
            {/* Left: Product + Price Summary */}
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm"
            >
              {/* Product Image */}
              <div className="flex justify-center mb-6">
                <img 
                  src={productImage} 
                  alt="Royal Tan produkt" 
                  className="w-64 drop-shadow-lg"
                />
              </div>
              
              {/* Price Block */}
              <div className="text-center mb-6">
                <div className="flex items-baseline justify-center gap-2 mb-1">
                  <span className="text-4xl font-bold text-stone-900">179,-</span>
                  <span className="text-lg text-stone-400 line-through">299,-</span>
                </div>
                <p className="text-stone-500 text-sm">+ 49,- frakt = 228,- totalt</p>
              </div>
              
              {/* Benefits */}
              <div className="space-y-2 mb-6">
                <div className="flex items-center gap-2 text-sm">
                  <Check className="w-4 h-4 text-[#D4AF37]" />
                  <span className="text-stone-700">30 dagers forbruk per pakke</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <Check className="w-4 h-4 text-[#D4AF37]" />
                  <span className="text-stone-700">21 aktive ingredienser inkl. Black Carrot</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <Check className="w-4 h-4 text-[#D4AF37]" />
                  <span className="text-stone-700">Ingen binding – avslutt når som helst</span>
                </div>
              </div>
              
              {/* Subscription Note */}
              <div className="bg-stone-50 rounded-lg p-3 text-center">
                <p className="text-stone-600 text-sm">
                  Etter intro: <span className="font-medium text-stone-900">299,-/mnd</span>
                </p>
              </div>
            </motion.div>

            {/* Right: Order Form */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
            >
              <div className="bg-white rounded-2xl border border-stone-200 shadow-lg overflow-hidden">
                {/* Step Indicator */}
                <div className="bg-stone-50 px-5 py-3 border-b border-stone-100">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${
                        step === "phone" ? "bg-[#D4AF37] text-black" : "bg-[#D4AF37] text-black"
                      }`}>
                        {step !== "phone" ? <Check className="w-3.5 h-3.5" /> : "1"}
                      </div>
                      <div className="w-8 h-0.5 bg-stone-200">
                        <div className={`h-full bg-[#D4AF37] transition-all duration-300 ${step !== "phone" ? "w-full" : "w-0"}`} />
                      </div>
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${
                        step === "details" ? "bg-[#D4AF37] text-black" : step === "success" ? "bg-[#D4AF37] text-black" : "bg-stone-200 text-stone-500"
                      }`}>
                        {step === "success" ? <Check className="w-3.5 h-3.5" /> : "2"}
                      </div>
                    </div>
                    <span className="text-stone-400 text-xs">
                      {step === "phone" ? "Steg 1 av 2" : step === "details" ? "Steg 2 av 2" : "Fullført"}
                    </span>
                  </div>
                </div>
                
                {/* Form Content */}
                <div className="p-5 lg:p-6">
                  <AnimatePresence mode="wait">
                    {step === "phone" && (
                      <motion.div
                        key="phone"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                      >
                        <h2 className="text-lg font-semibold text-stone-900 mb-4">Skriv inn mobilnummer</h2>
                        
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
                            className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-base rounded-lg shadow-md"
                            disabled={phoneNumber.length < 8 || loading}
                            data-testid="button-continue"
                          >
                            {loading ? (
                              <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                              "Fortsett til levering"
                            )}
                          </Button>
                          
                          <p className="text-xs text-stone-400 text-center flex items-center justify-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Trygt og sikkert kjøp
                          </p>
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
                        <h2 className="text-lg font-semibold text-stone-900 mb-4">Leveringsadresse</h2>
                        
                        <form onSubmit={handleOrderSubmit} className="space-y-3">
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

                          <div className="flex items-start gap-2 py-1">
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
                          <div className="bg-stone-50 rounded-lg p-3 space-y-1">
                            <div className="flex justify-between text-sm">
                              <span className="text-stone-600">Royal Tan</span>
                              <span className="text-stone-900">179,-</span>
                            </div>
                            <div className="flex justify-between text-sm">
                              <span className="text-stone-600">Frakt</span>
                              <span className="text-stone-900">49,-</span>
                            </div>
                            <div className="flex justify-between text-sm font-semibold pt-2 border-t border-stone-200">
                              <span className="text-stone-900">Totalt</span>
                              <span className="text-stone-900">228,-</span>
                            </div>
                          </div>

                          <Button 
                            type="submit" 
                            className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-base rounded-lg shadow-md"
                            disabled={submitting}
                            data-testid="button-submit-order"
                          >
                            {submitting ? (
                              <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                              "Fullfør bestilling – 228,-"
                            )}
                          </Button>
                        </form>
                      </motion.div>
                    )}

                    {step === "success" && (
                      <motion.div
                        key="success"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="text-center py-6"
                      >
                        <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                          <CheckCircle className="w-7 h-7 text-green-600" />
                        </div>
                        <h2 className="text-xl font-semibold text-stone-900 mb-2">Takk for bestillingen!</h2>
                        <p className="text-stone-500 text-sm mb-4">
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
            className="bg-white rounded-xl p-4 border border-stone-200 shadow-sm"
          >
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="flex flex-col items-center gap-1">
                <RotateCcw className="w-5 h-5 text-stone-600" />
                <span className="text-xs text-stone-600 font-medium">14 dagers angrerett</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <Truck className="w-5 h-5 text-stone-600" />
                <span className="text-xs text-stone-600 font-medium">Rask levering</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <ShieldCheck className="w-5 h-5 text-stone-600" />
                <span className="text-xs text-stone-600 font-medium">Trygt kjøp</span>
              </div>
            </div>
          </motion.div>
          
        </div>
      </main>
      <Footer />
    </div>
  );
}
