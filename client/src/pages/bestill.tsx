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
    <div className="min-h-screen bg-[#1C1C1C]">
      <SEOHead 
        title="Bestill Royal Tan | Betakaroten.pro"
        description="Bestill Royal Tan i dag og få 40% rabatt på første pakke. Naturlig betakaroten-tilskudd for en gyllen glød. Rask levering, ingen binding."
        keywords="bestill royal tan, kjøp betakaroten, bestill betakaroten tilskudd"
        canonicalPath="/bestill"
      />
      <Header />
      <main className="pt-32 pb-16">
        <div className="container mx-auto px-4 max-w-5xl mt-[21px] mb-[21px]">
          {/* Header with Product Image on Right */}
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center mb-16">
            {/* Left: Text Content */}
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="text-white"
            >
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
                Begrenset tilbud
              </span>
              <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl text-white mb-6 leading-tight">
                Bestill <span className="text-[#D4AF37]">Royal Tan</span>
              </h1>
              <p className="text-stone-400 text-lg mb-8 leading-relaxed">
                Få en naturlig, gyllen glød med Norges mest populære betakaroten-tilskudd.
              </p>
              
              {/* Pricing inline */}
              <div className="flex items-baseline gap-3 mb-6">
                <span className="text-5xl font-bold text-white">179,-</span>
                <span className="text-xl text-stone-500 line-through">299,-</span>
                <span className="bg-gradient-to-r from-[#D4AF37] to-[#B8963C] text-black text-xs font-bold px-3 py-1.5 rounded-full">SPAR 40%</span>
              </div>
              <p className="text-stone-400 text-sm mb-8">Første pakke + 49 kr frakt = 228 kr totalt</p>
              
              {/* Benefits list */}
              <div className="space-y-3 mb-8">
                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-[#D4AF37]/20 flex items-center justify-center">
                    <Check className="w-4 h-4 text-[#D4AF37]" />
                  </div>
                  <span className="text-stone-300">30 dagers forbruk</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-[#D4AF37]/20 flex items-center justify-center">
                    <Check className="w-4 h-4 text-[#D4AF37]" />
                  </div>
                  <span className="text-stone-300">21 aktive ingredienser</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-[#D4AF37]/20 flex items-center justify-center">
                    <Check className="w-4 h-4 text-[#D4AF37]" />
                  </div>
                  <span className="text-stone-300">Inkludert Black Carrot-ekstrakt</span>
                </div>
              </div>

              {/* Trust Badges */}
              <div className="flex gap-6">
                <div className="flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-[#D4AF37]" />
                  <span className="text-stone-400 text-sm">14 dagers angrerett</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[#D4AF37]" />
                  <span className="text-stone-400 text-sm">Rask levering</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                  <span className="text-stone-400 text-sm">Ingen binding</span>
                </div>
              </div>
            </motion.div>

            {/* Right: Product Image */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="relative flex justify-center lg:justify-end"
            >
              <div className="absolute inset-0 bg-[#D4AF37]/20 rounded-full blur-[100px] scale-75" />
              <img 
                src={productImage} 
                alt="Royal Tan produkt" 
                className="relative z-10 w-full max-w-sm lg:max-w-md drop-shadow-2xl"
              />
            </motion.div>
          </div>

          <div className="grid lg:grid-cols-2 gap-12 items-start">
            {/* Left: Empty space or additional info */}
            <div className="hidden lg:block" />

            {/* Right: Order Form */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
              className="bg-white rounded-2xl p-8 shadow-2xl shadow-black/20 relative overflow-hidden"
            >
              {/* Subtle gold accent at top */}
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent" />
              
              <AnimatePresence mode="wait">
                {step === "phone" && (
                  <motion.div
                    key="phone"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <h2 className="text-2xl font-serif text-stone-900 mb-2 text-center">Fyll inn dine opplysninger</h2>
                    <p className="text-stone-500 mb-6 text-center">Start med mobilnummeret ditt</p>
                    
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
                  </motion.div>
                )}

                {step === "details" && (
                  <motion.div
                    key="details"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <h2 className="text-2xl font-serif text-stone-900 mb-2 text-center">Leveringsinformasjon</h2>
                    <p className="text-stone-500 mb-6 text-center">Fyll ut adressen din</p>
                    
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

                      <div className="flex items-start gap-3 pt-2">
                        <Checkbox
                          id="terms"
                          checked={termsAccepted}
                          onCheckedChange={(checked) => setTermsAccepted(checked as boolean)}
                          data-testid="checkbox-terms"
                        />
                        <span className="text-sm text-stone-600 leading-tight">
                          Jeg godtar <a href="/vilkar" target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] hover:underline font-medium">vilkårene</a> og bekrefter at jeg starter et abonnement på 299,-/mnd etter introduksjonstilbudet.
                        </span>
                      </div>

                      <Button 
                        type="submit" 
                        className="w-full h-14 bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold text-lg rounded-full"
                        disabled={submitting}
                        data-testid="button-submit-order"
                      >
                        {submitting ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          "Fullfør bestilling – 228,-"
                        )}
                      </Button>

                      <p className="text-xs text-stone-400 text-center">
                        Første pakke 179,- + 49,- frakt. Deretter 299,-/mnd.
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
                    <div className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-6">
                      <CheckCircle className="w-10 h-10 text-green-600" />
                    </div>
                    <h2 className="text-2xl font-serif text-stone-900 mb-2">Takk for din bestilling!</h2>
                    <p className="text-stone-600 mb-6">
                      Du vil motta en bekreftelse på e-post. Din Royal Tan sendes innen 1-2 virkedager.
                    </p>
                    <Link href="/">
                      <Button variant="outline" className="rounded-full" data-testid="button-back-home">
                        Tilbake til forsiden
                      </Button>
                    </Link>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
