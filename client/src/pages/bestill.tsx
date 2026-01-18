import { useState } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle, Check, Clock, Shield, ArrowDown } from "lucide-react";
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
    <div className="min-h-screen bg-gradient-to-b from-stone-100 to-white">
      <SEOHead 
        title="Bestill Royal Tan | Betakaroten.pro"
        description="Bestill Royal Tan i dag og få 40% rabatt på første pakke. Naturlig betakaroten-tilskudd for en gyllen glød. Rask levering, ingen binding."
        keywords="bestill royal tan, kjøp betakaroten, bestill betakaroten tilskudd"
        canonicalPath="/bestill"
      />
      <Header />
      
      <main className="pt-28 pb-16">
        {/* Hero Section with Product */}
        <section className="container mx-auto px-4 max-w-5xl">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center mb-12"
          >
            <span className="inline-block bg-[#D4AF37]/10 text-[#B8962E] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6 border border-[#D4AF37]/20">
              Begrenset tilbud
            </span>
            <h1 className="font-serif text-3xl md:text-4xl lg:text-5xl text-stone-900 mb-4">
              Klar for en naturlig, <span className="text-[#B8962E]">gyllen glød?</span>
            </h1>
            <p className="text-stone-500 text-lg max-w-2xl mx-auto">
              Start i dag og se resultater innen 3-6 uker. Ingen sol eller solarium nødvendig.
            </p>
          </motion.div>

          <div className="grid lg:grid-cols-2 gap-10 items-start mb-16">
            {/* Left: Pricing & Value */}
            <motion.div 
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
            >
              {/* Product Image */}
              <div className="relative mb-6">
                <img 
                  src={productImage} 
                  alt="Royal Tan produkt" 
                  className="w-full max-w-sm mx-auto drop-shadow-xl"
                />
              </div>
              
              <div className="bg-white rounded-2xl p-8 border border-stone-200 shadow-lg">
                <div className="flex items-baseline gap-3 mb-2">
                  <span className="text-5xl font-bold text-stone-900">179,-</span>
                  <span className="text-xl text-stone-400 line-through">299,-</span>
                  <span className="bg-[#D4AF37] text-black text-xs font-bold px-2 py-1 rounded">SPAR 40%</span>
                </div>
                <p className="text-stone-500 text-sm mb-6">Første pakke + 49 kr frakt = 228 kr totalt</p>
                
                <div className="space-y-3 mb-8">
                  <div className="flex items-center gap-3">
                    <Check className="w-5 h-5 text-[#D4AF37]" />
                    <span className="text-stone-700">30 dagers forbruk</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Check className="w-5 h-5 text-[#D4AF37]" />
                    <span className="text-stone-700">21 aktive ingredienser</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Check className="w-5 h-5 text-[#D4AF37]" />
                    <span className="text-stone-700">Inkludert Black Carrot-ekstrakt</span>
                  </div>
                </div>

                <div className="bg-stone-50 rounded-xl p-4 border border-stone-200">
                  <p className="text-stone-600 text-sm">
                    Etter intro: 299,-/mnd – <span className="font-medium text-stone-900">ingen binding, avslutt når som helst</span>
                  </p>
                </div>
              </div>
            </motion.div>

            {/* Right: Guarantees */}
            <motion.div 
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              className="space-y-4"
            >
              <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5 text-black" />
                </div>
                <div>
                  <h4 className="font-semibold text-stone-900 mb-1">14 dagers full angrerett</h4>
                  <p className="text-stone-500 text-sm">Om du angrerer kan du kansellere kjøpet og få pengene tilbake innen 14 dager fra du mottok første pakke – uten spørsmål.</p>
                </div>
              </div>
              
              <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5 text-black" />
                </div>
                <div>
                  <h4 className="font-semibold text-stone-900 mb-1">Ingen bindingstid</h4>
                  <p className="text-stone-500 text-sm">Du har full kontroll. Si opp eller pause etter avtale.</p>
                </div>
              </div>
              
              <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5 text-black" />
                </div>
                <div>
                  <h4 className="font-semibold text-stone-900 mb-1">Rask levering</h4>
                  <p className="text-stone-500 text-sm">Sendes innen 1-2 virkedager. Leveres i postkassen.</p>
                </div>
              </div>
              
              <div className="bg-white rounded-xl p-5 border border-stone-200 shadow-sm flex items-start gap-4">
                <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5 text-black" />
                </div>
                <div>
                  <h4 className="font-semibold text-stone-900 mb-1">EU-godkjent kvalitet</h4>
                  <p className="text-stone-500 text-sm">EFSA-godkjente ingredienser. Utviklet i Norge for norske forhold og behov.</p>
                </div>
              </div>
            </motion.div>
          </div>

          {/* CTA Arrow */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center mb-10"
          >
            <p className="mb-3 font-bold text-stone-900 text-xl">Over 50 000 nordmenn har allerede valgt Royal Tan</p>
            <div className="flex items-center justify-center gap-2 text-[#B8962E]">
              <span className="font-medium">Fyll inn mobilnummeret ditt under for å bestille</span>
              <motion.div
                animate={{ y: [0, 5, 0] }}
                transition={{ repeat: Infinity, duration: 1.5 }}
              >
                <ArrowDown className="w-5 h-5" />
              </motion.div>
            </div>
          </motion.div>

          {/* Order Form */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="max-w-lg mx-auto"
          >
            <div className="bg-white rounded-2xl border border-stone-200 shadow-xl overflow-hidden">
              {/* Step Indicator */}
              <div className="bg-stone-50 px-6 py-4 border-b border-stone-200">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                      step === "phone" ? "bg-[#D4AF37] text-black" : "bg-[#D4AF37]/20 text-[#B8962E]"
                    }`}>
                      {step !== "phone" ? <Check className="w-4 h-4" /> : "1"}
                    </div>
                    <div className="w-12 h-0.5 bg-stone-200">
                      <div className={`h-full bg-[#D4AF37] transition-all duration-300 ${step !== "phone" ? "w-full" : "w-0"}`} />
                    </div>
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                      step === "details" ? "bg-[#D4AF37] text-black" : step === "success" ? "bg-[#D4AF37]/20 text-[#B8962E]" : "bg-stone-200 text-stone-500"
                    }`}>
                      {step === "success" ? <Check className="w-4 h-4" /> : "2"}
                    </div>
                  </div>
                  <span className="text-stone-500 text-sm">
                    {step === "phone" ? "Steg 1 av 2" : step === "details" ? "Steg 2 av 2" : "Fullført"}
                  </span>
                </div>
              </div>
              
              {/* Form Content */}
              <div className="p-6 lg:p-8">
                <AnimatePresence mode="wait">
                  {step === "phone" && (
                    <motion.div
                      key="phone"
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                    >
                      <h2 className="text-xl font-semibold text-stone-900 mb-1">Start din bestilling</h2>
                      <p className="text-stone-500 text-sm mb-6">Skriv inn mobilnummeret ditt</p>
                      
                      <form onSubmit={handlePhoneSubmit} className="space-y-4">
                        <div>
                          <Label htmlFor="phone" className="text-stone-700 text-sm">Mobilnummer</Label>
                          <Input
                            id="phone"
                            type="tel"
                            placeholder="4XX XX XXX"
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ""))}
                            className="h-12 mt-2 border-stone-300 focus:border-[#D4AF37] focus:ring-[#D4AF37]/20"
                            data-testid="input-phone"
                          />
                        </div>
                        
                        <Button 
                          type="submit" 
                          className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-semibold rounded-lg"
                          disabled={phoneNumber.length < 8 || loading}
                          data-testid="button-continue"
                        >
                          {loading ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            "Fortsett"
                          )}
                        </Button>
                      </form>
                    </motion.div>
                  )}

                  {step === "details" && (
                    <motion.div
                      key="details"
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                    >
                      <h2 className="text-xl font-semibold text-stone-900 mb-1">Leveringsinformasjon</h2>
                      <p className="text-stone-500 text-sm mb-6">Hvor skal vi sende pakken?</p>
                      
                      <form onSubmit={handleOrderSubmit} className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label htmlFor="firstName" className="text-stone-700 text-sm">Fornavn</Label>
                            <Input
                              id="firstName"
                              value={formData.firstName}
                              onChange={(e) => setFormData({...formData, firstName: e.target.value})}
                              className="mt-1 border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-firstname"
                            />
                          </div>
                          <div>
                            <Label htmlFor="lastName" className="text-stone-700 text-sm">Etternavn</Label>
                            <Input
                              id="lastName"
                              value={formData.lastName}
                              onChange={(e) => setFormData({...formData, lastName: e.target.value})}
                              className="mt-1 border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-lastname"
                            />
                          </div>
                        </div>

                        <div>
                          <Label htmlFor="address" className="text-stone-700 text-sm">Adresse</Label>
                          <Input
                            id="address"
                            value={formData.address}
                            onChange={(e) => setFormData({...formData, address: e.target.value})}
                            className="mt-1 border-stone-300 focus:border-[#D4AF37]"
                            data-testid="input-address"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label htmlFor="zipCode" className="text-stone-700 text-sm">Postnummer</Label>
                            <Input
                              id="zipCode"
                              value={formData.zipCode}
                              onChange={(e) => setFormData({...formData, zipCode: e.target.value})}
                              className="mt-1 border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-zipcode"
                            />
                          </div>
                          <div>
                            <Label htmlFor="city" className="text-stone-700 text-sm">Poststed</Label>
                            <Input
                              id="city"
                              value={formData.city}
                              onChange={(e) => setFormData({...formData, city: e.target.value})}
                              className="mt-1 border-stone-300 focus:border-[#D4AF37]"
                              data-testid="input-city"
                            />
                          </div>
                        </div>

                        <div>
                          <Label htmlFor="email" className="text-stone-700 text-sm">E-post</Label>
                          <Input
                            id="email"
                            type="email"
                            value={formData.email}
                            onChange={(e) => setFormData({...formData, email: e.target.value})}
                            className="mt-1 border-stone-300 focus:border-[#D4AF37]"
                            data-testid="input-email"
                          />
                        </div>

                        <div className="flex items-start gap-3 py-2">
                          <Checkbox
                            id="terms"
                            checked={termsAccepted}
                            onCheckedChange={(checked) => setTermsAccepted(checked as boolean)}
                            className="mt-0.5 border-stone-300 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]"
                            data-testid="checkbox-terms"
                          />
                          <label htmlFor="terms" className="text-sm text-stone-600 leading-relaxed cursor-pointer">
                            Jeg godtar <a href="/vilkar" target="_blank" rel="noopener noreferrer" className="text-[#B8962E] hover:underline font-medium">vilkårene</a> og bekrefter at jeg starter et abonnement på 299,-/mnd etter introduksjonstilbudet.
                          </label>
                        </div>

                        {/* Order Summary */}
                        <div className="bg-stone-50 rounded-lg p-4 border border-stone-200">
                          <div className="flex justify-between text-sm mb-2">
                            <span className="text-stone-600">Royal Tan (1 mnd)</span>
                            <span className="text-stone-900">179,-</span>
                          </div>
                          <div className="flex justify-between text-sm mb-3">
                            <span className="text-stone-600">Frakt</span>
                            <span className="text-stone-900">49,-</span>
                          </div>
                          <div className="flex justify-between pt-3 border-t border-stone-200">
                            <span className="text-stone-900 font-medium">Totalt</span>
                            <span className="text-stone-900 font-bold">228,-</span>
                          </div>
                        </div>

                        <Button 
                          type="submit" 
                          className="w-full h-12 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-semibold rounded-lg"
                          disabled={submitting}
                          data-testid="button-submit-order"
                        >
                          {submitting ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            "Fullfør bestilling"
                          )}
                        </Button>
                        
                        <p className="text-xs text-stone-500 text-center">
                          Deretter 299,-/mnd. Avbryt når som helst.
                        </p>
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
                      <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-6">
                        <CheckCircle className="w-8 h-8 text-green-600" />
                      </div>
                      <h2 className="text-2xl font-serif text-stone-900 mb-2">Takk for din bestilling!</h2>
                      <p className="text-stone-600 mb-6">
                        Du vil motta en bekreftelse på e-post.<br/>
                        Din Royal Tan sendes innen 1-2 virkedager.
                      </p>
                      <Link href="/">
                        <Button 
                          variant="outline" 
                          className="rounded-lg border-stone-300" 
                          data-testid="button-back-home"
                        >
                          Tilbake til forsiden
                        </Button>
                      </Link>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
