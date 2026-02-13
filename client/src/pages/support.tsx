import { useState, useRef, useEffect } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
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
  FileText,
  AlertTriangle,
  RotateCcw
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import supportVideo1 from "@/assets/videos/support-hero-1.mp4";
import supportVideo2 from "@/assets/videos/support-hero-2.mp4";
import { PageContentSection } from "@/components/PageContentSection";
import supportVideo3 from "@/assets/videos/support-hero-3.mp4";
import supportVideo4 from "@/assets/videos/support-hero-4.mp4";

const heroVideos = [supportVideo1, supportVideo2, supportVideo3, supportVideo4];

export default function SupportPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string | null>("all");
  const [currentVideoIndex, setCurrentVideoIndex] = useState(0);
  const [nextVideoIndex, setNextVideoIndex] = useState(1);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const nextVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    
    const handleTimeUpdate = () => {
      if (video.duration - video.currentTime < 0.5 && !isTransitioning) {
        setIsTransitioning(true);
        nextVideoRef.current?.play().catch(() => {});
      }
    };
    
    const handleEnded = () => {
      setCurrentVideoIndex(nextVideoIndex);
      setNextVideoIndex((nextVideoIndex + 1) % heroVideos.length);
      setIsTransitioning(false);
    };
    
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('ended', handleEnded);
    return () => {
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('ended', handleEnded);
    };
  }, [nextVideoIndex, isTransitioning]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.play().catch(() => {});
    }
  }, [currentVideoIndex]);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  const categories = [
    { id: "all", label: "Alle temaer", icon: HelpCircle },
    { id: "subscription", label: "Abonnement", icon: RefreshCw },
    { id: "shipping", label: "Levering & Retur", icon: Truck },
    { id: "payment", label: "Betaling", icon: CreditCard },
    { id: "product", label: "Produktet", icon: FileText },
  ];

  const faqs = [
    {
      question: "Kan jeg bestille enkeltprodukt uten abonnement?",
      answer: "Produktene selges kun som abonnement, men uten bindingstid. Hvis du ikke ønsker flere pakker etter første bestilling, må du si opp innen 14 dager fra fakturadato.",
      category: "subscription"
    },
    {
      question: "Hvordan sier jeg opp abonnementet?",
      answer: "Oppsigelse må skje innen 14 dager etter fakturadato. Du kan si opp ved å sende e-post til support@vitapura.com. Ved for sen oppsigelse forplikter du deg til å motta neste planlagte levering før abonnementet opphører.",
      category: "subscription"
    },
    {
      question: "Jeg bestilte samme produkt to ganger, har jeg to abonnement?",
      answer: "Nei, det er kun mulig å ha ett abonnement per kunde, per produkt. Hvis du har registrert lik informasjon (navn, adresse, e-post, tlf) på begge bestillingene, vil systemet kun registrere ett aktivt abonnement.",
      category: "subscription"
    },
    {
      question: "Hvorfor fikk jeg en pakke etter jeg sa opp?",
      answer: "Vi har en oppsigelsesfrist på 14 dager etter fakturadato. Hvis oppsigelsen kom etter denne fristen, eller ordren allerede var klargjort for utsendelse, kan du motta en siste leveranse. Denne leveransen må betales i henhold til vilkårene.",
      category: "subscription"
    },
    {
      question: "Hvor lang er leveringstiden?",
      answer: "Første pakke har inntil 2 ukers leveringstid. Påfølgende pakker i abonnementet sendes ut med 80-90 dagers mellomrom (da hver pakke inneholder 90 dagers forbruk), slik at du mottar ny pakke før du går tom. Normal leveringstid etter utsendelse er 3-10 dager.",
      category: "shipping"
    },
    {
      question: "Jeg har ikke mottatt ordrebekreftelse?",
      answer: "Ordrebekreftelse sendes automatisk til e-posten du oppga. Sjekk spam/søppelpost. Hvis du kom til 'takk for kjøpet'-siden, er bestillingen registrert. Kontakt oss hvis du trenger en ny kopi.",
      category: "shipping"
    },
    {
      question: "Pakken kommer ikke frem, hva gjør jeg?",
      answer: "Hvis pakken ikke dukker opp, kan det skyldes at postkassen var full, låst eller dårlig merket. Du plikter å gi beskjed til oss om savnet leveranse innen rimelig tid, ellers vil betalingskravet opprettholdes. Sjekk også at du har registrert korrekt adresse.",
      category: "shipping"
    },
    {
      question: "Kan jeg angre kjøpet?",
      answer: "Du har 14 dagers ubetinget angrerett på den første forsendelsen. Pakken må returneres intakt i original emballasje, og du må dekke returporto. Angreretten gjelder kun ved avtaleinngåelse (første pakke), ikke på videre abonnementspakker.",
      category: "subscription"
    },
    {
      question: "Hvor sender jeg retur?",
      answer: "Returer sendes til: Vita Pura, Direct House Arendal AS, Bjørumsvegen 15, 4820 Froland. Husk at retur av pakker utenfor angrerett (f.eks. ved nektet mottak eller uavhentet pakke) medfører et returgebyr på 150 kr.",
      category: "shipping"
    },
    {
      question: "Hvordan betaler jeg?",
      answer: "Faktura sendes alltid sammen med produktet. Betal innen forfallsdato for å unngå gebyrer.",
      category: "payment"
    },
    {
      question: "Adresseendring",
      answer: "Du må melde adresseendring til oss så raskt som mulig på support@vitapura.com. Kostnader ved forsendelser sendt til feil adresse (f.eks. portogebyr på 79 kr for ny utsendelse) må dekkes av deg som kunde.",
      category: "shipping"
    },
    {
      question: "Jeg har ikke fått svar på e-posten min?",
      answer: "Kundeservice svarer normalt innen 1-3 virkedager (mandag til fredag, kl. 09:00–15:00). Henvendelser registreres fra dato og tid de mottas, ikke når de blir besvart. Hvis du ikke har fått svar, vennligst sjekk følgende: 1) At du har sendt til riktig e-postadresse (support@vitapura.com) uten skrivefeil. 2) Sjekk spam- og søppelpostmappen din, da vårt svar kan ha havnet der. 3) Legg til support@vitapura.com som en godkjent avsender i din e-postklient.",
      category: "subscription"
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
      <SEOHead 
        title="Kundeservice og support - Royal Tan betakaroten"
        description="Finn svar på vanlige spørsmål om Royal Tan abonnement, levering, betaling og produktet. Kontakt vår kundeservice for personlig hjelp."
        keywords="Royal Tan kundeservice, betakaroten abonnement, oppsigelse, levering, retur, kontakt"
        canonicalPath="/support"
      />
      <Header />
      <main className="pt-32 pb-20">
        
        {/* HERO SEARCH SECTION */}
        <section className="bg-[#1C1C1C] text-white py-16 md:py-24 px-4 text-center rounded-b-[3rem] shadow-xl mb-12 relative overflow-hidden">
          {/* Video background with crossfade */}
          <div className="absolute inset-0 overflow-hidden">
            <video
              ref={videoRef}
              src={heroVideos[currentVideoIndex]}
              muted
              playsInline
              autoPlay
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${isTransitioning ? 'opacity-0' : 'opacity-30'}`}
            />
            <video
              ref={nextVideoRef}
              src={heroVideos[nextVideoIndex]}
              muted
              playsInline
              preload="auto"
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${isTransitioning ? 'opacity-30' : 'opacity-0'}`}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/60 via-[#1C1C1C]/40 to-[#1C1C1C]/80" />
          </div>

          <div className="max-w-3xl mx-auto relative z-10">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="inline-flex items-center gap-2 bg-[#D4AF37]/20 text-[#D4AF37] px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest mb-6"
            >
              <HelpCircle size={14} />
              <span>Kundesenter</span>
            </motion.div>

            <motion.h1 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="text-3xl md:text-5xl font-serif mb-6 leading-tight"
            >
              Hvordan kan vi hjelpe deg?
            </motion.h1>
            <motion.p 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="text-stone-300 mb-10 text-lg max-w-xl mx-auto"
            >
              Søk i våre artikler eller velg en kategori nedenfor for å finne svar på dine spørsmål om abonnement, levering og produkt.
            </motion.p>
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="relative max-w-xl mx-auto"
            >
              <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-stone-500">
                <Search size={20} />
              </div>
              <Input 
                type="text" 
                placeholder="Søk etter spørsmål (f.eks. 'oppsigelse', 'faktura')..." 
                className="pl-12 h-14 bg-white/10 border-white/10 text-white placeholder:text-stone-500 rounded-full focus-visible:ring-[#D4AF37] focus-visible:bg-white/20 transition-all text-lg shadow-2xl backdrop-blur-sm"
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
          <div className="space-y-4 mb-20 min-h-[400px]">
            {filteredFaqs.length > 0 ? (
              filteredFaqs.map((faq, index) => (
                <motion.div 
                  key={index}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-shadow group"
                >
                  <button
                    onClick={() => setOpenFaqIndex(openFaqIndex === index ? null : index)}
                    className="w-full text-left px-6 py-5 flex justify-between items-center gap-4 hover:bg-stone-50 transition-colors"
                  >
                    <span className="font-bold text-[#1C1C1C] text-lg group-hover:text-[#D4AF37] transition-colors">{faq.question}</span>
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
                        <div className="px-6 pb-6 pt-2 text-stone-600 leading-relaxed border-t border-stone-100 max-w-3xl">
                          {faq.answer}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))
            ) : (
              <div className="text-center py-12 bg-white rounded-3xl border border-dashed border-stone-300">
                <div className="w-16 h-16 bg-stone-100 rounded-full flex items-center justify-center mx-auto mb-4 text-stone-400">
                  <Search size={24} />
                </div>
                <h3 className="text-lg font-bold text-[#1C1C1C] mb-2">Ingen treff</h3>
                <p className="text-stone-500">Vi fant ingen artikler som matchet søket ditt. Prøv et annet nøkkelord.</p>
              </div>
            )}
          </div>

          {/* IMPORTANT NOTICES */}
          <div className="grid md:grid-cols-2 gap-6 mb-20">
            <div className="bg-amber-50 border border-amber-100 rounded-2xl p-6 flex gap-4">
              <AlertTriangle className="text-amber-600 shrink-0 mt-1" />
              <div>
                <h3 className="font-bold text-amber-900 mb-1">Angrerett & Retur</h3>
                <p className="text-sm text-amber-800/80 leading-relaxed">Du har 14 dagers angrerett på første pakke. Videre forsendelser har ingen angrerett, og retur av disse uten avtale medfører gebyrer i henhold til vilkår.</p>
              </div>
            </div>
            <div className="bg-blue-50 border border-blue-100 rounded-2xl p-6 flex gap-4">
              <RotateCcw className="text-blue-600 shrink-0 mt-1" />
              <div>
                <h3 className="font-bold text-blue-900 mb-1">Oppsigelsesfrist</h3>
                <p className="text-sm text-blue-800/80 leading-relaxed">
                  Husk å si opp abonnementet innen 14 dager etter fakturadato for å unngå neste forsendelse. Ingen bindingstid.
                </p>
              </div>
            </div>
          </div>

          {/* CONTACT INFO */}
          <div className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 rounded-3xl p-8 md:p-12 text-center relative overflow-hidden">
             {/* Decorative circles */}
            <div className="absolute -left-10 top-1/2 -translate-y-1/2 w-32 h-32 bg-[#D4AF37]/10 rounded-full blur-2xl" />
            <div className="absolute -right-10 top-1/2 -translate-y-1/2 w-32 h-32 bg-[#D4AF37]/10 rounded-full blur-2xl" />

            <div className="relative z-10">
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Fant du ikke svar?</h2>
              <p className="text-stone-600 mb-10 max-w-2xl mx-auto">
                Vårt kundeserviceteam står klare til å hjelpe deg. Vennligst ha kundenummeret ditt klart hvis henvendelsen gjelder en eksisterende ordre.
              </p>
              
              <div className="grid md:grid-cols-2 gap-6 max-w-2xl mx-auto">
                <div className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md">
                  <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                    <Mail size={28} />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Send oss en e-post</h3>
                    <a href="mailto:support@vitapura.com" className="text-stone-600 hover:text-[#D4AF37] underline decoration-[#D4AF37]/30 underline-offset-4 text-lg">
                      support@vitapura.com
                    </a>
                    <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide">Oppsigelser & Retur</p>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md">
                  <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                    <Phone size={28} />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Ring oss</h3>
                    <a href="tel:+4737005923" className="text-stone-600 hover:text-[#D4AF37] font-serif text-2xl font-bold">
                      37 00 59 23
                    </a>
                    <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide">Man–Tors: 09:00–15:00</p>
                  </div>
                </div>
              </div>
              
              <div className="mt-12 pt-8 border-t border-[#D4AF37]/10 text-xs text-stone-400">
                <p>Vita Pura AS • Bjørumsvegen 15, 4820 Froland • Org.nr: 919 511 427</p>
              </div>
            </div>
          </div>

        </div>
        <PageContentSection path="/support" />
      </main>
      <Footer />
    </div>
  );
}
