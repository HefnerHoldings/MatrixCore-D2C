import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ArrowRight, Check, ShieldCheck, Truck, RotateCcw } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import productBoxImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768358433227.png"; 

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
    <section className="py-24 bg-[#F9F8F6] border-t border-stone-200" id="order">
      <div className="container mx-auto px-4 max-w-6xl">
        <div className="bg-white rounded-[2rem] shadow-xl shadow-stone-200/50 overflow-hidden border border-stone-100">
          <div className="grid lg:grid-cols-2 gap-0">
            
            {/* Left Side - Product Image */}
            <div className="bg-[#F5F5F0] p-12 lg:p-16 flex items-center justify-center relative border-r border-stone-100">
               {/* 40% Badge */}
               <div className="absolute top-12 left-12 bg-white/90 backdrop-blur-sm px-5 py-3 rounded-xl shadow-lg border border-stone-100 z-20">
                 <span className="block text-3xl font-bold text-[#1C1C1C] leading-none">-40%</span>
                 <span className="text-[10px] font-bold text-[#D4AF37] uppercase tracking-widest">Rabatt</span>
               </div>
               
               {/* Decorative Background */}
               <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.15)_0%,transparent_70%)]" />

               <img 
                 src={productBoxImage} 
                 alt="Royal Tan Package" 
                 className="w-full max-w-[400px] h-auto object-contain hover:scale-[1.02] transition-transform duration-700 relative z-10 drop-shadow-2xl"
               />
            </div>

            {/* Right Side - Content & Form */}
            <div className="p-10 lg:p-16 flex flex-col justify-center bg-white">
              
              <div className="mb-8">
                <h2 className="font-serif text-3xl lg:text-4xl text-[#1C1C1C] mb-2">Bestill Royal Tan™</h2>
                <p className="text-stone-500 mb-6">Spar penger på ditt abonnement. 14 dagers angrerett.</p>
                
                <ul className="space-y-3 mb-8">
                   <li className="flex items-start gap-3 text-stone-700 text-sm">
                     <div className="mt-1 bg-[#D4AF37] w-1.5 h-1.5 rounded-full shrink-0" />
                     <span><strong>Velkomsttilbud -40%:</strong> Første pakke til kun kr 179,- (Ord. kr 299,-)</span>
                   </li>
                   <li className="flex items-start gap-3 text-stone-700 text-sm">
                     <div className="mt-1 bg-[#D4AF37] w-1.5 h-1.5 rounded-full shrink-0" />
                     <span><strong>Ingen bindingstid:</strong> Du kan når som helst si opp eller pause.</span>
                   </li>
                   <li className="flex items-start gap-3 text-stone-700 text-sm">
                     <div className="mt-1 bg-[#D4AF37] w-1.5 h-1.5 rounded-full shrink-0" />
                     <span><strong>Fri frakt:</strong> Levert rett hjem i din postkasse.</span>
                   </li>
                </ul>
              </div>

              <AnimatePresence mode="wait">
                {step === "phone" ? (
                  <motion.div 
                    key="phone"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                  >
                    <label className="text-xs font-bold text-stone-900 uppercase tracking-wider mb-2 block">
                      Skriv inn ditt telefonnummer
                    </label>
                    <form onSubmit={handlePhoneSubmit} className="flex gap-2">
                      <div className="relative flex-1">
                        <Input 
                          id="phone" 
                          placeholder="Mobilnummer (8 siffer)" 
                          className="h-14 pl-4 text-lg bg-stone-50 border-stone-200 focus-visible:ring-[#D4AF37]"
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          maxLength={8}
                          required
                        />
                      </div>
                      <Button 
                        type="submit" 
                        className="h-14 px-8 bg-[#C89D35] hover:bg-[#B0882A] text-white text-base font-bold rounded-lg transition-all shadow-md"
                        disabled={loading || phoneNumber.length < 8}
                      >
                        {loading ? <Loader2 className="animate-spin" /> : "Gå videre"}
                      </Button>
                    </form>
                    <p className="text-[11px] text-stone-400 mt-3 leading-relaxed">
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
                    <div className="flex items-center justify-between bg-stone-50 p-4 rounded-lg border border-stone-100">
                      <span className="font-mono text-stone-900 font-medium tracking-wider">+47 {phoneNumber}</span>
                      <button onClick={() => setStep("phone")} className="text-xs font-bold text-[#D4AF37] hover:underline uppercase tracking-wide">
                        Endre
                      </button>
                    </div>

                    <form className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs uppercase text-stone-500">Fornavn</Label>
                          <Input defaultValue={formData.firstName} className="h-11 bg-white" />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs uppercase text-stone-500">Etternavn</Label>
                          <Input defaultValue={formData.lastName} className="h-11 bg-white" />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs uppercase text-stone-500">Adresse</Label>
                        <Input defaultValue={formData.address} className="h-11 bg-white" />
                      </div>

                      <div className="grid grid-cols-3 gap-4">
                        <div className="col-span-1 space-y-1.5">
                          <Label className="text-xs uppercase text-stone-500">Postnr</Label>
                          <Input defaultValue={formData.zipCode} className="h-11 bg-white" />
                        </div>
                        <div className="col-span-2 space-y-1.5">
                          <Label className="text-xs uppercase text-stone-500">Poststed</Label>
                          <Input defaultValue={formData.city} className="h-11 bg-white" />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs uppercase text-stone-500">E-post</Label>
                        <Input type="email" defaultValue={formData.email} className="h-11 bg-white" />
                      </div>

                      <div className="pt-2">
                        <div className="flex items-start gap-3 mb-6">
                          <Checkbox id="terms" required className="mt-1 border-stone-300 data-[state=checked]:bg-[#D4AF37] data-[state=checked]:border-[#D4AF37]" />
                          <label htmlFor="terms" className="text-xs text-stone-500 leading-relaxed cursor-pointer">
                            Jeg aksepterer <a href="#" className="underline hover:text-[#D4AF37]">vilkårene</a>. Bestiller abonnement på Royal Tan til kr 179,- (40% rabatt). Deretter nye forsendelser hver 4. måned, ingen bindingstid.
                          </label>
                        </div>

                        <Button className="w-full h-14 bg-[#1C1C1C] hover:bg-black text-white text-lg font-bold rounded-lg shadow-lg transition-all hover:scale-[1.01] flex justify-between px-8 items-center">
                          <span>FULLFØR KJØP</span>
                          <span>KR 179,-</span>
                        </Button>
                      </div>
                    </form>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex items-center justify-between mt-10 pt-6 border-t border-stone-100">
                <div className="flex items-center gap-2 text-[10px] font-bold text-stone-400 uppercase tracking-wide">
                  <Truck size={14} />
                  <span>Gratis Frakt</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] font-bold text-stone-400 uppercase tracking-wide">
                  <RotateCcw size={14} />
                  <span>14 Dagers Angrerett</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] font-bold text-stone-400 uppercase tracking-wide">
                  <ShieldCheck size={14} />
                  <span>Trygg Betaling</span>
                </div>
              </div>

            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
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
