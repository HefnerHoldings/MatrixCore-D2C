import React, { useState } from "react";
import { Check, Box, Calendar, Repeat, FileText, Briefcase, Server, Clock, Zap, ChevronRight, Calculator, Globe, ShoppingBag, LayoutDashboard, Database, Smartphone } from "lucide-react";

type Hub = {
  id: string;
  name: string;
  price: number;
  icon: React.ReactNode;
  tagline: string;
  valueProp: string[];
  replaces: string;
  hiddenDependencies: string[];
};

const HUBS: Hub[] = [
  {
    id: "logistics",
    name: "Advanced Logistics & 3PL Hub",
    price: 89,
    icon: <Box className="w-6 h-6" />,
    tagline: "Automatiser lager og logistikk på tvers av lokasjoner.",
    valueProp: [
      "API mot tredjepartslogistikk (3PL)",
      "Multi-lokasjon varelager-synkronisering",
      "Automatisert RMA (Returhåndtering)"
    ],
    replaces: "Slipp eksterne lagersystemer som Ongoing WMS eller ShipEdge.",
    hiddenDependencies: []
  },
  {
    id: "finance",
    name: "Finance & Profit Hub",
    price: 59,
    icon: <Calculator className="w-6 h-6" />,
    tagline: "Dyp økonomisk innsikt og automatisert regnskap.",
    valueProp: [
      "Kost-pr-produkt-kalkyler (COGS) & profittmarginer",
      "Automatisk avstemming mot Stripe/Klarna/Vipps",
      "Skreddersydd bilagseksport rett til regnskapsfører"
    ],
    replaces: "Slipp dyre BI-verktøy og sparte timer hos regnskapsfører.",
    hiddenDependencies: []
  },
  {
    id: "b2b",
    name: "B2B Wholesale Hub",
    price: 149,
    icon: <Briefcase className="w-6 h-6" />,
    tagline: "Lukket engros-portal med spesialavtaler.",
    valueProp: [
      "Egne prislister og volumrabatter pr. bedriftskunde",
      "Faktura og automatisk kredittsjekk-flyt",
      "Direkte tilgang til DAM (reklamemateriell for forhandlere)"
    ],
    replaces: "Slipp separate B2B-plattformer som Centra eller Shopify Plus.",
    hiddenDependencies: []
  },
  {
    id: "omnichannel",
    name: "Omnichannel & Feeds Hub",
    price: 79,
    icon: <Globe className="w-6 h-6" />,
    tagline: "Én sannhet. Selg på alle markedsplasser.",
    valueProp: [
      "Automatiske produkt-feeder til Google Shopping & Meta",
      "Direkte API-synkronisering mot Amazon og eBay",
      "Sentralisert ordrehåndtering fra alle kanaler"
    ],
    replaces: "Slipp dyre feed-managere som Channable eller ChannelAdvisor.",
    hiddenDependencies: []
  },
  {
    id: "subscriptions",
    name: "Subscription & Service Hub",
    price: 69,
    icon: <Repeat className="w-6 h-6" />,
    tagline: "Gjentakende inntekter for varer og tjenester.",
    valueProp: [
      "Stripe/Vipps abonnement-infrastruktur",
      "Automatisk 'dunning' (håndtering av feilede kort)",
      "Selvbetjent kundeportal for å endre/pause abonnement"
    ],
    replaces: "Slipp integrasjoner som Recharge, Chargebee eller Substack.",
    hiddenDependencies: []
  },
  {
    id: "marketing",
    name: "Marketing & AI Hub",
    price: 49,
    icon: <Zap className="w-6 h-6" />,
    tagline: "Automasjon og AI-drevet trafikkmaskin.",
    valueProp: [
      "AI Copilot for automatisk innholdsgenerering",
      "Topic Clusters for teknisk SEO dominans",
      "E-post og SMS automasjonsflyter (Abandoned cart etc.)"
    ],
    replaces: "Slipp eksterne verktøy som Jasper, Klaviyo og Ahrefs-basics.",
    hiddenDependencies: []
  }
];

