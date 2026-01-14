import { useState } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { 
  Search, 
  HelpCircle, 
  Truck, 
  CreditCard, 
  RefreshCw, 
  Mail, 
  Phone, 
  ChevronDown, 
  ChevronUp, 
  MessageCircle,
  FileText
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export default function SupportPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string | null>("all");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  const categories = [
    { id: "all", label: "Alle temaer", icon: HelpCircle },
    { id: "subscription", label: "Abonnement", icon: RefreshCw },
    { id: "shipping", label: "Levering", icon: Truck },
    { id: "payment", label: "Betaling", icon: CreditCard },
    { id: "product", label: "Produktet", icon: FileText },
  ];

  const faqs = [
    {
      question: "Hvordan sier jeg opp abonnementet?",
      answer: "Abonnementet har ingen bindingstid. Du kan si opp ved å sende en e-post til kundeservice@vitapura.no. Husk at oppsigelsesfristen er 14 dager etter fakturadato. Oppsigelsen må være mottatt før denne fristen for å stoppe neste forsendelse.",
      category: "subscription"
    },
    {
      question: "Kan jeg pause abonnementet?",
      answer: "Ja, det er mulig å pause abonnementet hvis du for eksempel skal på ferie eller har nok tabletter. Send en e-post til kundeservice@vitapura.no i god tid før neste utsendelse, så hjelper vi deg.",
      category: "subscription"
    },
    {
      question: "Hvor lang er leveringstiden?",
      answer: "Første pakke leveres normalt innen 2 uker etter bestilling. Påfølgende abonnementspakker sendes automatisk slik at du ikke går tom. Levering skjer med Posten/HeltHjem direkte til din postkasse.",
      category: "shipping"
    },
    {
      question: "Hvordan fungerer betalingen?",
      answer: "Du mottar faktura med hver forsendelse. Denne har vanligvis 14 dagers betalingsfrist. Vi bruker eksterne partnere (Collectio/Finans2) for fakturaoppfølging, så det er viktig å betale innen fristen for å unngå purregebyr.",
      category: "payment"
    },
    {
      question: "Har jeg angrerett?",
      answer: "Ja, du har 14 dagers ubetinget angrerett på den første forsendelsen (velkomstpakken). For å benytte angreretten må pakken returneres uåpnet og i original emballasje sammen med utfylt angrerettskjema. Du må selv dekke returporto.",
      category: "subscription"
    },
    {
      question: "Kan jeg returnere senere pakker?",
      answer: "Angreretten gjelder kun ved inngåelse av avtalen (første pakke). De påfølgende pakkene i abonnementet er identiske ytelser som ikke utløser ny angrerett. Husk derfor å si opp innen fristen hvis du ikke ønsker flere pakker.",
      category: "subscription"
    },
    {
      question: "Hva gjør jeg ved adresseendring?",
      answer: "Det er viktig at du melder fra om ny adresse så snart som mulig til kundeservice@vitapura.no. Posten ettersender ikke automatisk pakker uten sporing, så du er selv ansvarlig for at vi har riktig adresse.",
      category: "shipping"
    },
    {
      question: "Er produktet trygt for alle?",
      answer: "Royal Tan er et trygt kosttilskudd produsert etter strenge norske standarder. Vi anbefaler likevel at gravide, ammende og personer under 18 år rådfører seg med lege før bruk. Det samme gjelder hvis du bruker reseptbelagte medisiner.",
      category: "product"
    }
  ];

  const filteredFaqs = faqs.filter(faq => {
    const matchesSearch = faq.question.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          faq.answer.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = activeCategory === "all" || faq.category === activeCategory;
    
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="min-h-screen bg-stone-50 font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <Header />
      
      <main className="pt-32 pb-20">
        
        {/* HERO SEARCH SECTION */}
        <section className="bg-[#1C1C1C] text-white py-16 md:py-24 px-4 text-center rounded-b-[3rem] shadow-xl mb-12">
          <div className="max-w-3xl mx-auto">
            <motion.h1 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-3xl md:text-5xl font-serif mb-6"
            >
              Hvordan kan vi hjelpe deg?
            </motion.h1>
            <motion.p 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="text-gray-400 mb-10 text-lg"
            >
              Søk i våre artikler eller velg en kategori nedenfor for å finne svar raskt.
            </motion.p>
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="relative max-w-xl mx-auto"
            >
              <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-gray-500">
                <Search size={20} />
              </div>
              <Input 
                type="text" 
                placeholder="Søk etter spørsmål (f.eks. 'oppsigelse', 'faktura')..." 
                className="pl-12 h-14 bg-white/10 border-white/10 text-white placeholder:text-gray-500 rounded-full focus-visible:ring-[#D4AF37] focus-visible:bg-white/20 transition-all text-lg"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </motion.div>
          </div>
        </section>

        <div className="container mx-auto px-4 max-w-5xl">
          
          {/* CATEGORY TABS */}
          <div className="flex flex-wrap justify-center gap-3 mb-12">
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={`
                  flex items-center gap-2 px-6 py-3 rounded-full text-sm font-bold transition-all duration-300 border
                  ${activeCategory === cat.id 
                    ? "bg-[#1C1C1C] text-white border-[#1C1C1C] shadow-lg scale-105" 
                    : "bg-white text-stone-600 border-stone-200 hover:border-[#D4AF37] hover:text-[#D4AF37]"
                  }
                `}
              >
                <cat.icon size={16} />
                {cat.label}
              </button>
            ))}
          </div>

          {/* FAQ LIST */}
          <div className="space-y-4 mb-20">
            {filteredFaqs.length > 0 ? (
              filteredFaqs.map((faq, index) => (
                <motion.div 
                  key={index}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-shadow"
                >
                  <button
                    onClick={() => setOpenFaqIndex(openFaqIndex === index ? null : index)}
                    className="w-full text-left px-6 py-5 flex justify-between items-center gap-4 hover:bg-stone-50 transition-colors"
                  >
                    <span className="font-bold text-[#1C1C1C] text-lg">{faq.question}</span>
                    {openFaqIndex === index ? (
                      <ChevronUp className="text-[#D4AF37] shrink-0" />
                    ) : (
                      <ChevronDown className="text-stone-400 shrink-0" />
                    )}
                  </button>
                  <AnimatePresence>
                    {openFaqIndex === index && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="px-6 pb-6 pt-2 text-stone-600 leading-relaxed border-t border-stone-100">
                          {faq.answer}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))
            ) : (
              <div className="text-center py-12 text-stone-500">
                <p>Ingen treff på søket ditt. Prøv et annet ord eller se kontaktinformasjon under.</p>
              </div>
            )}
          </div>

          {/* CONTACT INFO */}
          <div className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 rounded-3xl p-8 md:p-12 text-center">
            <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Fant du ikke svar?</h2>
            <p className="text-stone-600 mb-10 max-w-2xl mx-auto">
              Vårt kundeserviceteam står klare til å hjelpe deg. Vi svarer vanligvis innen 24 timer på hverdager.
            </p>
            
            <div className="grid md:grid-cols-2 gap-6 max-w-2xl mx-auto">
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform">
                <div className="w-12 h-12 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                  <Mail size={24} />
                </div>
                <div>
                  <h3 className="font-bold text-[#1C1C1C] mb-1">E-post</h3>
                  <a href="mailto:kundeservice@vitapura.no" className="text-stone-600 hover:text-[#D4AF37] underline decoration-[#D4AF37]/30 underline-offset-4">
                    kundeservice@vitapura.no
                  </a>
                  <p className="text-xs text-stone-400 mt-2">Best for oppsigelser & adresseendring</p>
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform">
                <div className="w-12 h-12 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                  <Phone size={24} />
                </div>
                <div>
                  <h3 className="font-bold text-[#1C1C1C] mb-1">Telefon</h3>
                  <a href="tel:+4737005923" className="text-stone-600 hover:text-[#D4AF37] font-mono text-lg">
                    +47 37 00 59 23
                  </a>
                  <p className="text-xs text-stone-400 mt-2">Man–Tors: 09:00–15:00</p>
                </div>
              </div>
            </div>
          </div>

        </div>
      </main>

      <Footer />
    </div>
  );
}
