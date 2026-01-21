import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "wouter";
import { 
  CheckCircle, 
  Package, 
  Truck, 
  ChevronDown, 
  ChevronUp, 
  Mail, 
  Phone, 
  ExternalLink,
  ArrowRight,
  ShieldCheck,
  Calendar,
  Clock
} from "lucide-react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";

import optisleepImg from "@assets/OS_bottle_takk_for_kjøpet2_1769027630102.png";
import royalBurnerImg from "@assets/RB_bottle_takk_for_kjøpet_1769027666999.png";
import alphaManImg from "@assets/image_1768787548547.png";
import beachBgImg from "@assets/generated_images/beach_sunbathing_summer_paradise.png";
import contactBgImg from "@assets/generated_images/golden_sunset_beach_paradise.png";

const nutritionData = [
  { name: "Kollagen", amount: "300mg", dv: "/" },
  { name: "Vitamin C", amount: "200mg", dv: "250%" },
  { name: "Kolinbitartrat", amount: "83mg", dv: "/" },
  { name: "Lecithin", amount: "40mg", dv: "/" },
  { name: "Betakaroten", amount: "20mg", dv: "/" },
  { name: "Vitamin B3", amount: "16mg", dv: "100%" },
  { name: "Vitamin E", amount: "12mg", dv: "100%" },
  { name: "Sink", amount: "10mg", dv: "100%" },
  { name: "Vitamin B5", amount: "6mg", dv: "100%" },
  { name: "Mangan", amount: "2mg", dv: "100%" },
  { name: "Piperin", amount: "1.5mg", dv: "/" },
  { name: "Vitamin B6", amount: "1,4mg", dv: "100%" },
  { name: "Vitamin B2", amount: "1,4mg", dv: "100%" },
  { name: "Vitamin B1", amount: "1,1mg", dv: "100%" },
  { name: "Kobber", amount: "1mg", dv: "100%" },
  { name: "Folsyre", amount: "200µg", dv: "100%" },
  { name: "Biotin", amount: "200µg", dv: "100%" },
  { name: "Selen", amount: "100µg", dv: "100%" },
  { name: "Jod", amount: "100µg", dv: "100%" },
  { name: "Krom", amount: "40µg", dv: "100%" },
  { name: "Vitamin B12", amount: "10µg", dv: "100%" },
];

const crossSellProducts = [
  {
    id: "optisleep",
    name: "OptiSleep",
    tagline: "Raskere innsovning og bedre søvnkvalitet",
    description: "Naturlig søvnstøtte med melatonin og ashwagandha.",
    image: optisleepImg,
    link: "https://optisleep.no",
  },
  {
    id: "royal-burner",
    name: "Royal Burner",
    tagline: "Mindre sult, søtsug & cravings",
    description: "Naturlig kosttilskudd som demper sultfølelsen.",
    image: royalBurnerImg,
    link: "https://royalburner.no",
  },
  {
    id: "alphaman",
    name: "Alpha Man",
    tagline: "Overskudd i hverdagen, økt kraft og prestasjon",
    description: "Komplett multivitamin med alt en mann trenger.",
    image: alphaManImg,
    link: "https://alphaman.no",
  },
];

const faqItems = [
  {
    q: "Jeg er ikke så interessert i abonnement, kan jeg bestille enkelt produkt?",
    a: "Ja, du kan når som helst avslutte abonnementet ditt etter første levering. Du kan også kontakte kundeservice for å gjøre en enkeltbestilling.",
  },
  {
    q: "Kan jeg slå sammen flere produkter?",
    a: "Ja, du kan kombinere flere produkter fra vårt sortiment. Kontakt kundeservice for å legge til flere produkter i ditt abonnement.",
  },
  {
    q: "Hvordan bestiller jeg og hvor lang tid tar det?",
    a: "Bestill enkelt på nettsiden vår. Leveringstid er normalt 2-4 virkedager med Posten.",
  },
  {
    q: "Jeg har ikke fått min ordrebekreftelse, har dere registrert bestillingen min?",
    a: "Sjekk søppelpost-mappen din. Hvis du ikke finner bekreftelsen, kontakt kundeservice med ditt telefonnummer så hjelper vi deg.",
  },
  {
    q: "Jeg bestiller regelmessig flere produkter. Har jeg rett til abonnementsrabatt på alle?",
    a: "Ja, alle produkter i abonnementet ditt får automatisk abonnementsrabatt på hver levering.",
  },
  {
    q: "Hvor får jeg pakken? Hvor lang tid tar leveransen? Hvordan varsles jeg om pakkelevering?",
    a: "Pakken sendes til adressen du oppga ved bestilling. Du mottar SMS og e-post med sporingsinformasjon når pakken sendes.",
  },
  {
    q: "Hvordan betaler jeg for produktet?",
    a: "Vi tilbyr betaling via Klarna, kort og Vipps. Du kan velge å betale direkte eller benytte Klarnas delbetaling.",
  },
];