export default function WaasConfiguratorDemo() {
  const [selectedHubs, setSelectedHubs] = useState<string[]>([]);
  const [tier, setTier] = useState<"starter" | "pro" | "enterprise">("starter");

  const toggleHub = (id: string) => {
    setSelectedHubs(prev => prev.includes(id) ? prev.filter(h => h !== id) : [...prev, id]);
  };

  const getTierPrice = () => {
    if (tier === "starter") return 49;
    if (tier === "pro") return 149;
    return 499;
  };

  const activeHubsPrice = HUBS.filter(h => selectedHubs.includes(h.id)).reduce((sum, h) => sum + h.price, 0);
  const totalPrice = getTierPrice() + activeHubsPrice;

  // The idea here is that adding Hubs replaces physical external tools, saving money.
  const toolSavingsEstimate = selectedHubs.length * 150; 

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-stone-300 font-sans p-4 md:p-12 flex flex-col xl:flex-row gap-12 selection:bg-[#D4AF37] selection:text-black">
      
      {/* LEFT COLUMN: Configuration */}
      <div className="flex-1 max-w-5xl">
        <div className="mb-12 border-b border-stone-800 pb-8">
          <h1 className="text-4xl md:text-5xl font-extrabold text-white mb-4 tracking-tight uppercase">MatrixCore <span className="text-[#D4AF37]">Architect</span></h1>
          <p className="text-stone-400 text-lg max-w-3xl leading-relaxed">
            Plattformen gir deg alle standardverktøy for å drive butikk helt gratis ut av boksen. Du betaler kun for spesialiserte systemer som erstatter dyr tredjeparts-software og automatiserer din vekst.
          </p>
        </div>

        {/* STEP 1: CORE INCLUDED */}
        <div className="bg-[#050505] border border-stone-800 p-8 mb-10 relative">
          <div className="absolute -top-3 left-8 bg-[#0A0A0A] px-2 text-stone-500 uppercase tracking-widest text-xs font-bold">Standardutstyr (Inkludert for alle)</div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="flex items-start gap-4">
              <div className="bg-[#111] p-3 border border-stone-800 text-[#27AE60]"><LayoutDashboard className="w-5 h-5" /></div>
              <div>
                <h4 className="text-white font-bold text-sm">CMS & Redigering</h4>
                <p className="text-stone-500 text-xs mt-1">Blogg, innhold, og landingssider.</p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <div className="bg-[#111] p-3 border border-stone-800 text-[#27AE60]"><ShoppingBag className="w-5 h-5" /></div>
              <div>
                <h4 className="text-white font-bold text-sm">Nettbutikk (Commerce)</h4>
                <p className="text-stone-500 text-xs mt-1">Salg, PIM, manuell plukk & pakk.</p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <div className="bg-[#111] p-3 border border-stone-800 text-[#27AE60]"><Database className="w-5 h-5" /></div>
              <div>
                <h4 className="text-white font-bold text-sm">Ubegrenset Kapasitet</h4>
                <p className="text-stone-500 text-xs mt-1">Ubegrenset admins, CRM og Standard Rapporter.</p>
              </div>
            </div>
          </div>
        </div>

        {/* STEP 2: TIERS */}
        <h2 className="text-2xl text-white font-bold mb-6 tracking-tight">1. Velg Skalerings-Tier</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-12">
          {/* Starter */}
          <div onClick={() => setTier("starter")} className={`cursor-pointer border p-6 transition-all relative ${tier === "starter" ? 'bg-[#1A1A1A] border-white' : 'bg-[#111] border-stone-800 hover:border-stone-600'}`}>
            <h3 className={`text-xl font-bold mb-2 ${tier === "starter" ? 'text-white' : 'text-stone-300'}`}>Starter</h3>
            <p className="text-stone-500 text-sm mb-4">Perfekt for enkeltstående merkevarer.</p>
            <div className="text-2xl font-bold text-white mb-4">$49<span className="text-sm text-stone-500 font-normal">/mnd</span></div>
            <ul className="text-sm space-y-2 text-stone-400">
              <li className="flex items-center gap-2"><Check className="w-4 h-4 text-stone-600" /> 1 Storefront / Nettside</li>
              <li className="flex items-center gap-2"><Check className="w-4 h-4 text-stone-600" /> Delt infrastruktur</li>
            </ul>
          </div>
          
          {/* Pro */}
          <div onClick={() => setTier("pro")} className={`cursor-pointer border p-6 transition-all relative ${tier === "pro" ? 'bg-[#1A1A1A] border-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.05)]' : 'bg-[#111] border-stone-800 hover:border-stone-600'}`}>
            {tier === "pro" && <div className="absolute top-0 right-0 bg-[#D4AF37] text-black text-[10px] font-bold px-2 py-1 uppercase tracking-wider">Mest Valgt</div>}
            <h3 className={`text-xl font-bold mb-2 ${tier === "pro" ? 'text-[#D4AF37]' : 'text-stone-300'}`}>Professional</h3>
            <p className="text-stone-500 text-sm mb-4">For selskaper som skalerer internasjonalt.</p>
            <div className="text-2xl font-bold text-white mb-4">$149<span className="text-sm text-stone-500 font-normal">/mnd</span></div>
            <ul className="text-sm space-y-2 text-stone-400">
              <li className="flex items-center gap-2"><Check className="w-4 h-4 text-[#D4AF37]" /> Opptil 3 Storefronts (.no, .se, .com)</li>
              <li className="flex items-center gap-2"><Check className="w-4 h-4 text-[#D4AF37]" /> Felles adminpanel for alle sites</li>
            </ul>
          </div>

          {/* Enterprise */}
          <div onClick={() => setTier("enterprise")} className={`cursor-pointer border p-6 transition-all relative ${tier === "enterprise" ? 'bg-[#1A1A1A] border-white' : 'bg-[#111] border-stone-800 hover:border-stone-600'}`}>
            <h3 className={`text-xl font-bold mb-2 ${tier === "enterprise" ? 'text-white' : 'text-stone-300'}`}>Enterprise</h3>
            <p className="text-stone-500 text-sm mb-4">Konsern og komplekse miljøer.</p>
            <div className="text-2xl font-bold text-white mb-4">$499<span className="text-sm text-stone-500 font-normal">/mnd</span></div>
            <ul className="text-sm space-y-2 text-stone-400">
              <li className="flex items-center gap-2"><Check className="w-4 h-4 text-white" /> Ubegrenset Storefronts</li>
              <li className="flex items-center gap-2"><Check className="w-4 h-4 text-white" /> Dedikert server (Tenant Isolation)</li>
              <li className="flex items-center gap-2"><Check className="w-4 h-4 text-white" /> Høyere API-grenser (for ERP)</li>
            </ul>
          </div>
        </div>

        {/* STEP 3: HUBS */}
        <h2 className="text-2xl text-white font-bold mb-2 tracking-tight">2. Legg til Spesialist-Hubs</h2>
        <p className="text-stone-500 mb-6 max-w-2xl">Bytt ut dyre eksterne abonnementer. Hver Hub du legger til sparer deg for en tredjeparts-integrasjon.</p>
        
        <div className="space-y-4">
          {HUBS.map(hub => {
            const active = selectedHubs.includes(hub.id);
            return (
              <div 
                key={hub.id}
                onClick={() => toggleHub(hub.id)}
                className={`cursor-pointer border transition-all duration-300 relative group
                  ${active ? 'bg-[#1A1A1A] border-[#D4AF37] shadow-[0_0_20px_rgba(212,175,55,0.05)]' : 'bg-[#111] border-stone-800 hover:border-stone-600'}
                `}
              >
                <div className={`absolute left-0 top-0 bottom-0 w-1 transition-colors ${active ? 'bg-[#D4AF37]' : 'bg-transparent group-hover:bg-stone-700'}`} />

                <div className="p-6 md:p-8 flex flex-col md:flex-row gap-8 items-center md:items-start">
                  
                  {/* Icon & Title */}
                  <div className="w-full md:w-1/3">
                    <div className="flex items-center gap-4 mb-3">
                      <div className={`p-3 border rounded-none transition-colors shrink-0
                        ${active ? 'bg-[#D4AF37]/10 border-[#D4AF37]/30 text-[#D4AF37]' : 'bg-[#1C1C1C] border-stone-800 text-stone-500'}`}>
                        {hub.icon}
                      </div>
                      <div>
                        <h3 className={`text-lg font-bold tracking-tight leading-tight ${active ? 'text-white' : 'text-stone-200'}`}>
                          {hub.name}
                        </h3>
                      </div>
                    </div>
                    <p className={`font-medium text-sm mt-2 ${active ? 'text-[#D4AF37]' : 'text-stone-500'}`}>{hub.tagline}</p>
                  </div>
                  
                  {/* Value Props & Replacement */}
                  <div className="flex-1 w-full border-t md:border-t-0 md:border-l border-stone-800 pt-4 md:pt-0 md:pl-8">
                    <ul className="space-y-2 mb-4">
                      {hub.valueProp.map((prop, i) => (
                        <li key={i} className="flex items-start gap-3 text-sm">
                          <Check className={`w-4 h-4 shrink-0 mt-0.5 ${active ? 'text-[#D4AF37]' : 'text-stone-700'}`} />
                          <span className={active ? 'text-stone-300' : 'text-stone-400'}>{prop}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="bg-[#111] border border-stone-800 px-4 py-2 text-xs flex items-center gap-3">
                      <Zap className="w-4 h-4 text-[#E67E22] shrink-0" />
                      <span className="text-stone-400"><strong className="text-stone-300">Verdi:</strong> {hub.replaces}</span>
                    </div>
                  </div>

                  {/* Price */}
                  <div className="flex flex-col items-end md:w-32 shrink-0">
                    <div className="text-right">
                      <span className={`text-3xl font-bold block ${active ? 'text-white' : 'text-stone-500'}`}>
                        +${hub.price}
                      </span>
                      <span className="text-sm text-stone-600 uppercase tracking-wider">pr. mnd</span>
                    </div>
                  </div>

                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* RIGHT COLUMN: Sticky Summary */}
      <div className="w-full xl:w-[400px]">
        <div className="sticky top-12 space-y-6">
          
          <div className="bg-[#111] border border-stone-800 p-8">
            <h3 className="text-white text-lg font-bold mb-6 tracking-tight uppercase border-b border-stone-800 pb-4">Din MatrixCore Arkitektur</h3>
            
            <div className="space-y-4 mb-6">
              <div className="flex justify-between items-center text-sm">
                <span className="text-stone-400">Standardutstyr:</span>
                <span className="text-[#27AE60] font-bold">Inkludert</span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-stone-400 capitalize">{tier} Tier:</span>
                <span className="text-white">${getTierPrice()}</span>
              </div>
              {selectedHubs.map(id => {
                const hub = HUBS.find(h => h.id === id);
                return hub ? (
                  <div key={id} className="flex justify-between items-center text-sm">
                    <span className="text-[#D4AF37]">{hub.name.split(' ')[0]} Hub:</span>
                    <span className="text-white">${hub.price}</span>
                  </div>
                ) : null;
              })}
            </div>

            {selectedHubs.length > 0 && (
              <div className="mb-6 p-4 border border-[#27AE60]/30 bg-[#27AE60]/5 rounded-none">
                <p className="text-xs text-stone-400 leading-relaxed text-center">
                  Ved å samle systemene dine i MatrixCore, sparer du estimert <strong className="text-[#27AE60]">${toolSavingsEstimate}/mnd</strong> på eksterne lisenser du nå kan kvitte deg med.
                </p>
              </div>
            )}

            <div className="border-t border-stone-800 pt-6">
              <div className="flex justify-between items-end mb-1">
                <span className="text-stone-400 uppercase tracking-widest text-xs font-bold">Total Pris</span>
                <span className="text-5xl font-extrabold text-white leading-none">${totalPrice}</span>
              </div>
              <div className="text-right text-xs text-stone-600 uppercase tracking-widest mb-6">/ mnd (Ingen etableringsgebyr)</div>
            </div>

            <button className="w-full bg-white text-black font-extrabold py-4 flex items-center justify-center gap-2 hover:bg-stone-200 transition-colors uppercase tracking-widest text-sm">
              Start Prosjekt <ChevronRight className="w-5 h-5" />
            </button>
          </div>

        </div>
      </div>
    </div>
  );
}
