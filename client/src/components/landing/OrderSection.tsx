import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ArrowRight, Check, ShieldCheck, Truck, RotateCcw } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import productBoxImage from "@assets/HWO_RT_flaske_og_boks_PNG_1768358433227.png"; 
import sandBackground from "@assets/generated_images/luxury_golden_sand_texture.png";
import routineImage from "@assets/_DSC8738_1768364342547.jpg";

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
        <div className="bg-white rounded-lg shadow-xl shadow-stone-200/50 overflow-hidden border border-stone-100">
          <div className="grid lg:grid-cols-2 gap-0">
            
            {/* Left Side - Product Image */}
            <div className="bg-[#F5F5F0] p-12 lg:p-16 flex items-center justify-center relative border-r border-stone-100 overflow-hidden">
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
               
               {/* Decorative Background - Lifestyle Image */}
               <div className="absolute inset-0 z-0">
                 <img 
                   src={routineImage} 
                   alt="Daily Routine" 
                   className="w-full h-full object-cover"
                 />
                 <div className="absolute inset-0 bg-white/40 backdrop-blur-[2px]" />
               </div>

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
