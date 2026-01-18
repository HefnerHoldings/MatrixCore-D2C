import { useState } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle, Check, Package } from "lucide-react";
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
    <div className="min-h-screen bg-[#0F0E0D]">
      <SEOHead 
        title="Bestill Royal Tan | Betakaroten.pro"
        description="Bestill Royal Tan i dag og få 40% rabatt på første pakke. Naturlig betakaroten-tilskudd for en gyllen glød. Rask levering, ingen binding."
        keywords="bestill royal tan, kjøp betakaroten, bestill betakaroten tilskudd"
        canonicalPath="/bestill"
      />
      <Header />
      
      {/* Subtle background glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/4 right-1/4 w-[600px] h-[600px] bg-[#D4AF37]/5 rounded-full blur-[150px]" />
      </div>
      
      <main className="relative pt-28 pb-16">
        <div className="container mx-auto px-4 max-w-6xl">
          
          <div className="grid lg:grid-cols-2 gap-8 lg:gap-16 items-start">
            
            {/* Left Column: Product Info */}
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="lg:sticky lg:top-32"
            >
              {/* Product Image */}
              <div className="relative mb-8">
                <div className="absolute inset-0 bg-gradient-to-b from-[#D4AF37]/10 to-transparent rounded-3xl blur-[80px] scale-90" />
                <img 
                  src={productImage} 
                  alt="Royal Tan produkt" 
                  className="relative z-10 w-full max-w-md mx-auto drop-shadow-2xl"
                />
              </div>
              
              {/* Product Details Card */}
              <div className="bg-[#1A1816]/80 backdrop-blur-sm rounded-2xl p-6 border border-[#2A2622]">
                <h1 className="font-serif text-3xl text-white mb-2">
                  Royal Tan <span className="text-[#C9A24A]">Betakaroten</span>
                </h1>
                <p className="text-stone-400 mb-6">
                  Premium kosttilskudd for en naturlig, gyllen glød
                </p>
                
                {/* Price */}
                <div className="flex items-baseline gap-3 mb-4">
                  <span className="text-4xl font-bold text-white">179,-</span>
                  <span className="text-lg text-stone-500 line-through">299,-</span>
                  <span className="bg-[#C9A24A]/20 text-[#C9A24A] text-xs font-semibold px-3 py-1 rounded-full">
                    SPAR 40%
                  </span>
                </div>
                <p className="text-stone-500 text-sm mb-6">
                  Første pakke 179,- + 49,- frakt = 228,- totalt
                </p>
                
                {/* Benefits */}
                <div className="space-y-3 mb-6">
                  <div className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-[#C9A24A]" />
                    <span className="text-stone-300 text-sm">30 dagers forbruk per pakke</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-[#C9A24A]" />
                    <span className="text-stone-300 text-sm">21 aktive ingredienser</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-[#C9A24A]" />
                    <span className="text-stone-300 text-sm">Inkludert Black Carrot-ekstrakt</span>
                  </div>
                </div>
                
                {/* Trust Badges */}
                <div className="grid grid-cols-3 gap-4 pt-4 border-t border-[#2A2622]">
                  <div className="text-center">
                    <RotateCcw className="w-5 h-5 text-[#C9A24A] mx-auto mb-1" />
                    <span className="text-stone-500 text-xs">14 dagers<br/>angrerett</span>
                  </div>
                  <div className="text-center">
                    <Truck className="w-5 h-5 text-[#C9A24A] mx-auto mb-1" />
                    <span className="text-stone-500 text-xs">Rask<br/>levering</span>
                  </div>
                  <div className="text-center">
                    <ShieldCheck className="w-5 h-5 text-[#C9A24A] mx-auto mb-1" />
                    <span className="text-stone-500 text-xs">Ingen<br/>binding</span>
                  </div>
                </div>
              </div>
            </motion.div>
            
            {/* Right Column: Checkout Form */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
            >
              <div className="bg-[#1A1816] rounded-2xl border border-[#2A2622] overflow-hidden">
                {/* Step Indicator */}
                <div className="bg-[#151312] px-6 py-4 border-b border-[#2A2622]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                        step === "phone" ? "bg-[#C9A24A] text-black" : "bg-[#C9A24A]/20 text-[#C9A24A]"
                      }`}>
                        {step !== "phone" ? <Check className="w-4 h-4" /> : "1"}
                      </div>
                      <div className="w-12 h-0.5 bg-[#2A2622]">
                        <div className={`h-full bg-[#C9A24A] transition-all duration-300 ${step !== "phone" ? "w-full" : "w-0"}`} />
                      </div>
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                        step === "details" ? "bg-[#C9A24A] text-black" : step === "success" ? "bg-[#C9A24A]/20 text-[#C9A24A]" : "bg-[#2A2622] text-stone-500"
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
                        <div className="flex items-center gap-3 mb-6">
                          <Package className="w-6 h-6 text-[#C9A24A]" />
                          <div>
                            <h2 className="text-xl font-medium text-white">Start din bestilling</h2>
                            <p className="text-stone-500 text-sm">Skriv inn mobilnummeret ditt</p>
                          </div>
                        </div>
                        
                        <form onSubmit={handlePhoneSubmit} className="space-y-6">
                          <div>
                            <Label htmlFor="phone" className="text-stone-400 text-sm">Mobilnummer</Label>
                            <Input
                              id="phone"
                              type="tel"
                              placeholder="4XX XX XXX"
                              value={phoneNumber}
                              onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ""))}
                              className="h-12 mt-2 bg-[#0F0E0D] border-[#2A2622] text-white placeholder:text-stone-600 focus:border-[#C9A24A] focus:ring-[#C9A24A]/20"
                              data-testid="input-phone"
                            />
                          </div>
                          
                          <Button 
                            type="submit" 
                            className="w-full h-12 bg-[#C9A24A] hover:bg-[#B8903A] text-black font-semibold rounded-lg transition-colors"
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
                        <div className="flex items-center gap-3 mb-6">
                          <Truck className="w-6 h-6 text-[#C9A24A]" />
                          <div>
                            <h2 className="text-xl font-medium text-white">Leveringsinformasjon</h2>
                            <p className="text-stone-500 text-sm">Hvor skal vi sende pakken?</p>
                          </div>
                        </div>
                        
                        <form onSubmit={handleOrderSubmit} className="space-y-4">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <Label htmlFor="firstName" className="text-stone-400 text-sm">Fornavn</Label>
                              <Input
                                id="firstName"
                                value={formData.firstName}
                                onChange={(e) => setFormData({...formData, firstName: e.target.value})}
                                className="mt-1 bg-[#0F0E0D] border-[#2A2622] text-white focus:border-[#C9A24A]"
                                data-testid="input-firstname"
                              />
                            </div>
                            <div>
                              <Label htmlFor="lastName" className="text-stone-400 text-sm">Etternavn</Label>
                              <Input
                                id="lastName"
                                value={formData.lastName}
                                onChange={(e) => setFormData({...formData, lastName: e.target.value})}
                                className="mt-1 bg-[#0F0E0D] border-[#2A2622] text-white focus:border-[#C9A24A]"
                                data-testid="input-lastname"
                              />
                            </div>
                          </div>

                          <div>
                            <Label htmlFor="address" className="text-stone-400 text-sm">Adresse</Label>
                            <Input
                              id="address"
                              value={formData.address}
                              onChange={(e) => setFormData({...formData, address: e.target.value})}
                              className="mt-1 bg-[#0F0E0D] border-[#2A2622] text-white focus:border-[#C9A24A]"
                              data-testid="input-address"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <Label htmlFor="zipCode" className="text-stone-400 text-sm">Postnummer</Label>
                              <Input
                                id="zipCode"
                                value={formData.zipCode}
                                onChange={(e) => setFormData({...formData, zipCode: e.target.value})}
                                className="mt-1 bg-[#0F0E0D] border-[#2A2622] text-white focus:border-[#C9A24A]"
                                data-testid="input-zipcode"
                              />
                            </div>
                            <div>
                              <Label htmlFor="city" className="text-stone-400 text-sm">Poststed</Label>
                              <Input
                                id="city"
                                value={formData.city}
                                onChange={(e) => setFormData({...formData, city: e.target.value})}
                                className="mt-1 bg-[#0F0E0D] border-[#2A2622] text-white focus:border-[#C9A24A]"
                                data-testid="input-city"
                              />
                            </div>
                          </div>

                          <div>
                            <Label htmlFor="email" className="text-stone-400 text-sm">E-post</Label>
                            <Input
                              id="email"
                              type="email"
                              value={formData.email}
                              onChange={(e) => setFormData({...formData, email: e.target.value})}
                              className="mt-1 bg-[#0F0E0D] border-[#2A2622] text-white focus:border-[#C9A24A]"
                              data-testid="input-email"
                            />
                          </div>

                          <div className="flex items-start gap-3 py-2">
                            <Checkbox
                              id="terms"
                              checked={termsAccepted}
                              onCheckedChange={(checked) => setTermsAccepted(checked as boolean)}
                              className="mt-0.5 border-[#2A2622] data-[state=checked]:bg-[#C9A24A] data-[state=checked]:border-[#C9A24A]"
                              data-testid="checkbox-terms"
                            />
                            <label htmlFor="terms" className="text-sm text-stone-500 leading-relaxed cursor-pointer">
                              Jeg godtar <a href="/vilkar" target="_blank" rel="noopener noreferrer" className="text-[#C9A24A] hover:underline">vilkårene</a> og bekrefter at jeg starter et abonnement på 299,-/mnd etter introduksjonstilbudet.
                            </label>
                          </div>

                          {/* Order Summary */}
                          <div className="bg-[#0F0E0D] rounded-lg p-4 border border-[#2A2622]">
                            <div className="flex justify-between text-sm mb-2">
                              <span className="text-stone-500">Royal Tan (1 mnd)</span>
                              <span className="text-stone-300">179,-</span>
                            </div>
                            <div className="flex justify-between text-sm mb-3">
                              <span className="text-stone-500">Frakt</span>
                              <span className="text-stone-300">49,-</span>
                            </div>
                            <div className="flex justify-between pt-3 border-t border-[#2A2622]">
                              <span className="text-white font-medium">Totalt</span>
                              <span className="text-white font-semibold">228,-</span>
                            </div>
                          </div>

                          <Button 
                            type="submit" 
                            className="w-full h-12 bg-[#C9A24A] hover:bg-[#B8903A] text-black font-semibold rounded-lg transition-colors"
                            disabled={submitting}
                            data-testid="button-submit-order"
                          >
                            {submitting ? (
                              <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                              "Fullfør bestilling"
                            )}
                          </Button>
                          
                          <p className="text-xs text-stone-600 text-center">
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
                        <div className="w-16 h-16 rounded-full bg-[#C9A24A]/20 flex items-center justify-center mx-auto mb-6">
                          <CheckCircle className="w-8 h-8 text-[#C9A24A]" />
                        </div>
                        <h2 className="text-2xl font-serif text-white mb-2">Takk for din bestilling!</h2>
                        <p className="text-stone-500 mb-6">
                          Du vil motta en bekreftelse på e-post.<br/>
                          Din Royal Tan sendes innen 1-2 virkedager.
                        </p>
                        <Link href="/">
                          <Button 
                            variant="outline" 
                            className="rounded-lg border-[#2A2622] text-stone-400 hover:bg-[#1A1816] hover:text-white" 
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
            
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
