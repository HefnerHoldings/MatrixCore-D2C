import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Link, useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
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
import { SEOHead } from "@/components/SEOHead";

import optisleepImg from "@assets/OS_bottle_takk_for_kjøpet2_1769027630102.webp";
import novaDeaImg from "@assets/Nova_Dea_bottle_takk_for_kjøpet_1773271765407.webp";
import alphaManImg from "@assets/image_1768787548547.webp";
import beachBgImg from "@assets/generated_images/beach_sunbathing_summer_paradise.webp";
import contactBgImg from "@assets/generated_images/golden_sunset_beach_paradise.webp";
import rivertyLogo from "@assets/image_1769028584732.png";
import postenLogo from "@assets/image_1769028605413.png";
import bringLogo from "@assets/image_1769028616263.png";
import postnordLogo from "@assets/image_1769028622192.png";
import royalTanProduct from "@assets/RT_HWO_RT_flaske_og_boks_PNG_dark_shadow_1769075208534.webp";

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
    id: "nova-dea",
    name: "Nova Dea",
    tagline: "Multivitamin spesielt utviklet for kvinner",
    description: "Komplett multivitamin tilpasset kvinners behov.",
    image: novaDeaImg,
    link: "https://multivitamin.plus/",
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
    q: "Hvor får jeg pakken? Hvor lang tid tar leveransen? Hvordan varsles jeg om pakkelevering?",
    a: "Pakken sendes til adressen du oppga ved bestilling. Du mottar SMS og e-post med sporingsinformasjon når pakken sendes.",
  },
  {
    q: "Hvordan betaler jeg for produktet?",
    a: "Faktura følger med produktet.",
  },
];