export default function TakkPage() {
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    nutrition: false,
    ingredients: false,
    usage: false,
  });
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);

  const params = new URLSearchParams(window.location.search);
  const orderId = params.get("orderId");

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }));
  };

  const getEstimatedDelivery = () => {
    const today = new Date();
    const minDate = new Date(today);
    const maxDate = new Date(today);
    minDate.setDate(today.getDate() + 3);
    maxDate.setDate(today.getDate() + 5);
    
    const formatDate = (d: Date) => d.toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "long",
    });
    
    return `${formatDate(minDate)} - ${formatDate(maxDate)}`;
  };

  return (
    <div className="min-h-screen bg-[#F5F2ED]">
      <Header />
      <main>
        {/* Hero Section */}
        <section 
          className="relative text-white pt-32 pb-16 overflow-hidden" 
          data-testid="section-thank-you-hero"
          style={{
            backgroundImage: `url(${beachBgImg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'top'
          }}
        >
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/40 to-black/60"></div>
          <div className="container mx-auto px-4 text-center relative z-10 mt-[25px] mb-[25px]">
            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="text-4xl md:text-5xl font-serif mb-4"
              data-testid="text-thank-you-title"
            >
              Takk for handelen!
            </motion.h1>
            
            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="text-lg text-stone-300 max-w-2xl mx-auto mb-6"
            >
              Din ordre er mottatt og vil bli behandlet så raskt som mulig. Du har bestilt et produkt på abonnement, så du vil motta flere pakker hvert kvartal.
            </motion.p>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.4 }}
              className="flex flex-wrap items-center justify-center gap-6 text-sm"
            >
              <div className="flex items-center gap-2">
                <Truck size={18} className="text-[#D4AF37]" />
                <span>Estimert levering: {getEstimatedDelivery()}</span>
              </div>
              <div className="flex items-center gap-2">
                <Package size={18} className="text-[#D4AF37]" />
                <span>Leveres med Posten</span>
              </div>
            </motion.div>

            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5 }}
              className="mt-8 text-sm text-stone-400"
            >
              Har du spørsmål? Kontakt oss på{" "}
              <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline" data-testid="link-contact-support">
                support@vitapura.com
              </a>
            </motion.p>
          </div>
        </section>

        {/* Order Confirmation & Shipping Info Section */}
        <section className="py-12 bg-white" data-testid="section-order-info">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto grid md:grid-cols-2 gap-8">
              {/* Order Confirmation */}
              <div className="bg-[#F5F2ED] rounded-xl p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 bg-[#D4AF37]/20 rounded-full flex items-center justify-center">
                    <Mail size={20} className="text-[#D4AF37]" />
                  </div>
                  <h3 className="font-serif text-lg text-[#1C1C1C]">Ordrebekreftelse</h3>
                </div>
                <p className="text-sm text-stone-600 mb-4">
                  Du vil motta en ordrebekreftelse på e-post til adressen du oppga ved bestilling. 
                  Ordrebekreftelsen inneholder alle detaljer om din bestilling.
                </p>
                <p className="text-sm text-stone-500 bg-white/50 p-3 rounded-lg border border-stone-200">
                  <strong>Tips:</strong> Hvis du ikke mottar ordrebekreftelsen innen kort tid, 
                  sjekk søppelpost-mappen din. Ved problemer, kontakt kundeservice på{" "}
                  <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline">
                    support@vitapura.com
                  </a>
                </p>
              </div>

              {/* Shipping Information */}
              <div className="bg-[#F5F2ED] rounded-xl p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 bg-[#D4AF37]/20 rounded-full flex items-center justify-center">
                    <Truck size={20} className="text-[#D4AF37]" />
                  </div>
                  <h3 className="font-serif text-lg text-[#1C1C1C]">Leveringsinformasjon</h3>
                </div>
                <div className="space-y-3 text-sm text-stone-600">
                  <div className="flex items-start gap-3">
                    <CheckCircle size={16} className="text-emerald-500 mt-0.5 shrink-0" />
                    <p>Din første ordre sendes normalt innen slutten av uken.</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <CheckCircle size={16} className="text-emerald-500 mt-0.5 shrink-0" />
                    <p>Levering tar vanligvis 3-5 virkedager etter sending, avhengig av hvor du bor.</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <Calendar size={16} className="text-[#D4AF37] mt-0.5 shrink-0" />
                    <p><strong>Påfølgende leveringer:</strong> Første ordinære forsendelse sendes ca. 1 måned etter velkomsttilbudet. Deretter mottar du ny pakke hver 3. måned som avtalt.</p>
                  </div>
                </div>
                <p className="text-xs text-stone-500 mt-4">
                  Hvis pakken ikke ankommer som planlagt, kontakt kundeservice på{" "}
                  <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline">
                    support@vitapura.com
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Cross-sell Section */}
        <section className="py-12 bg-white" data-testid="section-crosssell">
          <div className="container mx-auto px-4">
            <p className="text-center text-[#D4AF37] text-sm mb-2">Vita Pura - Helse er livets viktigste investering</p>
            <h2 className="text-2xl font-serif text-center text-[#1C1C1C] mb-8">
              Du er kanskje også interessert i:
            </h2>
            
            <div className="grid md:grid-cols-3 gap-6 max-w-5xl mx-auto">
              {crossSellProducts.map((product) => (
                <motion.div
                  key={product.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-[#F5F2ED] rounded-xl p-6 text-center"
                  data-testid={`card-crosssell-${product.id}`}
                >
                  <div className="w-40 h-48 mx-auto mb-4 bg-white rounded-lg overflow-hidden p-2">
                    <img
                      src={product.image}
                      alt={product.name}
                      className="w-full h-full object-contain"
                      data-testid={`img-crosssell-${product.id}`}
                    />
                  </div>
                  <h3 className="font-serif text-lg text-[#1C1C1C] mb-1">{product.name}</h3>
                  <p className="text-sm text-stone-600 mb-4">{product.tagline}</p>
                  <a
                    href={product.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-[#D4AF37] hover:underline text-sm font-medium"
                    data-testid={`link-crosssell-${product.id}`}
                  >
                    Les mer <ExternalLink size={14} />
                  </a>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Order Summary Section */}
        <section className="py-12 bg-[#F5F2ED]" data-testid="section-order-summary">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto">
              <h2 className="font-serif text-2xl text-[#1C1C1C] text-center mb-8">Ordresammendrag</h2>
              
              <div className="grid lg:grid-cols-2 gap-8">
                {/* Order Details */}
                <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-order-details">
                  <h3 className="font-serif text-lg text-[#1C1C1C] mb-4">Ordredetaljer</h3>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-stone-500">Ordrenummer:</span>
                      <span className="font-mono text-[#1C1C1C]" data-testid="text-order-reference">
                        #{orderId ? orderId.slice(0, 12).toUpperCase() : "RT50011283MQ"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Bestillingsdato:</span>
                      <span className="text-[#1C1C1C]">{new Date().toLocaleDateString("nb-NO")} kl. {new Date().toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Status:</span>
                      <span className="text-emerald-600 font-medium" data-testid="text-order-status">Mottatt</span>
                    </div>
                    <div className="border-t border-stone-100 pt-3 mt-3">
                      <p className="text-stone-500 mb-2">Kontaktinformasjon:</p>
                      <p className="text-[#1C1C1C]">Telefonnummer og e-post oppgitt ved bestilling</p>
                    </div>
                    <div className="border-t border-stone-100 pt-3 mt-3">
                      <p className="text-stone-500 mb-2">Betalingsmetode:</p>
                      <p className="text-[#1C1C1C]">Faktura – betal når du mottar varen</p>
                    </div>
                  </div>
                </div>

                {/* Pricing Breakdown */}
                <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-pricing">
                  <h3 className="font-serif text-lg text-[#1C1C1C] mb-4">Din bestilling</h3>
                  <div className="space-y-3">
                    <div className="flex items-start gap-4 pb-4 border-b border-stone-100">
                      <div className="w-20 h-24 bg-[#F5F2ED] rounded-lg flex items-center justify-center flex-shrink-0 p-2">
                        <img src="/royal-tan-bottle.png" alt="Royal Tan" className="w-full h-full object-contain" onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.parentElement!.innerHTML = '<div class="text-[#D4AF37] font-serif text-xs text-center">ROYAL<br/>TAN</div>'; }} />
                      </div>
                      <div className="flex-1 text-sm">
                        <p className="font-medium text-[#1C1C1C]">ROYAL TAN</p>
                        <p className="text-stone-500">1 Måneds forbruk (60 tabletter)</p>
                        <p className="text-[#D4AF37] mt-1">
                          Velkomsttilbud: 40% rabatt på 1. pakke
                        </p>
                      </div>
                    </div>
                    
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-stone-500">Tilbudspris</span>
                        <div className="text-right">
                          <span className="text-[#1C1C1C]">kr 179,00</span>
                          <p className="text-stone-400 line-through text-xs">ordinærpris kr 299,00</p>
                        </div>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-stone-500">Fraktkost</span>
                        <span className="text-[#1C1C1C]">kr 49,00</span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-stone-100 font-bold">
                        <span className="text-[#1C1C1C]">Totalbeløp</span>
                        <span className="text-[#1C1C1C]" data-testid="text-order-total">kr 228,00</span>
                      </div>
                    </div>

                    <div className="border-t border-stone-100 pt-3 mt-3 space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-stone-500">Forventet leveringsdato:</span>
                        <span className="text-[#1C1C1C]">{getEstimatedDelivery()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-stone-500">Første ordinære forsendelse:</span>
                        <span className="text-[#1C1C1C]">
                          {(() => {
                            const d = new Date();
                            d.setMonth(d.getMonth() + 1);
                            return d.toLocaleDateString("nb-NO");
                          })()}
                        </span>
                      </div>
                      <p className="text-xs text-stone-500 mt-2">
                        Deretter sendes ny pakke hver 3. måned.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Nutrition & Product Info */}
        <section className="py-12 bg-white" data-testid="section-nutrition">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto grid lg:grid-cols-3 gap-6">
              {/* Nutrition Content */}
              <div className="bg-[#F5F2ED] rounded-xl overflow-hidden">
                <button
                  onClick={() => toggleSection("nutrition")}
                  className="w-full p-4 flex items-center justify-between text-left"
                  data-testid="button-toggle-nutrition"
                >
                  <h3 className="font-serif text-lg text-[#1C1C1C]">Næringsinnhold</h3>
                  {expandedSections.nutrition ? (
                    <ChevronUp size={20} className="text-[#D4AF37]" />
                  ) : (
                    <ChevronDown size={20} className="text-[#D4AF37]" />
                  )}
                </button>
                {expandedSections.nutrition && (
                  <div className="px-4 pb-4">
                    <p className="text-xs text-stone-500 mb-3">Innhold per daglig dose (2 tabletter):</p>
                    <div className="space-y-1 text-sm max-h-64 overflow-y-auto">
                      {nutritionData.map((item, idx) => (
                        <div key={idx} className="flex justify-between py-1 border-b border-stone-200 last:border-0">
                          <span className="text-stone-700">{item.name}</span>
                          <span className="text-stone-600">{item.amount}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Full Ingredients */}
              <div className="bg-[#F5F2ED] rounded-xl overflow-hidden">
                <button
                  onClick={() => toggleSection("ingredients")}
                  className="w-full p-4 flex items-center justify-between text-left"
                  data-testid="button-toggle-ingredients"
                >
                  <h3 className="font-serif text-lg text-[#1C1C1C]">Full ingrediensliste</h3>
                  {expandedSections.ingredients ? (
                    <ChevronUp size={20} className="text-[#D4AF37]" />
                  ) : (
                    <ChevronDown size={20} className="text-[#D4AF37]" />
                  )}
                </button>
                {expandedSections.ingredients && (
                  <div className="px-4 pb-4 text-sm text-stone-600 leading-relaxed">
                    <p className="mb-2">
                      <strong>Aktive ingredienser:</strong> kollagen (storfe), L-askorbinsyre (vitamin C), 
                      naturlig betakaroten, kolinbitartrat, lecithinpulver, sinksitrat, nikotinamid, 
                      D-alfa-tokoferylsuccinatsyre, natriumselenitt, kalsiumpantotenat, mangansulfat, 
                      kobbersulfat, pyridoksinhydroklorid, sort pepperekstrakt (Piperin), riboflavin, 
                      tiaminhydroklorid, cyanocobalamin, krom picolinate, folsyre, D-biotin, Kaliumjodid.
                    </p>
                    <p className="mb-2">
                      <strong>Andre ingredienser:</strong> Fyllstoffer, fargestoffer (svart gulrotjuicepulver, 
                      gurkemeieekstrakt), klumpeforebyggende midler.
                    </p>
                    <p><strong>Allergener:</strong> Ingen.</p>
                  </div>
                )}
              </div>

              {/* Usage */}
              <div className="bg-[#F5F2ED] rounded-xl overflow-hidden">
                <button
                  onClick={() => toggleSection("usage")}
                  className="w-full p-4 flex items-center justify-between text-left"
                  data-testid="button-toggle-usage"
                >
                  <h3 className="font-serif text-lg text-[#1C1C1C]">Anbefalt bruk</h3>
                  {expandedSections.usage ? (
                    <ChevronUp size={20} className="text-[#D4AF37]" />
                  ) : (
                    <ChevronDown size={20} className="text-[#D4AF37]" />
                  )}
                </button>
                {expandedSections.usage && (
                  <div className="px-4 pb-4 text-sm text-stone-600 leading-relaxed">
                    <p className="mb-2">
                      Anbefalt daglig dose: 2 tabletter. Tas med mat. Anbefalt daglig dose bør ikke overskrides.
                    </p>
                    <p className="mb-2">
                      Boksen inneholder 60 tabletter som tilsvarer en måneds forbruk.
                    </p>
                    <p className="text-xs text-stone-500 mt-3">
                      Kosttilskudd skal ikke brukes som erstatning for et variert kosthold og en sunn livsstil.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Trust Signals */}
        <section className="py-12 bg-[#F5F2ED]" data-testid="section-trust">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto">
              <div className="bg-white rounded-xl p-6 shadow-sm">
                <h3 className="font-serif text-xl text-[#1C1C1C] text-center mb-6">
                  Trygg Handel – Trygt Fremt
                </h3>
                
                <div className="flex flex-wrap items-center justify-center gap-8 mb-6">
                  <div className="flex items-center gap-2">
                    <div className="bg-[#00A3E0] text-white font-bold px-3 py-1 rounded text-sm">
                      RIVERTY
                    </div>
                  </div>
                  <span className="text-stone-400 text-sm">av</span>
                  <div className="flex items-center gap-2">
                    <div className="bg-green-600 text-white font-bold px-3 py-1 rounded text-sm flex items-center gap-1">
                      <ShieldCheck size={14} />
                      postbetalt
                    </div>
                  </div>
                </div>

                <p className="text-sm text-stone-600 text-center mb-6 max-w-2xl mx-auto">
                  Royal Tan selges betryggande gjennom Riverty Norways AS per dag 14-dagers betalingsfrist med fakturatyje. Faktura hadde som og trygt være Send.
                  Med abonnett angående rabatt og Mange, mottar regelmessig faste Royal Tan til av-4 uker og 1 måned opsi for.
                </p>

                <div className="text-center mb-6">
                  <a href="https://riverty.no" target="_blank" rel="noopener noreferrer" className="text-[#D4AF37] hover:underline text-sm">
                    https://riverty.no
                  </a>
                </div>
                
                <div className="grid sm:grid-cols-3 gap-6 text-center border-t border-stone-100 pt-6">
                  <div className="flex flex-col items-center">
                    <div className="w-12 h-12 bg-[#F5F2ED] rounded-full flex items-center justify-center mb-3">
                      <ShieldCheck size={24} className="text-[#D4AF37]" />
                    </div>
                    <p className="text-sm font-medium text-[#1C1C1C]">Trygg betaling</p>
                    <p className="text-xs text-stone-500">Med Klarna og kort</p>
                  </div>
                  
                  <div className="flex flex-col items-center">
                    <div className="w-12 h-12 bg-[#F5F2ED] rounded-full flex items-center justify-center mb-3">
                      <Truck size={24} className="text-[#D4AF37]" />
                    </div>
                    <p className="text-sm font-medium text-[#1C1C1C]">Rask levering</p>
                    <p className="text-xs text-stone-500">3-5 virkedager</p>
                  </div>
                  
                  <div className="flex flex-col items-center">
                    <div className="w-12 h-12 bg-[#F5F2ED] rounded-full flex items-center justify-center mb-3">
                      <Clock size={24} className="text-[#D4AF37]" />
                    </div>
                    <p className="text-sm font-medium text-[#1C1C1C]">Ingen bindingstid</p>
                    <p className="text-xs text-stone-500">Avslutt når som helst</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Returns Info */}
        <section className="py-12 bg-white" data-testid="section-returns">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto">
              <div className="bg-[#F5F2ED] rounded-xl p-6">
                <h3 className="font-serif text-xl text-[#1C1C1C] mb-4">
                  Informasjon om Angrerett
                </h3>
                <p className="text-sm text-stone-600 leading-relaxed mb-4">
                  Du har angrerett på produktet i 14 dager etter at du mottok forsendelsen. 
                  Dersom du ønsker å benytte angreretten, ta kontakt med vår kundeservice. 
                  Produktet må returneres uåpnet og i original emballasje.
                </p>
                <Link
                  href="/angrerett-retur"
                  className="inline-flex items-center gap-2 text-[#D4AF37] hover:underline text-sm font-medium"
                  data-testid="link-returns-info"
                >
                  Les mer om Angrerett og Retur <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section className="py-12 bg-[#F5F2ED]" data-testid="section-faq">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto">
              <h3 className="font-serif text-2xl text-[#1C1C1C] text-center mb-8">
                Ofte Stilte Spørsmål
              </h3>
              
              <div className="space-y-3">
                {faqItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-white rounded-lg overflow-hidden shadow-sm"
                    data-testid={`faq-item-${idx}`}
                  >
                    <button
                      onClick={() => setExpandedFaq(expandedFaq === idx ? null : idx)}
                      className="w-full p-4 flex items-center justify-between text-left"
                      data-testid={`button-faq-${idx}`}
                    >
                      <span className="font-medium text-[#1C1C1C] pr-4">{item.q}</span>
                      {expandedFaq === idx ? (
                        <ChevronUp size={20} className="text-[#D4AF37] flex-shrink-0" />
                      ) : (
                        <ChevronDown size={20} className="text-[#D4AF37] flex-shrink-0" />
                      )}
                    </button>
                    {expandedFaq === idx && (
                      <div className="px-4 pb-4 text-sm text-stone-600">
                        {item.a}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Contact CTA */}
        <section 
          className="py-16 text-white relative overflow-hidden" 
          data-testid="section-contact"
          style={{
            backgroundImage: `url(${contactBgImg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center'
          }}
        >
          <div className="absolute inset-0 bg-black/50"></div>
          <div className="container mx-auto px-4 text-center relative z-10">
            <h3 className="font-serif text-2xl mb-4">Trenger du hjelp?</h3>
            <p className="text-stone-300 mb-6">
              Vårt kundeserviceteam er her for å hjelpe deg.
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              <a
                href="mailto:support@vitapura.com"
                className="inline-flex items-center gap-2 bg-[#D4AF37] text-black px-6 py-3 rounded-lg font-medium hover:bg-[#C4A032] transition-colors"
                data-testid="link-contact-email"
              >
                <Mail size={18} />
                support@vitapura.com
              </a>
              <a
                href="tel:+4712345678"
                className="inline-flex items-center gap-2 border border-[#D4AF37] text-[#D4AF37] px-6 py-3 rounded-lg font-medium hover:bg-[#D4AF37] hover:text-black transition-colors"
                data-testid="link-contact-phone"
              >
                <Phone size={18} />
                +47 123 45 678
              </a>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
