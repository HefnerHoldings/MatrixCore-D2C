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
  RotateCcw,
  ThumbsUp,
  ThumbsDown,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Clock,
  Package,
  Ban,
  ExternalLink,
  Loader2,
  Send,
  Lightbulb
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import supportVideo1 from "@/assets/videos/support-hero-1.mp4";
import supportVideo2 from "@/assets/videos/support-hero-2.mp4";
import { PageContentSection } from "@/components/PageContentSection";
import { faqs } from "@shared/faq-data";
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
  const [contactStep, setContactStep] = useState<"hidden" | "topic" | "question" | "revealed">("hidden");
  const [contactTopic, setContactTopic] = useState<string | null>(null);
  const [faqHelpful, setFaqHelpful] = useState<Record<number, boolean | null>>({});
  const [faqsOpened, setFaqsOpened] = useState(0);
  const contactRef = useRef<HTMLDivElement>(null);
  const [userQuestion, setUserQuestion] = useState("");
  const [isSearchingFaq, setIsSearchingFaq] = useState(false);
  const [faqMatchResult, setFaqMatchResult] = useState<{
    matched: boolean;
    faqIndex: number | null;
    faqQuestion: string | null;
    faqAnswer: string | null;
    aiSuggestion: string | null;
  } | null>(null);

  const categories = [
    { id: "all", label: "Alle temaer", icon: HelpCircle },
    { id: "subscription", label: "Abonnement", icon: RefreshCw },
    { id: "shipping", label: "Levering & Retur", icon: Truck },
    { id: "payment", label: "Betaling", icon: CreditCard },
    { id: "product", label: "Produktet", icon: FileText },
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
                  data-testid={`faq-item-${index}`}
                >
                  <button
                    onClick={() => {
                      const isOpening = openFaqIndex !== index;
                      setOpenFaqIndex(openFaqIndex === index ? null : index);
                      if (isOpening) setFaqsOpened(prev => prev + 1);
                    }}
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
                        <div className="px-6 pb-6 pt-2 border-t border-stone-100">
                          <p className="text-stone-600 leading-relaxed max-w-3xl mb-4">
                            {faq.answer}
                          </p>
                          <div className="flex items-center gap-3 pt-3 border-t border-stone-50">
                            <span className="text-xs text-stone-400">Var dette til hjelp?</span>
                            <button
                              onClick={() => setFaqHelpful(prev => ({ ...prev, [index]: true }))}
                              className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                                faqHelpful[index] === true 
                                  ? "bg-green-100 text-green-700 border border-green-200" 
                                  : "bg-stone-50 text-stone-500 hover:bg-green-50 hover:text-green-600 border border-stone-100"
                              }`}
                              data-testid={`button-faq-helpful-${index}`}
                            >
                              <ThumbsUp size={12} />
                              Ja
                            </button>
                            <button
                              onClick={() => {
                                setFaqHelpful(prev => ({ ...prev, [index]: false }));
                                setContactStep("topic");
                                setTimeout(() => contactRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 100);
                              }}
                              className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                                faqHelpful[index] === false 
                                  ? "bg-red-50 text-red-600 border border-red-200" 
                                  : "bg-stone-50 text-stone-500 hover:bg-red-50 hover:text-red-500 border border-stone-100"
                              }`}
                              data-testid={`button-faq-not-helpful-${index}`}
                            >
                              <ThumbsDown size={12} />
                              Nei
                            </button>
                          </div>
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

          {/* CONTACT SECTION — Progressive disclosure */}
          <div ref={contactRef} className="rounded-3xl overflow-hidden" data-testid="section-contact">
            
            {/* Step 0: "Fant du ikke svar?" gate */}
            {contactStep === "hidden" && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-stone-50 border border-stone-200 rounded-3xl p-8 md:p-12 text-center"
              >
                <div className="w-16 h-16 bg-stone-100 rounded-full flex items-center justify-center mx-auto mb-5">
                  <MessageCircle size={28} className="text-stone-400" />
                </div>
                <h2 className="text-2xl font-serif text-[#1C1C1C] mb-3" data-testid="text-contact-gate-title">Trenger du fortsatt hjelp?</h2>
                <p className="text-stone-500 mb-8 max-w-lg mx-auto">
                  De fleste spørsmål er besvart i spørsmål og svar ovenfor.
                  {faqsOpened === 0 && " Vi anbefaler å se gjennom dem først."}
                </p>

                {faqsOpened >= 2 ? (
                  <Button
                    onClick={() => setContactStep("topic")}
                    className="bg-[#1C1C1C] hover:bg-[#2C2C2C] text-white rounded-full px-8 py-3 font-medium"
                    data-testid="button-need-more-help"
                  >
                    Ja, jeg trenger mer hjelp
                    <ArrowRight size={16} className="ml-2" />
                  </Button>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-stone-400 flex items-center justify-center gap-1.5">
                      <Search size={12} />
                      Se gjennom noen spørsmål ovenfor først
                    </p>
                    <button
                      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                      className="text-sm text-[#D4AF37] hover:underline font-medium"
                      data-testid="button-scroll-to-faq"
                    >
                      Gå til spørsmål og svar ↑
                    </button>
                  </div>
                )}
              </motion.div>
            )}

            {/* Step 1: Choose topic */}
            {contactStep === "topic" && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 rounded-3xl p-8 md:p-12"
              >
                <div className="text-center mb-8">
                  <h2 className="text-2xl font-serif text-[#1C1C1C] mb-3" data-testid="text-contact-topic-title">Hva gjelder henvendelsen?</h2>
                  <p className="text-stone-500 max-w-lg mx-auto">
                    Velg tema slik at vi kan hjelpe deg raskere.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 max-w-3xl mx-auto">
                  {[
                    { id: "cancel", label: "Si opp abonnement", icon: Ban, desc: "Oppsigelse innen 14 dager etter fakturadato" },
                    { id: "delivery", label: "Levering & Sporing", icon: Package, desc: "Mangler pakke, feil adresse, sporingsinfo" },
                    { id: "return", label: "Retur & Angrerett", icon: RotateCcw, desc: "Returnere produkt, angrerettskjema" },
                    { id: "payment", label: "Betaling & Faktura", icon: CreditCard, desc: "Fakturaspørsmål, betalingsproblemer" },
                    { id: "product", label: "Produkt & Bruk", icon: FileText, desc: "Spørsmål om produktet, dosering" },
                    { id: "other", label: "Annet", icon: HelpCircle, desc: "Andre henvendelser" },
                  ].map((topic) => {
                    const Icon = topic.icon;
                    return (
                      <button
                        key={topic.id}
                        onClick={() => {
                          setContactTopic(topic.id);
                          setContactStep("question");
                          setFaqMatchResult(null);
                          setUserQuestion("");
                        }}
                        className="bg-white p-5 rounded-2xl border border-stone-200 hover:border-[#D4AF37]/40 hover:shadow-md transition-all text-left group flex flex-col gap-2"
                        data-testid={`button-topic-${topic.id}`}
                      >
                        <div className="w-10 h-10 bg-stone-100 group-hover:bg-[#D4AF37]/10 rounded-xl flex items-center justify-center transition-colors">
                          <Icon size={20} className="text-stone-400 group-hover:text-[#D4AF37] transition-colors" />
                        </div>
                        <h3 className="font-bold text-sm text-[#1C1C1C] group-hover:text-[#D4AF37] transition-colors">{topic.label}</h3>
                        <p className="text-xs text-stone-400 leading-relaxed">{topic.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* Step 2: Smart question form */}
            {contactStep === "question" && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white border border-stone-200 rounded-3xl p-8 md:p-12"
              >
                <div className="max-w-2xl mx-auto">
                  <div className="text-center mb-8">
                    <div className="w-14 h-14 bg-[#D4AF37]/10 rounded-full flex items-center justify-center mx-auto mb-4">
                      <Lightbulb size={24} className="text-[#D4AF37]" />
                    </div>
                    <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2" data-testid="text-question-step-title">
                      Beskriv hva du trenger hjelp med
                    </h2>
                    <p className="text-stone-500 text-sm max-w-lg mx-auto">
                      Skriv spørsmålet ditt, så sjekker vi om vi allerede har et svar til deg.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <textarea
                      value={userQuestion}
                      onChange={(e) => setUserQuestion(e.target.value)}
                      placeholder="F.eks. «Hvordan sier jeg opp abonnementet?» eller «Pakken min har ikke kommet»..."
                      className="w-full min-h-[120px] p-4 border border-stone-200 rounded-2xl text-[#1C1C1C] placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/30 focus:border-[#D4AF37]/50 resize-none text-sm leading-relaxed"
                      data-testid="textarea-user-question"
                    />

                    <div className="flex items-center justify-between gap-4">
                      <button
                        onClick={() => {
                          setContactStep("revealed");
                        }}
                        className="text-xs text-stone-400 hover:text-stone-600 transition-colors"
                        data-testid="button-skip-to-contact"
                      >
                        Gå direkte til kontaktinfo →
                      </button>

                      <Button
                        onClick={async () => {
                          if (userQuestion.trim().length < 3) return;
                          setIsSearchingFaq(true);
                          setFaqMatchResult(null);
                          try {
                            const res = await fetch("/api/support/faq-match", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ question: userQuestion.trim(), topic: contactTopic }),
                            });
                            const data = await res.json();
                            setFaqMatchResult(data);
                          } catch {
                            setFaqMatchResult({
                              matched: false,
                              faqIndex: null,
                              faqQuestion: null,
                              faqAnswer: null,
                              aiSuggestion: "Noe gikk galt. Du kan kontakte oss direkte nedenfor.",
                            });
                          } finally {
                            setIsSearchingFaq(false);
                          }
                        }}
                        disabled={userQuestion.trim().length < 3 || isSearchingFaq}
                        className="bg-[#1C1C1C] hover:bg-[#2C2C2C] text-white rounded-full px-6 py-3 font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                        data-testid="button-search-faq"
                      >
                        {isSearchingFaq ? (
                          <>
                            <Loader2 size={16} className="mr-2 animate-spin" />
                            Søker...
                          </>
                        ) : (
                          <>
                            <Send size={16} className="mr-2" />
                            Søk svar
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  <AnimatePresence mode="wait">
                    {isSearchingFaq && (
                      <motion.div
                        key="searching"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="mt-8 text-center py-8"
                      >
                        <Loader2 size={32} className="animate-spin text-[#D4AF37] mx-auto mb-3" />
                        <p className="text-stone-500 text-sm">Sjekker FAQ-en vår...</p>
                      </motion.div>
                    )}

                    {!isSearchingFaq && faqMatchResult?.matched && (
                      <motion.div
                        key="match-found"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="mt-8"
                      >
                        <div className="bg-green-50 border border-green-200 rounded-2xl p-6">
                          <div className="flex gap-3 mb-4">
                            <CheckCircle2 className="text-green-600 shrink-0 mt-0.5" size={20} />
                            <div>
                              <h3 className="font-bold text-green-900 text-sm mb-1">
                                {faqMatchResult.aiSuggestion || "Vi fant et svar som kan hjelpe deg!"}
                              </h3>
                            </div>
                          </div>
                          <div className="bg-white rounded-xl p-5 border border-green-100">
                            <h4 className="font-bold text-[#1C1C1C] mb-2 text-sm">{faqMatchResult.faqQuestion}</h4>
                            <p className="text-stone-600 text-sm leading-relaxed">{faqMatchResult.faqAnswer}</p>
                          </div>
                          <div className="flex items-center justify-between mt-5 pt-4 border-t border-green-100">
                            <span className="text-xs text-stone-500">Løste dette spørsmålet ditt?</span>
                            <div className="flex gap-2">
                              <button
                                onClick={() => {
                                  setFaqMatchResult(null);
                                  setUserQuestion("");
                                  setContactTopic(null);
                                  setContactStep("hidden");
                                  window.scrollTo({ top: 0, behavior: "smooth" });
                                }}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium bg-green-100 text-green-700 hover:bg-green-200 transition-colors"
                                data-testid="button-faq-match-helpful"
                              >
                                <ThumbsUp size={14} />
                                Ja, takk!
                              </button>
                              <button
                                onClick={() => setContactStep("revealed")}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors"
                                data-testid="button-faq-match-not-helpful"
                              >
                                Nei, kontakt oss
                              </button>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {!isSearchingFaq && faqMatchResult && !faqMatchResult.matched && (
                      <motion.div
                        key="no-match"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="mt-8"
                      >
                        <div className="bg-stone-50 border border-stone-200 rounded-2xl p-6 text-center">
                          <div className="w-12 h-12 bg-stone-100 rounded-full flex items-center justify-center mx-auto mb-3">
                            <MessageCircle size={20} className="text-stone-400" />
                          </div>
                          <p className="text-stone-600 text-sm mb-4">
                            {faqMatchResult.aiSuggestion || "Vi fant dessverre ikke svar på dette i vår FAQ."}
                          </p>
                          <Button
                            onClick={() => setContactStep("revealed")}
                            className="bg-[#1C1C1C] hover:bg-[#2C2C2C] text-white rounded-full px-6 py-3 font-medium text-sm"
                            data-testid="button-go-to-contact"
                          >
                            Se kontaktinformasjon
                            <ArrowRight size={14} className="ml-2" />
                          </Button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="mt-6 text-center">
                    <button
                      onClick={() => { setContactStep("topic"); setContactTopic(null); setFaqMatchResult(null); setUserQuestion(""); }}
                      className="text-xs text-stone-400 hover:text-stone-600 transition-colors"
                      data-testid="button-back-to-topic"
                    >
                      ← Endre tema
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* Step 3: Reveal contact info — topic-specific */}
            {contactStep === "revealed" && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 rounded-3xl p-8 md:p-12 relative overflow-hidden"
              >
                <div className="absolute -left-10 top-1/2 -translate-y-1/2 w-32 h-32 bg-[#D4AF37]/10 rounded-full blur-2xl" />
                <div className="absolute -right-10 top-1/2 -translate-y-1/2 w-32 h-32 bg-[#D4AF37]/10 rounded-full blur-2xl" />

                <div className="relative z-10">

                  {/* === CANCEL: e-post only === */}
                  {contactTopic === "cancel" && (
                    <>
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-amber-50 border border-amber-200 rounded-2xl p-6 mb-8 max-w-2xl mx-auto"
                      >
                        <div className="flex gap-3">
                          <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={20} />
                          <div>
                            <h3 className="font-bold text-amber-900 mb-1 text-sm">Viktig om oppsigelse</h3>
                            <p className="text-sm text-amber-800/80 leading-relaxed">
                              Oppsigelse må skje innen 14 dager etter fakturadato. Send en e-post med emne «Oppsigelse» til adressen nedenfor.
                            </p>
                          </div>
                        </div>
                      </motion.div>

                      <div className="text-center mb-8">
                        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2" data-testid="text-contact-revealed-title">Si opp abonnement via e-post</h2>
                        <p className="text-stone-500 text-sm max-w-lg mx-auto">
                          Ha kundenummeret ditt klart når du sender e-posten.
                        </p>
                      </div>

                      <div className="max-w-md mx-auto">
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.1 }}
                          className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md"
                        >
                          <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                            <Mail size={28} />
                          </div>
                          <div className="text-center">
                            <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Send e-post</h3>
                            <a href="mailto:support@vitapura.com?subject=Oppsigelse%20av%20abonnement" className="text-stone-600 hover:text-[#D4AF37] underline decoration-[#D4AF37]/30 underline-offset-4 text-lg" data-testid="link-email">
                              support@vitapura.com
                            </a>
                            <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide">Svar innen 1–3 virkedager</p>
                          </div>
                        </motion.div>
                      </div>
                    </>
                  )}

                  {/* === DELIVERY: e-post only === */}
                  {contactTopic === "delivery" && (
                    <>
                      <div className="text-center mb-8">
                        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2" data-testid="text-contact-revealed-title">Levering & Sporing</h2>
                        <p className="text-stone-500 text-sm max-w-lg mx-auto">
                          Send oss en e-post med ordrenummer eller kundenummer, så hjelper vi deg.
                        </p>
                      </div>

                      <div className="max-w-md mx-auto">
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.1 }}
                          className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md"
                        >
                          <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                            <Mail size={28} />
                          </div>
                          <div className="text-center">
                            <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Send e-post</h3>
                            <a href="mailto:support@vitapura.com?subject=Levering%2FSporing" className="text-stone-600 hover:text-[#D4AF37] underline decoration-[#D4AF37]/30 underline-offset-4 text-lg" data-testid="link-email">
                              support@vitapura.com
                            </a>
                            <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide">Svar innen 1–3 virkedager</p>
                          </div>
                        </motion.div>
                      </div>
                    </>
                  )}

                  {/* === RETURN: e-post only + returadresse + lenke === */}
                  {contactTopic === "return" && (
                    <>
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-blue-50 border border-blue-200 rounded-2xl p-6 mb-8 max-w-2xl mx-auto"
                      >
                        <div className="flex gap-3">
                          <RotateCcw className="text-blue-600 shrink-0 mt-0.5" size={20} />
                          <div>
                            <h3 className="font-bold text-blue-900 mb-1 text-sm">Returadresse</h3>
                            <p className="text-sm text-blue-800/80 leading-relaxed mb-2">
                              Vita Pura, Direct House Arendal AS, Bjørumsvegen 15, 4820 Froland. 
                              Angrerett gjelder kun for første pakke (14 dager). Retur uten avtale medfører gebyr på 150 kr.
                            </p>
                            <a href="/angrerett-retur" className="text-sm text-blue-700 hover:text-blue-900 font-medium underline underline-offset-2 inline-flex items-center gap-1" data-testid="link-angrerett">
                              Les mer om angrerett og retur →
                            </a>
                          </div>
                        </div>
                      </motion.div>

                      <div className="text-center mb-8">
                        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2" data-testid="text-contact-revealed-title">Retur & Angrerett</h2>
                        <p className="text-stone-500 text-sm max-w-lg mx-auto">
                          Send oss en e-post for å avtale retur.
                        </p>
                      </div>

                      <div className="max-w-md mx-auto">
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.1 }}
                          className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md"
                        >
                          <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                            <Mail size={28} />
                          </div>
                          <div className="text-center">
                            <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Send e-post</h3>
                            <a href="mailto:support@vitapura.com?subject=Retur%2FAngrerett" className="text-stone-600 hover:text-[#D4AF37] underline decoration-[#D4AF37]/30 underline-offset-4 text-lg" data-testid="link-email">
                              support@vitapura.com
                            </a>
                            <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide">Svar innen 1–3 virkedager</p>
                          </div>
                        </motion.div>
                      </div>
                    </>
                  )}

                  {/* === PAYMENT: Faktura info + Riverty contact === */}
                  {contactTopic === "payment" && (
                    <>
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-stone-50 border border-stone-200 rounded-2xl p-6 mb-6 max-w-2xl mx-auto"
                      >
                        <div className="flex gap-3">
                          <FileText className="text-stone-500 shrink-0 mt-0.5" size={20} />
                          <div>
                            <h3 className="font-bold text-[#1C1C1C] mb-1 text-sm">Om faktura</h3>
                            <p className="text-sm text-stone-600 leading-relaxed">
                              Fakturaen følger alltid med pakken og brukes som adressebærer. Trenger du en kopi av fakturaen, kan du kontakte oss på <a href="mailto:support@vitapura.com?subject=Kopi%20av%20faktura" className="text-[#D4AF37] hover:underline font-medium">support@vitapura.com</a>.
                            </p>
                          </div>
                        </div>
                      </motion.div>

                      <div className="text-center mb-8">
                        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2" data-testid="text-contact-revealed-title">Betaling & Faktura</h2>
                        <p className="text-stone-500 text-sm max-w-lg mx-auto">
                          Har du spørsmål om betaling? Kontakt vår fakturapartner Riverty direkte.
                        </p>
                      </div>

                      <div className="grid md:grid-cols-2 gap-6 max-w-2xl mx-auto">
                        <motion.div
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.1 }}
                          className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md"
                        >
                          <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                            <Mail size={28} />
                          </div>
                          <div className="text-center">
                            <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">E-post til Riverty</h3>
                            <a href="mailto:kundeservice@riverty.no" className="text-stone-600 hover:text-[#D4AF37] underline decoration-[#D4AF37]/30 underline-offset-4 text-lg" data-testid="link-riverty-email">
                              kundeservice@riverty.no
                            </a>
                            <p className="text-xs text-stone-400 mt-2 leading-relaxed">Oppgi faktura- og kundenummer</p>
                          </div>
                        </motion.div>

                        <motion.div
                          initial={{ opacity: 0, x: 20 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.2 }}
                          className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md"
                        >
                          <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                            <Phone size={28} />
                          </div>
                          <div className="text-center">
                            <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Ring Riverty</h3>
                            <a href="tel:+4722878970" className="text-stone-600 hover:text-[#D4AF37] font-serif text-2xl font-bold" data-testid="link-riverty-phone">
                              22 87 89 70
                            </a>
                            <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide flex items-center justify-center gap-1">
                              <Clock size={10} />
                              Man–Fre: 09:00–16:00
                            </p>
                          </div>
                        </motion.div>
                      </div>

                      <div className="mt-6 text-center">
                        <a
                          href="https://www.riverty.com/no-no/help/hjelp-norge/kontakt-kundestotte/annen-faktura-eller-betaling/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-[#D4AF37] transition-colors"
                          data-testid="link-riverty-site"
                        >
                          Besøk Riverty for oppdatert kontaktinformasjon
                          <ExternalLink size={12} />
                        </a>
                      </div>
                    </>
                  )}

                  {/* === PRODUCT & OTHER: e-post + telefon === */}
                  {(contactTopic === "product" || contactTopic === "other") && (
                    <>
                      <div className="text-center mb-8">
                        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-2" data-testid="text-contact-revealed-title">
                          {contactTopic === "product" ? "Produkt & Bruk" : "Kontakt kundeservice"}
                        </h2>
                        <p className="text-stone-500 text-sm max-w-lg mx-auto">
                          Du kan nå oss på både e-post og telefon.
                        </p>
                      </div>

                      <div className="grid md:grid-cols-2 gap-6 max-w-2xl mx-auto">
                        <motion.div
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.1 }}
                          className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md"
                        >
                          <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                            <Mail size={28} />
                          </div>
                          <div className="text-center">
                            <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Send e-post</h3>
                            <a href={`mailto:support@vitapura.com?subject=${encodeURIComponent(
                              contactTopic === "product" ? "Produktspørsmål" : "Henvendelse"
                            )}`} className="text-stone-600 hover:text-[#D4AF37] underline decoration-[#D4AF37]/30 underline-offset-4 text-lg" data-testid="link-email">
                              support@vitapura.com
                            </a>
                            <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide">Svar innen 1–3 virkedager</p>
                          </div>
                        </motion.div>

                        <motion.div
                          initial={{ opacity: 0, x: 20 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: 0.2 }}
                          className="bg-white p-8 rounded-2xl shadow-sm border border-[#D4AF37]/10 flex flex-col items-center gap-4 hover:scale-[1.02] transition-transform hover:shadow-md"
                        >
                          <div className="w-14 h-14 bg-[#D4AF37]/10 text-[#D4AF37] rounded-full flex items-center justify-center">
                            <Phone size={28} />
                          </div>
                          <div className="text-center">
                            <h3 className="font-bold text-[#1C1C1C] text-lg mb-1">Ring oss</h3>
                            <a href="tel:+4737005923" className="text-stone-600 hover:text-[#D4AF37] font-serif text-2xl font-bold" data-testid="link-phone">
                              37 00 59 23
                            </a>
                            <p className="text-xs text-stone-400 mt-2 font-medium uppercase tracking-wide flex items-center justify-center gap-1">
                              <Clock size={10} />
                              Man–Tors: 09:00–15:00
                            </p>
                          </div>
                        </motion.div>
                      </div>
                    </>
                  )}

                  <div className="mt-8 text-center">
                    <button
                      onClick={() => { setContactStep("topic"); setContactTopic(null); }}
                      className="text-xs text-stone-400 hover:text-stone-600 transition-colors"
                      data-testid="button-change-topic"
                    >
                      ← Endre tema
                    </button>
                  </div>
                  
                  <div className="mt-8 pt-6 border-t border-[#D4AF37]/10 text-xs text-stone-400 text-center">
                    <p>Vita Pura AS • Bjørumsvegen 15, 4820 Froland • Org.nr: 919 511 427</p>
                  </div>
                </div>
              </motion.div>
            )}
          </div>

        </div>
        <PageContentSection path="/support" />
      </main>
      <Footer />
    </div>
  );
}
