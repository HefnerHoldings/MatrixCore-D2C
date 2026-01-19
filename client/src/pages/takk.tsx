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

import optiflowImg from "@assets/stock_images/premium_supplement_b_2b1acf33.jpg";
import royalBurnerImg from "@assets/stock_images/premium_supplement_b_08c81fcc.jpg";
import alphaMaxImg from "@assets/stock_images/premium_supplement_b_0a60990c.jpg";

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
    id: "optiflow",
    name: "OptiFlow",
    tagline: "Bedre blodsirkulasjon og bedre energi",
    description: "Naturlig støtte for et friskt hjerte og optimal blodsirkulasjon.",
    image: optiflowImg,
    link: "https://optiflow.no",
  },
  {
    id: "royal-burner",
    name: "Royal Burner",
    tagline: "Akselererer fettforbrenning og økt energi",
    description: "Støtter stoffskiftet med naturlige ingredienser.",
    image: royalBurnerImg,
    link: "https://royalburner.no",
  },
  {
    id: "alpha-max",
    name: "Alpha Max",
    tagline: "Øverblikkeliggjør i hverdagen, økt kraft og presentasjon",
    description: "Naturlige ingredienser for økt velvære.",
    image: alphaMaxImg,
    link: "https://alphamax.no",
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
    const deliveryDate = new Date(today);
    deliveryDate.setDate(today.getDate() + 3);
    return deliveryDate.toLocaleDateString("nb-NO", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
  };

  return (
    <div className="min-h-screen bg-[#F5F2ED]">
      <Header />
      
      <main className="pt-20">
        {/* Hero Section */}
        <section className="bg-gradient-to-b from-[#1C1C1C] to-[#2a2a2a] text-white py-16" data-testid="section-thank-you-hero">
          <div className="container mx-auto px-4 text-center">
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
              className="w-20 h-20 mx-auto mb-6 bg-gradient-to-br from-[#D4AF37] to-[#B8962E] rounded-full flex items-center justify-center"
            >
              <CheckCircle size={40} className="text-white" />
            </motion.div>
            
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
              Har du spørsmål om bestillingen din på noe?{" "}
              <Link href="/support" className="text-[#D4AF37] hover:underline" data-testid="link-contact-support">
                Kontakt oss
              </Link>
            </motion.p>
          </div>
        </section>

        {/* Cross-sell Section */}
        <section className="py-12 bg-white" data-testid="section-crosssell">
          <div className="container mx-auto px-4">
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
                  <div className="w-32 h-32 mx-auto mb-4 bg-white rounded-lg overflow-hidden">
                    <img
                      src={product.image}
                      alt={product.name}
                      className="w-full h-full object-cover"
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
                    Besøk {product.name} <ExternalLink size={14} />
                  </a>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Order Summary Section */}
        <section className="py-12 bg-[#F5F2ED]" data-testid="section-order-summary">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto grid lg:grid-cols-2 gap-8">
              {/* Order Details */}
              <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-order-details">
                <h3 className="font-serif text-xl text-[#1C1C1C] mb-4 flex items-center gap-2">
                  <Package size={20} className="text-[#D4AF37]" />
                  Ordresammendrag
                </h3>
                
                <div className="space-y-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-stone-500">Status:</span>
                    <span className="font-medium text-green-600" data-testid="text-order-status">Ordre mottatt</span>
                  </div>
                  {orderId && (
                    <div className="flex justify-between text-sm">
                      <span className="text-stone-500">Referanse:</span>
                      <span className="font-mono text-xs text-[#1C1C1C]" data-testid="text-order-reference">
                        {orderId.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                  )}
                  <p className="text-sm text-stone-600" data-testid="text-order-confirmation">
                    Din ordrebekreftelse er sendt til e-posten din.
                  </p>
                </div>
              </div>

              {/* Pricing Breakdown */}
              <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-pricing">
                <h3 className="font-serif text-xl text-[#1C1C1C] mb-4">Pris</h3>
                
                <div className="space-y-3">
                  <div className="flex items-start gap-4 pb-4 border-b border-stone-100">
                    <div className="w-16 h-16 bg-[#F5F2ED] rounded-lg flex items-center justify-center flex-shrink-0">
                      <Package size={24} className="text-[#D4AF37]" />
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-[#1C1C1C]">ROYAL TAN</p>
                      <p className="text-sm text-stone-500">60 tabletter · 30 dagers forbruk</p>
                      <p className="text-xs text-[#D4AF37] mt-1">
                        Velkomsttilbud: 40% rabatt på 1. pakke
                      </p>
                    </div>
                  </div>
                  
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-stone-500">Ordinærpris</span>
                      <span className="text-stone-400 line-through">kr 299,00</span>
                    </div>
                    <div className="flex justify-between text-green-600">
                      <span>Velkomstrabatt (-40%)</span>
                      <span>-kr 120,00</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Tilbudspris</span>
                      <span className="text-[#1C1C1C]">kr 179,00</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Frakt</span>
                      <span className="text-[#1C1C1C]">kr 49,00</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-stone-100 font-bold text-lg">
                      <span className="text-[#1C1C1C]">Totalt</span>
                      <span className="text-[#1C1C1C]" data-testid="text-order-total">kr 228,00</span>
                    </div>
                  </div>

                  <div className="mt-4 p-3 bg-amber-50 rounded-lg border border-amber-200">
                    <div className="flex items-start gap-2">
                      <Calendar size={16} className="text-[#D4AF37] mt-0.5" />
                      <div className="text-sm">
                        <p className="font-medium text-[#1C1C1C]">Neste levering</p>
                        <p className="text-stone-600">
                          3 måneders forbruk sendes ca. 3 måneder etter første levering.
                        </p>
                      </div>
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
                
                <div className="grid sm:grid-cols-3 gap-6 text-center">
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
                    <p className="text-xs text-stone-500">2-4 virkedager</p>
                  </div>
                  
                  <div className="flex flex-col items-center">
                    <div className="w-12 h-12 bg-[#F5F2ED] rounded-full flex items-center justify-center mb-3">
                      <Clock size={24} className="text-[#D4AF37]" />
                    </div>
                    <p className="text-sm font-medium text-[#1C1C1C]">Ingen bindingstid</p>
                    <p className="text-xs text-stone-500">Avslutt når som helst</p>
                  </div>
                </div>

                <div className="mt-6 pt-6 border-t border-stone-100 text-center">
                  <p className="text-sm text-stone-600 mb-2">Betrodd av tusenvis av fornøyde kunder</p>
                  <div className="flex items-center justify-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <svg key={star} className="w-5 h-5 text-[#D4AF37]" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                    ))}
                    <span className="ml-2 text-sm text-stone-600">4.8/5 på Trustpilot</span>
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
        <section className="py-12 bg-[#1C1C1C] text-white" data-testid="section-contact">
          <div className="container mx-auto px-4 text-center">
            <h3 className="font-serif text-2xl mb-4">Trenger du hjelp?</h3>
            <p className="text-stone-300 mb-6">
              Vårt kundeserviceteam er her for å hjelpe deg.
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              <a
                href="mailto:kundeservice@vitapura.no"
                className="inline-flex items-center gap-2 bg-[#D4AF37] text-black px-6 py-3 rounded-lg font-medium hover:bg-[#C4A032] transition-colors"
                data-testid="link-contact-email"
              >
                <Mail size={18} />
                kundeservice@vitapura.no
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
