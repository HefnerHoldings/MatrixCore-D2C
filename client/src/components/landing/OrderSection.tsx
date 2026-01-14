import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ArrowRight, CheckCircle2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768358433227.png"; 

export function OrderSection() {
  const [step, setStep] = useState<"phone" | "details">("phone");
  const [loading, setLoading] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    address: "",
    zipCode: "",
    city: "",
    email: ""
  });

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneNumber.length < 8) return;
    
    setLoading(true);
    // Simulate API lookup
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    // Mock data found for demonstration
    if (phoneNumber === "99999999") {
       setFormData({
         firstName: "Ola",
         lastName: "Nordmann",
         address: "Karl Johans gate 1",
         zipCode: "0159",
         city: "Oslo",
         email: "ola@norge.no"
       });
    }
    
    setLoading(false);
    setStep("details");
  };

  return (
    <section className="py-24 bg-stone-50 border-t border-stone-200" id="order">
      <div className="container mx-auto px-4 max-w-6xl">
        <div className="grid lg:grid-cols-2 gap-12 items-center bg-white rounded-3xl p-8 lg:p-16 shadow-xl shadow-stone-200/50">
          
          {/* Product Showcase Left */}
          <div className="order-2 lg:order-1 relative">
             <div className="absolute top-0 left-0 bg-[#D4AF37] text-white px-4 py-1.5 text-xs font-bold uppercase tracking-widest rounded-full z-10">
               Bestselger
             </div>
             <img 
               src={bottleImage} 
               alt="Royal Tan Bottle" 
               className="w-full max-w-md mx-auto object-contain hover:scale-105 transition-transform duration-500"
             />
             <div className="mt-8 space-y-4">
               <h3 className="font-serif text-2xl text-[#1C1C1C]">Bestill ROYAL TAN™ nå</h3>
               <ul className="space-y-3">
                 {[
                   "Velkomsttilbud -40%: Første pakke til kun kr 179,- (Ordinærpris kr 299,- for 30 dagers forbruk).",
                   "Ingen bindingstid på abonnementet, du kan når som helst si opp.",
                   "Levert rett hjem til deg med Posten."
                 ].map((item, i) => (
                   <li key={i} className="flex gap-3 text-stone-600 text-sm leading-relaxed">
                     <div className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] mt-2 shrink-0" />
                     {item}
                   </li>
                 ))}
               </ul>
             </div>
          </div>

          {/* Form Right */}
          <div className="order-1 lg:order-2 bg-stone-50 p-8 rounded-2xl border border-stone-100">
            <AnimatePresence mode="wait">
              {step === "phone" ? (
                <motion.div 
                  key="phone"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="space-y-2">
                    <h3 className="font-serif text-2xl text-[#1C1C1C]">Start bestilling</h3>
                    <p className="text-stone-500 text-sm">Skriv inn ditt telefonnummer og trykk "Gå videre" for å bestille.</p>
                  </div>

                  <form onSubmit={handlePhoneSubmit} className="space-y-6">
                    <div className="space-y-2">
                      <Label htmlFor="phone">Mobilnummer (8 siffer)</Label>
                      <div className="flex gap-2">
                        <Input 
                          id="phone" 
                          placeholder="xxxxxxxx" 
                          className="h-12 text-lg bg-white"
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          maxLength={8}
                          required
                        />
                        <Button 
                          type="submit" 
                          className="h-12 px-8 bg-[#D4AF37] hover:bg-[#B59028] text-white rounded-md font-medium transition-all"
                          disabled={loading || phoneNumber.length < 8}
                        >
                          {loading ? <Loader2 className="animate-spin" /> : "Gå videre"}
                        </Button>
                      </div>
                    </div>
                    
                    <p className="text-xs text-stone-400 leading-relaxed">
                      Du blir sendt videre til et bestillingsskjema forhåndsutfylt med informasjon knyttet til ditt mobilnummer. Du bestiller ingenting ennå.
                    </p>
                  </form>
                </motion.div>
              ) : (
                <motion.div 
                  key="details"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-serif text-2xl text-[#1C1C1C]">Dine detaljer</h3>
                    <button onClick={() => setStep("phone")} className="text-xs text-stone-400 hover:text-[#D4AF37] underline">Endre nummer</button>
                  </div>

                  <form className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="firstName">Fornavn</Label>
                        <Input id="firstName" defaultValue={formData.firstName} className="bg-white" />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="lastName">Etternavn</Label>
                        <Input id="lastName" defaultValue={formData.lastName} className="bg-white" />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="address">Adresse</Label>
                      <Input id="address" defaultValue={formData.address} className="bg-white" />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="zipCode">Postnummer</Label>
                        <Input id="zipCode" defaultValue={formData.zipCode} className="bg-white" />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="city">Poststed</Label>
                        <Input id="city" defaultValue={formData.city} className="bg-white" />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="email">E-postadresse</Label>
                      <Input id="email" type="email" defaultValue={formData.email} className="bg-white" />
                    </div>

                    <div className="pt-4 space-y-4">
                      <div className="flex items-start gap-3">
                        <Checkbox id="terms" required />
                        <label htmlFor="terms" className="text-xs text-stone-500 leading-relaxed cursor-pointer">
                          Jeg bekrefter at jeg er over 18 år, og har lest og godtatt <a href="#" className="underline hover:text-[#D4AF37]">kjøpsbetingelsene</a>, <a href="#" className="underline hover:text-[#D4AF37]">integritetspolicyen</a> og informasjon om angrerett og retur.
                        </label>
                      </div>
                      
                      <div className="bg-[#D4AF37]/5 p-4 rounded-lg border border-[#D4AF37]/10 text-xs text-stone-600">
                        <p className="mb-2 font-bold text-[#D4AF37]">Abonnementsfordeler:</p>
                        Bestill Royal Tan med 40% rabatt for 30 dagers forbruk, kun kr 179,- pluss frakt 49kr, totalt kr 228. Selges som abonnement uten bindingstid.
                      </div>

                      <Button className="w-full h-14 text-lg bg-[#D4AF37] hover:bg-[#B59028] text-white rounded-full shadow-lg shadow-orange-500/20 transition-all hover:scale-[1.02]">
                        Fullfør bestilling (Kr 228,-)
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