export default function TakkPage() {
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    nutrition: false,
    ingredients: false,
    usage: false,
  });
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);

  // Task #263 — takkesiden treffes nå fra to ruter:
  //   1) `/c/takk/:orderId` (PSP-redirect + invoice-flyt fra checkout-facaden)
  //   2) `/takk?orderId=…`  (legacy bestill-flyten)
  // Vi leser ordreId fra route-paramet først, ellers fra query-stringen.
  const [matchedTakkRoute, routeParams] = useRoute<{ orderId: string }>("/c/takk/:orderId");
  const routeOrderId = matchedTakkRoute ? routeParams?.orderId ?? null : null;
  const queryOrderId = (() => {
    try {
      return new URLSearchParams(window.location.search).get("orderId");
    } catch {
      return null;
    }
  })();
  const orderId = routeOrderId ?? queryOrderId;

  // Stored at order-submit time (OrderSection / bestill). May include a
  // resolved subscription offer from task #194 — when present we render the
  // "Ditt abonnement" block below with a campaign-aware next billing date.
  type StoredOrder = {
    orderId?: string; firstName?: string; lastName?: string;
    phone?: string; email?: string; address?: string;
    zipCode?: string; city?: string; orderDate?: string;
    originalUtmSource?: string | null; originalUtmMedium?: string | null;
    originalUtmCampaign?: string | null; originalReferrer?: string | null;
    subscriptionOffer?: {
      campaign: { id: string; slug: string; name: string };
      plan: { name: string; cycleFrequencyUnit: string; cycleFrequencyValue: number };
      display: { priceText: string; cycleText: string; termsText: string };
    } | null;
  };
  const storedOrderData = (() => {
    try {
      const raw = sessionStorage.getItem("orderData");
      if (raw) return JSON.parse(raw) as StoredOrder;
    } catch {}
    return null;
  })();

  // Når kunden kommer fra facade-flyten har vi sjelden noe i sessionStorage
  // (PSP-redirect bytter origin/historikk). Vi henter da bekreftelsen fra
  // server-endepunktet `/api/order/:id/confirmation` som er kunde-vendt.
  type OrderConfirmation = {
    ok: true;
    order: {
      id: string;
      firstName: string; lastName: string;
      email: string; phone: string;
      address: string | null; zipCode: string | null; city: string | null;
      orderValue: number | null;
      currency: string | null;
      status: string | null;
      paymentMethod: string | null;
      paymentStatus: string | null;
      createdAt: string;
      subscriptionId: string | null;
      subscriptionCampaignId: string | null;
      frontId: string | null;
      items: Array<{
        productId: string | null;
        productName: string;
        productSlug: string | null;
        sku: string | null;
        quantity: number;
        unitPrice: number;
      }>;
      subscription: {
        id: string;
        campaign: { id: string; name: string; slug: string | null } | null;
        plan: {
          id: string;
          name: string;
          productName: string | null;
          cycleFrequencyUnit: string;
          cycleFrequencyValue: number;
          quantityPerDelivery: number;
          basePrice: number;
        } | null;
        display: { priceText: string; cycleText: string; termsText: string } | null;
      } | null;
    };
  };
  const { data: fetched } = useQuery<OrderConfirmation>({
    queryKey: ["/api/order", orderId, "confirmation"],
    enabled: !!orderId,
    retry: 1,
    staleTime: 60 * 1000,
  });
  const fetchedOrder = fetched?.ok ? fetched.order : null;

  // Sammenslått view-model: server-data har forrang når den finnes (riktig
  // for facade-/PSP-flyten der sessionStorage typisk er tom), ellers faller
  // vi tilbake på sessionStorage (legacy bestill-flyten).
  const orderData: StoredOrder | null = fetchedOrder
    ? {
        orderId: fetchedOrder.id,
        firstName: fetchedOrder.firstName,
        lastName: fetchedOrder.lastName,
        phone: fetchedOrder.phone,
        email: fetchedOrder.email,
        address: fetchedOrder.address ?? undefined,
        zipCode: fetchedOrder.zipCode ?? undefined,
        city: fetchedOrder.city ?? undefined,
        orderDate: fetchedOrder.createdAt,
        // UTM-feltene brukes kun til cross-sell-attribusjon — beholder
        // sessionStorage-verdien hvis vi tilfeldigvis har den.
        originalUtmSource: storedOrderData?.originalUtmSource ?? null,
        originalUtmMedium: storedOrderData?.originalUtmMedium ?? null,
        originalUtmCampaign: storedOrderData?.originalUtmCampaign ?? null,
        originalReferrer: storedOrderData?.originalReferrer ?? null,
        // Foretrekk sessionStorage hvis den finnes (har samme form fra
        // bestill-flyten), ellers bygg fra serverens berikede payload
        // slik at PSP-retur også får riktig "Ditt abonnement"-blokk.
        subscriptionOffer:
          storedOrderData?.subscriptionOffer ??
          (fetchedOrder.subscription &&
          fetchedOrder.subscription.campaign &&
          fetchedOrder.subscription.plan &&
          fetchedOrder.subscription.display
            ? {
                campaign: {
                  id: fetchedOrder.subscription.campaign.id,
                  slug: fetchedOrder.subscription.campaign.slug ?? "",
                  name: fetchedOrder.subscription.campaign.name,
                },
                plan: {
                  name: fetchedOrder.subscription.plan.name,
                  cycleFrequencyUnit: fetchedOrder.subscription.plan.cycleFrequencyUnit,
                  cycleFrequencyValue: fetchedOrder.subscription.plan.cycleFrequencyValue,
                },
                display: fetchedOrder.subscription.display,
              }
            : null),
      }
    : storedOrderData;
  const subscriptionOffer = orderData?.subscriptionOffer ?? null;

  // Compute next billing date from the campaign's plan cycle. Aligns with
  // server behavior (`createSubscriptionFromOrder` advances by the same
  // unit/value from the start), so the customer-facing date matches the
  // first internal renewal.
  const nextBillingDate = (() => {
    if (!subscriptionOffer) return null;
    const start = orderData?.orderDate ? new Date(orderData.orderDate) : new Date();
    const next = new Date(start);
    const value = subscriptionOffer.plan.cycleFrequencyValue || 1;
    switch (subscriptionOffer.plan.cycleFrequencyUnit) {
      case "day": next.setDate(next.getDate() + value); break;
      case "week": next.setDate(next.getDate() + 7 * value); break;
      case "year": next.setFullYear(next.getFullYear() + value); break;
      case "month":
      default: next.setMonth(next.getMonth() + value); break;
    }
    return next;
  })();

  const displayOrderId = orderId || orderData?.orderId || null;

  // Brukervennlig label for betalingsmetoden. PSP-koder (vipps/klarna/card/
  // stripe) kommer fra checkout-pipelinen — invoice/faktura-kunden skal se
  // standardteksten "Faktura – betal når du mottar varen" som tidligere.
  const paymentMethodLabel = (() => {
    const m = fetchedOrder?.paymentMethod;
    switch (m) {
      case "vipps": return "Vipps";
      case "klarna": return "Klarna";
      case "stripe":
      case "card":
        return "Kort (Stripe)";
      case "invoice":
      case null:
      case undefined:
      default:
        return "Faktura – betal når du mottar varen";
    }
  })();

  // Faktiske ordreverdier (kr) når serveren har gitt oss bekreftelsen.
  // Faller tilbake på 228 kr (vita pura-flyten) for legacy-bestill-flyten,
  // som er det denne siden alltid har vist tidligere.
  // Merk: `order_value` lagres dels i kr (legacy `/api/order/create`-flyten,
  // og alt etter `ore-to-kroner-migration` har kjørt) og dels i øre (nye
  // facade-ordre fra checkout-pipeline før migrasjon kjøres). Vi bruker
  // samme heuristikk som migrasjonen: > 1000 = øre, ellers = kr — så takk-
  // siden viser riktig totalbeløp uavhengig av når migrasjonen har kjørt.
  const orderTotalKr = (() => {
    const raw = fetchedOrder?.orderValue;
    if (raw == null) return 228;
    return raw > 1000 ? raw / 100 : raw;
  })();
  const fetchedItems = fetchedOrder?.items ?? [];
  // Tilsvarende for line items: unitPrice fra checkout-pipeline er i øre.
  const itemUnitPriceKr = (unit: number) => unit > 1000 ? unit / 100 : unit;
  const formatKr = (kr: number) => new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(kr);

  useEffect(() => {
    if (!displayOrderId) return;
    if (!window.gtag) return;
    window.gtag("event", "purchase", {
      send_to: "G-H46Z4LCQT5",
      transaction_id: displayOrderId,
      value: 228,
      currency: "NOK",
      items: [
        {
          item_id: "royal-tan-betakaroten",
          item_name: "Royal Tan Betakaroten",
          price: 179,
          quantity: 1,
        },
      ],
    });
  }, [displayOrderId]);

  const buildCrossSellUrl = (baseUrl: string, productId: string) => {
    const url = new URL(baseUrl);
    url.searchParams.set("utm_source", "betakaroten.plus");
    url.searchParams.set("utm_medium", "cross-sell");
    url.searchParams.set("utm_campaign", "takk-side");
    url.searchParams.set("utm_content", productId);
    if (displayOrderId) url.searchParams.set("utm_term", String(displayOrderId));
    if (orderData?.originalUtmSource) url.searchParams.set("original_source", orderData.originalUtmSource);
    if (orderData?.originalUtmMedium) url.searchParams.set("original_medium", orderData.originalUtmMedium);
    if (orderData?.originalUtmCampaign) url.searchParams.set("original_campaign", orderData.originalUtmCampaign);
    if (orderData?.originalReferrer) url.searchParams.set("original_referrer", orderData.originalReferrer);
    return url.toString();
  };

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
      <SEOHead
        title="Takk for din bestilling"
        description="Din bestilling av Royal Tan er mottatt. Se ordrebekreftelse, leveringsinformasjon og hva du kan forvente av ditt betakaroten-tilskudd."
        canonicalPath="/takk"
        noIndex
      />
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
            >Din ordre er mottatt og vil bli behandlet så raskt som mulig. Nedenfor er en oppsummering, du får også en ordrebekreftelse på e-post med detaljer. Ta kontakt dersom noe ikke stemmer.</motion.p>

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
              {crossSellProducts.map((product) => {
                const trackedUrl = buildCrossSellUrl(product.link, product.id);
                return (
                  <motion.div
                    key={product.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-[#F5F2ED] rounded-xl p-6 text-center"
                    data-testid={`card-crosssell-${product.id}`}
                  >
                    <a
                      href={trackedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-40 h-48 mx-auto mb-4 bg-white rounded-lg overflow-hidden p-2 hover:shadow-md transition-shadow cursor-pointer"
                      data-testid={`img-link-crosssell-${product.id}`}
                    >
                      <img
                        src={product.image}
                        alt={product.name}
                        className="w-full h-full object-contain"
                        data-testid={`img-crosssell-${product.id}`}
                      />
                    </a>
                    <h3 className="font-serif text-lg text-[#1C1C1C] mb-1">{product.name}</h3>
                    <p className="text-sm text-stone-600 mb-4">{product.tagline}</p>
                    <a
                      href={trackedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-[#D4AF37] hover:underline text-sm font-medium"
                      data-testid={`link-crosssell-${product.id}`}
                    >
                      Les mer <ExternalLink size={14} />
                    </a>
                  </motion.div>
                );
              })}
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
                        #{displayOrderId || "—"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Bestillingsdato:</span>
                      <span className="text-[#1C1C1C]">
                        {(() => {
                          const d = orderData?.orderDate ? new Date(orderData.orderDate) : new Date();
                          return `${d.toLocaleDateString("nb-NO")} kl. ${d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}`;
                        })()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Status:</span>
                      <span className="text-emerald-600 font-medium" data-testid="text-order-status">Mottatt</span>
                    </div>
                    <div className="border-t border-stone-100 pt-3 mt-3">
                      <p className="text-stone-500 mb-2">Kunde:</p>
                      {orderData ? (
                        <div className="space-y-1">
                          <p className="text-[#1C1C1C] font-medium" data-testid="text-customer-name">
                            {orderData.firstName} {orderData.lastName}
                          </p>
                          <p className="text-[#1C1C1C]" data-testid="text-customer-phone">
                            Tlf: {orderData.phone}
                          </p>
                          <p className="text-[#1C1C1C]" data-testid="text-customer-email">
                            {orderData.email}
                          </p>
                        </div>
                      ) : (
                        <p className="text-stone-400 italic">Kontaktinformasjon ikke tilgjengelig</p>
                      )}
                    </div>
                    <div className="border-t border-stone-100 pt-3 mt-3">
                      <p className="text-stone-500 mb-2">Leveringsadresse:</p>
                      {orderData ? (
                        <div className="space-y-1" data-testid="text-shipping-address">
                          <p className="text-[#1C1C1C]">{orderData.address}</p>
                          <p className="text-[#1C1C1C]">{orderData.zipCode} {orderData.city}</p>
                        </div>
                      ) : (
                        <p className="text-stone-400 italic">Adresse ikke tilgjengelig</p>
                      )}
                    </div>
                    <div className="border-t border-stone-100 pt-3 mt-3">
                      <p className="text-stone-500 mb-2">Betalingsmetode:</p>
                      <p className="text-[#1C1C1C]" data-testid="text-payment-method">
                        {paymentMethodLabel}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Pricing Breakdown */}
                <div className="bg-white rounded-xl p-6 shadow-sm" data-testid="card-pricing">
                  <h3 className="font-serif text-lg text-[#1C1C1C] mb-4">Din bestilling</h3>
                  <div className="space-y-3">
                    {fetchedItems.length > 0 ? (
                      <div className="space-y-3 pb-4 border-b border-stone-100">
                        {fetchedItems.map((item, idx) => (
                          <div
                            key={`${item.productId ?? "noid"}-${idx}`}
                            className="flex items-start gap-4 text-sm"
                            data-testid={`row-order-item-${idx}`}
                          >
                            <div className="flex-1">
                              <p className="font-medium text-[#1C1C1C]" data-testid={`text-item-name-${idx}`}>
                                {item.productName}
                              </p>
                              <p className="text-stone-500">
                                Antall: {item.quantity}
                              </p>
                            </div>
                            <p className="text-[#1C1C1C]" data-testid={`text-item-price-${idx}`}>
                              kr {formatKr(itemUnitPriceKr(item.unitPrice) * item.quantity)}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-start gap-4 pb-4 border-b border-stone-100">
                        <div className="w-20 h-24 bg-[#F5F2ED] rounded-lg flex items-center justify-center flex-shrink-0 p-2">
                          <img src={royalTanProduct} alt="Royal Tan" className="w-full h-full object-contain" />
                        </div>
                        <div className="flex-1 text-sm">
                          <p className="font-medium text-[#1C1C1C]">ROYAL TAN</p>
                          <p className="text-stone-500">1 Måneds forbruk (60 tabletter)</p>
                          <p className="text-[#D4AF37] mt-1">
                            Velkomsttilbud: 40% rabatt på 1. pakke
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2 text-sm">
                      {fetchedItems.length === 0 && (
                        <>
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
                        </>
                      )}
                      <div className="flex justify-between pt-2 border-t border-stone-100 font-bold">
                        <span className="text-[#1C1C1C]">Totalbeløp</span>
                        <span className="text-[#1C1C1C]" data-testid="text-order-total">
                          kr {formatKr(orderTotalKr)}
                        </span>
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

                    {subscriptionOffer && nextBillingDate && (
                      <div
                        className="mt-4 border-t border-stone-100 pt-4 space-y-2 text-sm bg-[#FAF7F1] -mx-6 -mb-6 px-6 pb-6 rounded-b-xl"
                        data-testid="subscription-summary"
                      >
                        <div className="flex items-center gap-2">
                          <Clock size={16} className="text-[#D4AF37]" />
                          <h4 className="font-serif text-base text-[#1C1C1C]" data-testid="text-subscription-title">
                            Ditt abonnement
                          </h4>
                        </div>
                        <div className="flex justify-between" data-testid="text-subscription-campaign">
                          <span className="text-stone-500">Tilbud</span>
                          <span className="text-[#1C1C1C]">{subscriptionOffer.campaign.name}</span>
                        </div>
                        <div className="flex justify-between" data-testid="text-subscription-price">
                          <span className="text-stone-500">Pris fra neste pakke</span>
                          <span className="text-[#1C1C1C]">{subscriptionOffer.display.priceText} {subscriptionOffer.display.cycleText}</span>
                        </div>
                        <div className="flex justify-between" data-testid="text-subscription-next-billing">
                          <span className="text-stone-500">Neste fakturadato</span>
                          <span className="text-[#1C1C1C]">{nextBillingDate.toLocaleDateString("nb-NO")}</span>
                        </div>
                        {subscriptionOffer.display.termsText && (
                          <p className="text-xs text-stone-500 mt-2" data-testid="text-subscription-terms">
                            {subscriptionOffer.display.termsText}
                          </p>
                        )}
                      </div>
                    )}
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
                      <strong>Aktive ingredienser:</strong> Kollagen (storfe), L-askorbinsyre (vitamin C), 
                      naturlig betakaroten, kolinbitartrat, lecithinpulver, sinksitrat, nikotinamid (vitamin B3), 
                      D-alfa-tokoferylsuccinatsyre (vitamin E), natriumselenitt, kalsiumpantotenat (vitamin B5), mangansulfat, 
                      kobbersulfat, pyridoksinhydroklorid (vitamin B6), sort pepperekstrakt (Piperin), riboflavin (vitamin B2), 
                      tiaminhydroklorid (vitamin B1), cyanocobalamin (vitamin B12), krom picolinate, folsyre, D-biotin, kaliumjodid.
                    </p>
                    <p className="mb-2">
                      <strong>Andre ingredienser:</strong> Fyllstoffer (dikalsiumfosfat, mikrokrystallinsk cellulose), 
                      fargestoffer (svart gulrotjuicepulver, gurkemeieekstrakt), klumpeforebyggende middel 
                      (kryssbundet natriumkarboksymetylcellulose, silikondioksid, magnesiumsalter av fettsyrer), 
                      overflatebehandlingsmidler (hydroksypropylmetylcellulose og glyserol).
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
                
                <p className="text-sm text-stone-600 text-center mb-6 max-w-2xl mx-auto">Vår betrodde betalingspartner Riverty Norway AS gir deg 14 dagers betalingsutsettelse med faktura. Pakken fraktes raskt og trygt med Bring, Posten eller PostNord, avhengig av hvor du befinner deg i landet. Kontakt oss om du savner en forsendelse.<br/>Ved spørsmål angående betaling og faktura, vennligst kontakt Riverty Norway AS ved å sende epost til kundeservice@riverty.no</p>

                <div className="flex flex-wrap items-center justify-center gap-6">
                  <img src={rivertyLogo} alt="Riverty" className="h-6" />
                  <img src={bringLogo} alt="Bring" className="h-6" />
                  <img src={postenLogo} alt="Posten" className="h-6" />
                  <img src={postnordLogo} alt="PostNord" className="h-6" />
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
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
