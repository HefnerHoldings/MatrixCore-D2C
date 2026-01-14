import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ArrowRight, Check, ShieldCheck, Truck, RotateCcw } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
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
    <section className="py-24 bg-[#FDFCF8] border-t border-stone-200" id="order">
      <div className="container mx-auto px-4 max-w-6xl">
        {/* Main Card */}
        <div className="bg-white rounded-[2rem] shadow-2xl shadow-stone-200/50 overflow-hidden border border-stone-100">
          <div className="grid lg:grid-cols-12 gap-0">
            
            {/* Left Side - Product & Offer */}
            <div className="lg:col-span-5 bg-[#F9F8F6] p-8 lg:p-12 flex flex-col relative border-r border-stone-100">
               {/* 40% OFF Badge */}
               <div className="absolute top-8 left-8 bg-[#1C1C1C] text-white p-4 rounded-xl shadow-lg z-20 text-center">
                 <span className="block text-2xl font-bold leading-none">-40%</span>
                 <span className="text-[10px] uppercase tracking-widest opacity-80">Rabatt</span>
               </div>

               <div className="flex-1 flex flex-col items-center justify-center relative">
                 {/* Background decorative text */}
                 <div className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none opacity-[0.03]">
                   <span className="text-[200px] font-serif leading-none rotate-90 whitespace-nowrap">ROYAL</span>
                 </div>

                 <img 
                   src={bottleImage} 
                   alt="Royal Tan Bottle" 
                   className="w-full max-w-[280px] object-contain hover:scale-105 transition-transform duration-700 relative z-10 drop-shadow-2xl"
                 />
               </div>

               <div className="mt-8 space-y-6 relative z-10">
                 <div className="text-center space-y-2">
                   <h3 className="font-serif text-3xl text-[#1C1C1C]">Royal Tan™</h3>
                   <div className="flex items-center justify-center gap-3">
                     <span className="text-stone-400 line-through text-lg">kr 299,-</span>
                     <span className="text-[#D4AF37] font-bold text-2xl">kr 179,-</span>
                   </div>
                   <p className="text-stone-500 text-sm">30 dagers forbruk • Gratis frakt</p>
                 </div>

                 <div className="space-y-3 bg-white p-6 rounded-2xl shadow-sm border border-stone-100">
                   <div className="flex items-center gap-3 text-sm text-stone-700">
                     <div className="bg-[#D4AF37]/10 p-1 rounded-full"><Check size={14} className="text-[#D4AF37]" /></div>
                     <span>Ingen bindingstid – avslutt når som helst</span>
                   </div>
                   <div className="flex items-center gap-3 text-sm text-stone-700">
                     <div className="bg-[#D4AF37]/10 p-1 rounded-full"><ShieldCheck size={14} className="text-[#D4AF37]" /></div>
                     <span>30 dagers åpent kjøp</span>
                   </div>
                   <div className="flex items-center gap-3 text-sm text-stone-700">
                     <div className="bg-[#D4AF37]/10 p-1 rounded-full"><Truck size={14} className="text-[#D4AF37]" /></div>
                     <span>Levert rett hjem i postkassen</span>
                   </div>
                 </div>
               </div>
            </div>

            {/* Right Side - Form */}
            <div className="lg:col-span-7 p-8 lg:p-16 flex flex-col justify-center bg-white">
              <div className="mb-10 text-center lg:text-left">
                <span className="inline-block px-3 py-1 rounded-full bg-[#D4AF37]/10 text-[#D4AF37] font-bold text-xs tracking-widest uppercase mb-4">
                  Begrenset velkomsttilbud
                </span>
                <h2 className="font-serif text-3xl lg:text-4xl text-[#1C1C1C] mb-4">Bestill din prøvepakke i dag</h2>
                <p className="text-stone-500 leading-relaxed">
                  Start din reise mot en dypere, varig brunfarge. Fyll inn telefonnummeret ditt under for å hente dine opplysninger automatisk.
                </p>
              </div>

              <AnimatePresence mode="wait">
                {step === "phone" ? (
                  <motion.div 
                    key="phone"
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    className="max-w-md w-full mx-auto lg:mx-0"
                  >
                    <form onSubmit={handlePhoneSubmit} className="space-y-6">
                      <div className="space-y-3">
                        <Label htmlFor="phone" className="text-base font-medium text-[#1C1C1C]">Mobilnummer</Label>
                        <div className="flex shadow-sm rounded-lg overflow-hidden border border-stone-200 focus-within:ring-2 focus-within:ring-[#D4AF37] focus-within:border-[#D4AF37] transition-all">
                          <div className="bg-stone-50 px-4 flex items-center text-stone-500 border-r border-stone-200">
                            +47
                          </div>
                          <input 
                            id="phone" 
                            placeholder="99 99 99 99" 
                            className="flex-1 h-14 px-4 outline-none text-lg bg-white placeholder:text-stone-300"
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value)}
                            maxLength={8}
                            required
                          />
                        </div>
                      </div>
                      
                      <Button 
                        type="submit" 
                        className="w-full h-14 bg-[#1C1C1C] hover:bg-black text-white text-lg rounded-lg shadow-xl shadow-stone-900/10 transition-all hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2 group"
                        disabled={loading || phoneNumber.length < 8}
                      >
                        {loading ? <Loader2 className="animate-spin" /> : (
                          <>
                            Gå videre <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                          </>
                        )}
                      </Button>

                      <p className="text-xs text-center text-stone-400 max-w-xs mx-auto">
                        Vi henter automatisk navn og adresse basert på ditt telefonnummer for å gjøre bestillingen enklere.
                      </p>
                    </form>
                  </motion.div>
                ) : (
                  <motion.div 
                    key="details"
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    className="space-y-8"
                  >
                    <div className="bg-[#FDFCF8] border border-stone-100 p-6 rounded-xl flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center text-[#D4AF37] font-bold">
                          1
                        </div>
                        <div>
                          <p className="text-xs text-stone-500 uppercase tracking-wide">Mobilnummer</p>
                          <p className="font-medium text-[#1C1C1C] font-mono">+47 {phoneNumber}</p>
                        </div>
                      </div>
                      <button onClick={() => setStep("phone")} className="text-sm font-medium text-[#D4AF37] hover:text-[#B59028] hover:underline">
                        Endre
                      </button>
                    </div>

                    <form className="space-y-6">
                      <div className="grid grid-cols-2 gap-5">
                        <div className="space-y-2">
                          <Label htmlFor="firstName">Fornavn</Label>
                          <Input id="firstName" defaultValue={formData.firstName} className="h-12 bg-white border-stone-200" />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="lastName">Etternavn</Label>
                          <Input id="lastName" defaultValue={formData.lastName} className="h-12 bg-white border-stone-200" />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="address">Adresse</Label>
                        <Input id="address" defaultValue={formData.address} className="h-12 bg-white border-stone-200" />
                      </div>

                      <div className="grid grid-cols-3 gap-5">
                        <div className="col-span-1 space-y-2">
                          <Label htmlFor="zipCode">Postnummer</Label>
                          <Input id="zipCode" defaultValue={formData.zipCode} className="h-12 bg-white border-stone-200" />
                        </div>
                        <div className="col-span-2 space-y-2">
                          <Label htmlFor="city">Poststed</Label>
                          <Input id="city" defaultValue={formData.city} className="h-12 bg-white border-stone-200" />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="email">E-postadresse</Label>
                        <Input id="email" type="email" defaultValue={formData.email} className="h-12 bg-white border-stone-200" />
                      </div>

                      <div className="pt-2">
                        <div className="flex items-start gap-4 p-4 rounded-xl bg-stone-50 border border-stone-100 hover:border-[#D4AF37]/30 transition-colors cursor-pointer group">
                          <Checkbox id="terms" required className="mt-1 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]" />
                          <label htmlFor="terms" className="text-xs text-stone-500 leading-relaxed cursor-pointer flex-1">
                            Jeg bekrefter at jeg er over 18 år og aksepterer <a href="#" className="underline text-[#1C1C1C] hover:text-[#D4AF37]">vilkårene</a>. 
                            Jeg bestiller et abonnement på Royal Tan til introduksjonspris kr 179,- (40% rabatt). 
                            Deretter mottar jeg nye forsendelser hver 4. måned til ordinær pris, ingen bindingstid.
                          </label>
                        </div>
                      </div>

                      <Button className="w-full h-16 text-lg font-bold bg-[#D4AF37] hover:bg-[#B59028] text-white rounded-xl shadow-xl shadow-[#D4AF37]/20 transition-all hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-3">
                        <span>Fullfør bestilling</span>
                        <span className="bg-white/20 px-2 py-0.5 rounded text-sm font-normal">Kr 179,-</span>
                        <ArrowRight className="w-5 h-5" />
                      </Button>
                      
                      <div className="flex items-center justify-center gap-4 text-stone-400">
                        <RotateCcw size={16} />
                        <span className="text-xs">14 dagers angrerett</span>
                        <span className="w-1 h-1 rounded-full bg-stone-300" />
                        <ShieldCheck size={16} />
                        <span className="text-xs">Trygg betaling</span>
                      </div>
                    </form>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
