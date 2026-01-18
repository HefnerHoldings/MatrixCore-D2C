import { useState } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Truck, RotateCcw, CheckCircle, Check, ArrowLeft, Package, CreditCard, Star } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import productImage from "@assets/generated_images/royal_tan_product_bottle.png";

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
        title: "Manglende informasjon",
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
          ...formData,
          phone: phoneNumber,
        }),
      });
      
      const data = await response.json();
      
      if (data.success) {
        setStep("success");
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
    <div className="min-h-screen bg-gradient-to-b from-[#1C1C1C] via-[#1C1C1C] to-[#0F0F0F]">
      <SEOHead 
        title="Bestill Royal Tan | Betakaroten.pro"
        description="Bestill Royal Tan i dag og få 40% rabatt på første pakke. Naturlig betakaroten-tilskudd for en gyllen glød. Rask levering, ingen binding."
        keywords="bestill royal tan, kjøp betakaroten, bestill betakaroten tilskudd"
        canonicalPath="/bestill"
      />
      
      <Header />
      
      <main className="pt-24 pb-16">
        <div className="container mx-auto px-4 max-w-6xl">
          <Link href="/" className="inline-flex items-center gap-2 text-stone-400 hover:text-white mb-8 transition-colors">
            <ArrowLeft size={16} />
            <span className="text-sm">Tilbake til forsiden</span>
          </Link>

          <div className="grid lg:grid-cols-5 gap-8 items-start">
            {/* Left: Product Info + Image */}
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="lg:col-span-2 text-white"
            >
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
                Begrenset tilbud
              </span>
              <h1 className="font-serif text-3xl md:text-4xl mb-4">
                Bestill <span className="text-[#D4AF37]">Royal Tan</span>
              </h1>
              <p className="text-stone-400 mb-6">
                Få en naturlig, gyllen glød med Norges mest populære betakaroten-tilskudd.
              </p>

              {/* Product Image */}
              <div className="relative mb-6">
                <div className="absolute inset-0 bg-gradient-to-br from-[#D4AF37]/20 via-transparent to-transparent rounded-2xl" />
                <img 
                  src={productImage} 
                  alt="Royal Tan Premium Betakaroten" 
                  className="w-full max-w-xs mx-auto rounded-2xl"
                />
              </div>

              {/* Reviews */}
              <div className="flex items-center gap-2 mb-6">
                <div className="flex">
                  {[1,2,3,4,5].map((i) => (
                    <Star key={i} className="w-4 h-4 text-[#D4AF37] fill-[#D4AF37]" />
                  ))}
                </div>
                <span className="text-stone-400 text-sm">4.8/5 basert på 2,847 anmeldelser</span>
              </div>

              {/* Trust Badges */}
              <div className="grid grid-cols-3 gap-3">
                <div className="text-center p-3 bg-white/5 rounded-xl backdrop-blur-sm border border-white/10">
                  <RotateCcw className="w-5 h-5 text-[#D4AF37] mx-auto mb-1" />
                  <p className="text-stone-400 text-xs">14 dagers angrerett</p>
                </div>
                <div className="text-center p-3 bg-white/5 rounded-xl backdrop-blur-sm border border-white/10">
                  <Truck className="w-5 h-5 text-[#D4AF37] mx-auto mb-1" />
                  <p className="text-stone-400 text-xs">1-3 dagers levering</p>
                </div>
                <div className="text-center p-3 bg-white/5 rounded-xl backdrop-blur-sm border border-white/10">
                  <ShieldCheck className="w-5 h-5 text-[#D4AF37] mx-auto mb-1" />
                  <p className="text-stone-400 text-xs">Ingen binding</p>
                </div>
              </div>
            </motion.div>

            {/* Right: Order Form */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="lg:col-span-3 bg-white rounded-2xl shadow-2xl overflow-hidden"
            >
              {/* Progress Steps */}
              <div className="bg-stone-50 px-6 py-4 border-b border-stone-100">
                <div className="flex items-center justify-between max-w-md mx-auto">
                  <div className="flex items-center gap-2">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                      step === "phone" ? "bg-[#D4AF37] text-black" : "bg-green-500 text-white"
                    }`}>
                      {step === "phone" ? "1" : <Check size={16} />}
                    </div>
                    <span className="text-sm text-stone-600 hidden sm:inline">Mobilnummer</span>
                  </div>
                  <div className="flex-1 h-0.5 bg-stone-200 mx-2">
                    <div className={`h-full bg-[#D4AF37] transition-all ${step !== "phone" ? "w-full" : "w-0"}`} />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                      step === "details" ? "bg-[#D4AF37] text-black" : step === "success" ? "bg-green-500 text-white" : "bg-stone-200 text-stone-500"
                    }`}>
                      {step === "success" ? <Check size={16} /> : "2"}
                    </div>
                    <span className="text-sm text-stone-600 hidden sm:inline">Levering</span>
                  </div>
                  <div className="flex-1 h-0.5 bg-stone-200 mx-2">
                    <div className={`h-full bg-[#D4AF37] transition-all ${step === "success" ? "w-full" : "w-0"}`} />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                      step === "success" ? "bg-green-500 text-white" : "bg-stone-200 text-stone-500"
                    }`}>
                      {step === "success" ? <Check size={16} /> : "3"}
                    </div>
                    <span className="text-sm text-stone-600 hidden sm:inline">Bekreftelse</span>
                  </div>
                </div>
              </div>

              <div className="p-6 md:p-8">
                <AnimatePresence mode="wait">
                  {step === "phone" && (
                    <motion.div
                      key="phone"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      <h2 className="text-2xl font-serif text-stone-900 mb-2">Fyll inn dine opplysninger</h2>
                      <p className="text-stone-500 mb-6">Start med mobilnummeret ditt for raskere utsjekk</p>
                      
                      <form onSubmit={handlePhoneSubmit} className="space-y-4">
                        <div>
                          <Label htmlFor="phone" className="text-stone-700">Mobilnummer</Label>
                          <Input
                            id="phone"
                            type="tel"
                            placeholder="Skriv inn ditt mobilnummer"
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ""))}
                            className="h-14 text-lg mt-2"
                            data-testid="input-phone"
                          />
                        </div>
                        
                        <Button 
                          type="submit" 
                          className="w-full h-14 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-lg rounded-full"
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

                      {/* Order Summary Preview */}
                      <div className="mt-8 p-4 bg-stone-50 rounded-xl">
                        <h3 className="font-medium text-stone-900 mb-3 flex items-center gap-2">
                          <Package size={18} className="text-[#D4AF37]" />
                          Din bestilling
                        </h3>
                        <div className="space-y-2 text-sm">
                          <div className="flex justify-between">
                            <span className="text-stone-600">Royal Tan (30 dager)</span>
                            <span className="text-stone-900">179,-</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-stone-600">Frakt</span>
                            <span className="text-stone-900">49,-</span>
                          </div>
                          <div className="border-t border-stone-200 pt-2 mt-2">
                            <div className="flex justify-between font-medium">
                              <span className="text-stone-900">Totalt i dag</span>
                              <span className="text-[#D4AF37] text-lg">228,-</span>
                            </div>
                          </div>
                        </div>
                        <p className="text-xs text-stone-500 mt-3">
                          Deretter 299,-/mnd. Avslutt når som helst.
                        </p>
                      </div>
                    </motion.div>
                  )}

                  {step === "details" && (
                    <motion.div
                      key="details"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      <h2 className="text-2xl font-serif text-stone-900 mb-2">Leveringsinformasjon</h2>
                      <p className="text-stone-500 mb-6">Hvor skal vi sende pakken din?</p>
                      
                      <form onSubmit={handleOrderSubmit} className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label htmlFor="firstName" className="text-stone-700">Fornavn</Label>
                            <Input
                              id="firstName"
                              value={formData.firstName}
                              onChange={(e) => setFormData({...formData, firstName: e.target.value})}
                              className="mt-1"
                              data-testid="input-firstname"
                            />
                          </div>
                          <div>
                            <Label htmlFor="lastName" className="text-stone-700">Etternavn</Label>
                            <Input
                              id="lastName"
                              value={formData.lastName}
                              onChange={(e) => setFormData({...formData, lastName: e.target.value})}
                              className="mt-1"
                              data-testid="input-lastname"
                            />
                          </div>
                        </div>

                        <div>
                          <Label htmlFor="address" className="text-stone-700">Adresse</Label>
                          <Input
                            id="address"
                            value={formData.address}
                            onChange={(e) => setFormData({...formData, address: e.target.value})}
                            className="mt-1"
                            data-testid="input-address"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label htmlFor="zipCode" className="text-stone-700">Postnummer</Label>
                            <Input
                              id="zipCode"
                              value={formData.zipCode}
                              onChange={(e) => setFormData({...formData, zipCode: e.target.value})}
                              className="mt-1"
                              data-testid="input-zipcode"
                            />
                          </div>
                          <div>
                            <Label htmlFor="city" className="text-stone-700">Poststed</Label>
                            <Input
                              id="city"
                              value={formData.city}
                              onChange={(e) => setFormData({...formData, city: e.target.value})}
                              className="mt-1"
                              data-testid="input-city"
                            />
                          </div>
                        </div>

                        <div>
                          <Label htmlFor="email" className="text-stone-700">E-post</Label>
                          <Input
                            id="email"
                            type="email"
                            value={formData.email}
                            onChange={(e) => setFormData({...formData, email: e.target.value})}
                            className="mt-1"
                            data-testid="input-email"
                          />
                        </div>

                        {/* Order Summary */}
                        <div className="p-4 bg-stone-50 rounded-xl">
                          <h3 className="font-medium text-stone-900 mb-3 flex items-center gap-2">
                            <CreditCard size={18} className="text-[#D4AF37]" />
                            Ordresammendrag
                          </h3>
                          <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                              <span className="text-stone-600">Royal Tan Premium</span>
                              <div className="text-right">
                                <span className="text-stone-400 line-through text-xs mr-2">299,-</span>
                                <span className="text-stone-900">179,-</span>
                              </div>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-stone-600">Frakt (Posten)</span>
                              <span className="text-stone-900">49,-</span>
                            </div>
                            <div className="flex justify-between text-green-600">
                              <span>Rabatt (40%)</span>
                              <span>-120,-</span>
                            </div>
                            <div className="border-t border-stone-200 pt-2 mt-2">
                              <div className="flex justify-between font-bold">
                                <span className="text-stone-900">Totalt</span>
                                <span className="text-[#D4AF37] text-xl">228,-</span>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-start gap-3 pt-2">
                          <Checkbox
                            id="terms"
                            checked={termsAccepted}
                            onCheckedChange={(checked) => setTermsAccepted(checked as boolean)}
                            data-testid="checkbox-terms"
                          />
                          <label htmlFor="terms" className="text-sm text-stone-600 leading-tight cursor-pointer">
                            Jeg godtar <Link href="/vilkar" className="text-[#D4AF37] hover:underline">vilkårene</Link> og bekrefter at jeg starter et abonnement på 299,-/mnd etter introduksjonstilbudet.
                          </label>
                        </div>

                        <Button 
                          type="submit" 
                          className="w-full h-14 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-lg rounded-full shadow-lg shadow-[#D4AF37]/20"
                          disabled={submitting}
                          data-testid="button-submit-order"
                        >
                          {submitting ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            <>
                              <ShieldCheck className="w-5 h-5 mr-2" />
                              Fullfør bestilling – 228,-
                            </>
                          )}
                        </Button>

                        <div className="flex items-center justify-center gap-4 text-xs text-stone-400">
                          <span className="flex items-center gap-1">
                            <ShieldCheck size={14} />
                            Sikker betaling
                          </span>
                          <span className="flex items-center gap-1">
                            <RotateCcw size={14} />
                            14 dagers angrerett
                          </span>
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
                      <div className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-6">
                        <CheckCircle className="w-10 h-10 text-green-600" />
                      </div>
                      <h2 className="text-2xl font-serif text-stone-900 mb-2">Takk for din bestilling!</h2>
                      <p className="text-stone-600 mb-4">
                        Vi har sendt en bekreftelse til <strong>{formData.email}</strong>
                      </p>
                      
                      <div className="bg-stone-50 rounded-xl p-4 mb-6 max-w-sm mx-auto text-left">
                        <h3 className="font-medium text-stone-900 mb-2">Hva skjer nå?</h3>
                        <ul className="space-y-2 text-sm text-stone-600">
                          <li className="flex items-start gap-2">
                            <Check className="w-4 h-4 text-green-500 mt-0.5" />
                            <span>Ordrebekreftelse sendt til e-post</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <Package className="w-4 h-4 text-[#D4AF37] mt-0.5" />
                            <span>Pakken sendes innen 1-2 virkedager</span>
                          </li>
                          <li className="flex items-start gap-2">
                            <Truck className="w-4 h-4 text-[#D4AF37] mt-0.5" />
                            <span>Levering 1-3 virkedager etter sending</span>
                          </li>
                        </ul>
                      </div>

                      <Link href="/">
                        <Button variant="outline" className="rounded-full" data-testid="button-back-home">
                          Tilbake til forsiden
                        </Button>
                      </Link>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          </div>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}
