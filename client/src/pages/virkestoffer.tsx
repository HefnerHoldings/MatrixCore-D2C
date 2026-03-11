import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { 
  FlaskConical,
  ChevronUp,
  ChevronDown,
  Shield,
  CheckCircle2,
  ArrowRight
} from "lucide-react";
import { Link } from "wouter";

import carrotsVideo from "@assets/generated_videos/ingredients/carrots_betacarotene.mp4";
import { PageContentSection } from "@/components/PageContentSection";
import copperVideo from "@assets/generated_videos/ingredients/copper_kobber.mp4";
import pepperVideo from "@assets/generated_videos/ingredients/pepper_piperin.mp4";
import sunflowerVideo from "@assets/generated_videos/ingredients/sunflower_lecithin.mp4";
import eggsVideo from "@assets/generated_videos/ingredients/eggs_choline.mp4";
import cattleVideo from "@assets/generated_videos/ingredients/cattle_collagen.mp4";
import citrusVideo from "@assets/generated_videos/ingredients/citrus_vitaminc.mp4";
import almondsVideo from "@assets/generated_videos/ingredients/almonds_vitamine.mp4";
import oystersVideo from "@assets/generated_videos/ingredients/oysters_zinc.mp4";
import peanutsVideo from "@assets/generated_videos/ingredients/peanuts_b3.mp4";
import avocadoVideo from "@assets/generated_videos/ingredients/avocado_b5.mp4";
import bananasVideo from "@assets/generated_videos/ingredients/bananas_b6.mp4";
import milkVideo from "@assets/generated_videos/ingredients/milk_b2.mp4";
import wheatVideo from "@assets/generated_videos/ingredients/wheat_b1.mp4";
import spinachVideo from "@assets/generated_videos/ingredients/spinach_folate.mp4";
import eggwhiteVideo from "@assets/generated_videos/ingredients/eggwhite_biotin.mp4";
import salmonVideo from "@assets/generated_videos/ingredients/salmon_b12.mp4";
import hazelnutsVideo from "@assets/generated_videos/ingredients/hazelnuts_manganese.mp4";
import brazilnutsVideo from "@assets/generated_videos/ingredients/brazilnuts_selenium.mp4";
import seaweedVideo from "@assets/generated_videos/ingredients/seaweed_iodine.mp4";
import broccoliVideo from "@assets/generated_videos/ingredients/broccoli_chromium.mp4";
import turmericVideo from "@assets/generated_videos/ingredients/turmeric_gurkemeie.mp4";
import blackCarrotVideo from "@assets/generated_videos/ingredients/blackcarrot_anthocyanin.mp4";

const ingredientVideos = [
  carrotsVideo,
  copperVideo,
  pepperVideo, 
  sunflowerVideo,
  eggsVideo,
  cattleVideo,
  citrusVideo,
  almondsVideo,
  oystersVideo,
  peanutsVideo,
  avocadoVideo,
  bananasVideo,
  milkVideo,
  wheatVideo,
  spinachVideo,
  eggwhiteVideo,
  salmonVideo,
  hazelnutsVideo,
  brazilnutsVideo,
  seaweedVideo,
  broccoliVideo,
  turmericVideo,
  blackCarrotVideo
];

function NutritionAccordion() {
  const [openSection, setOpenSection] = useState<string | null>(null);

  const toggleSection = (section: string) => {
    setOpenSection(openSection === section ? null : section);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className="mt-12 bg-white border border-stone-200 overflow-hidden divide-y divide-stone-200"
    >
      {/* Næringsinnhold */}
      <div>
        <button
          data-testid="accordion-nutrition"
          onClick={() => toggleSection('nutrition')}
          className="w-full px-6 py-4 flex items-center justify-center gap-2 hover:bg-stone-50 transition-colors"
        >
          <span className="font-semibold text-stone-900">Næringsinnhold (per daglig dose)</span>
          {openSection === 'nutrition' ? (
            <ChevronUp className="w-5 h-5 text-[#D4AF37]" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#D4AF37]" />
          )}
        </button>
        <AnimatePresence>
          {openSection === 'nutrition' && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="px-6 pb-6">
                <p className="text-sm text-stone-600 mb-4 font-medium">Innhold per daglig dose (2 tabletter):</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="text-left py-2 text-stone-500 font-medium"></th>
                        <th className="text-right py-2 text-stone-500 font-medium"></th>
                        <th className="text-right py-2 text-stone-500 font-medium text-xs">1)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      <tr><td className="py-2 text-stone-700">Kollagen</td><td className="text-right py-2 text-stone-900">300mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin C</td><td className="text-right py-2 text-stone-900">200mg</td><td className="text-right py-2 text-stone-600">250%</td></tr>
                      <tr><td className="py-2 text-stone-700">Kolinbitartrat</td><td className="text-right py-2 text-stone-900">83mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Lecithin</td><td className="text-right py-2 text-stone-900">40mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Betakaroten</td><td className="text-right py-2 text-stone-900">20mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B3</td><td className="text-right py-2 text-stone-900">16mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin E</td><td className="text-right py-2 text-stone-900">12mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Sink</td><td className="text-right py-2 text-stone-900">10mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B5</td><td className="text-right py-2 text-stone-900">6mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Mangan</td><td className="text-right py-2 text-stone-900">2mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Piperin</td><td className="text-right py-2 text-stone-900">1.5mg</td><td className="text-right py-2 text-stone-400">/</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B6</td><td className="text-right py-2 text-stone-900">1,4mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B2</td><td className="text-right py-2 text-stone-900">1,4mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B1</td><td className="text-right py-2 text-stone-900">1,1mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Kobber</td><td className="text-right py-2 text-stone-900">1mg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Folsyre</td><td className="text-right py-2 text-stone-900">200µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Biotin</td><td className="text-right py-2 text-stone-900">200µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Selen</td><td className="text-right py-2 text-stone-900">100µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Jod</td><td className="text-right py-2 text-stone-900">100µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Krom</td><td className="text-right py-2 text-stone-900">40µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                      <tr><td className="py-2 text-stone-700">Vitamin B12</td><td className="text-right py-2 text-stone-900">10µg</td><td className="text-right py-2 text-stone-600">100%</td></tr>
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-stone-500 mt-4">1) % av daglig referanseverdi</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Full ingrediensliste */}
      <div>
        <button
          data-testid="accordion-ingredients"
          onClick={() => toggleSection('ingredients')}
          className="w-full px-6 py-4 flex items-center justify-center gap-2 hover:bg-stone-50 transition-colors"
        >
          <span className="font-semibold text-stone-900">Full ingrediensliste</span>
          {openSection === 'ingredients' ? (
            <ChevronUp className="w-5 h-5 text-[#D4AF37]" />
          ) : (
            <ChevronDown className="w-5 h-5 text-[#D4AF37]" />
          )}
        </button>
        <AnimatePresence>
          {openSection === 'ingredients' && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="px-6 pb-6 space-y-4">
                <div>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    <span className="font-medium text-stone-900">Aktive ingredienser:</span> kollagen (storfe), L-askorbinsyre (vitamin C), naturlig betakaroten, kolinbitartrat, lecithinpulver (<em>Helianthus annuus</em>), sinksitrat (sink), nikotinamid (vitamin B3), D-alfa-tokoferylsuccinatsyre (vitamin E), natriumselenitt (selen), kalsiumpantotenat (vitamin B5), mangansulfat (mangan), kobbersulfat (kobber), pyridoksinhydroklorid (vitamin B6), sort pepperekstrakt (<em>Piper nigrum</em>) (Piperin), riboflavin (vitamin B2), tiaminhydroklorid (vitamin B1), cyanocobalamin (vitamin B12), krom picolinate (krom), folsyre, D-biotin (biotin/vitamin B7), Kaliumjodid (jod).
                  </p>
                </div>
                <div>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    <span className="font-medium text-stone-900">Andre ingredienser:</span> Fyllstoffer (dikalsiumfosfat, mikrokrystallinsk cellulose), fargestoffer (svart gulrotjuicepulver, gurkemeieekstrakt (<em>Curcuma longa</em> L.)), klumpeforebyggende middel (kryssbundet natriumkarboksymetylcellulose, silikondioksid, magnesiumsalter av fettsyrer), overflatebehandlingsmidler (hydroksypropylmetylcellulose og glyserol).
                  </p>
                </div>
                <p className="text-sm text-stone-600 font-medium">Allergener: Inneholder kollagen fra storfe. Gluten- og laktosefri.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export default function VirkestofferPage() {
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
        if (nextVideoRef.current) {
          nextVideoRef.current.currentTime = 0;
          nextVideoRef.current.play().catch(() => {});
        }
      }
    };
    
    const handleEnded = () => {
      setCurrentVideoIndex(nextVideoIndex);
      setNextVideoIndex((nextVideoIndex + 1) % ingredientVideos.length);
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

  const [designVariant, setDesignVariant] = useState<"A" | "B" | "C" | "D">("A");

  const scienceBreakdown = [
    {
      category: "Brunfarge & Pigmentering",
      ingredients: [
        {
          name: "Betakaroten",
          dose: "20 mg",
          details: "Et provitamin A som lagres i hudens fettlag. Forskning viser at jevnlig inntak over tid gir huden en gyllen undertone som oppfattes som sunnere enn solbrenthet.",
          video: carrotsVideo
        },
        {
          name: "Kobber",
          dose: "1 mg (100%)",
          details: "Kobber er helt avgjørende for enzymet tyrosinase, som kroppen bruker for å produsere melanin – ditt naturlige brune pigment.",
          video: copperVideo
        }
      ]
    },
    {
      category: "Opptak & Biotilgjengelighet",
      ingredients: [
        {
          name: "Piperin (Sort pepper)",
          dose: "1,5 mg",
          details: "En 'bio-enhancer' som i studier har vist seg å øke opptaket av stoffer som betakaroten med opptil 150-200%.",
          video: pepperVideo
        },
        {
          name: "Lecithin",
          dose: "40 mg",
          details: "Betakaroten er fettløselig. Lecithin sikrer at virkestoffene emulgeres og tas opp i tarmen, selv om du spiser et magert måltid.",
          video: sunflowerVideo
        },
        {
          name: "Kolinbitartrat",
          dose: "83 mg",
          details: "Støtter cellemembranene og bidrar til normal fettmetabolisme i kroppen.",
          video: eggsVideo
        }
      ]
    },
    {
      category: "Hudstruktur & Anti-Age",
      ingredients: [
        {
          name: "Kollagen",
          dose: "300 mg",
          details: "Hydrolysert kollagen som bidrar med aminosyrer til hudens bindevev. Hjelper med å opprettholde hudens fuktighet og elastisitet innenfra.",
          video: cattleVideo
        },
        {
          name: "Vitamin C",
          dose: "200 mg (250%)",
          details: "Nødvendig for at kroppen skal kunne danne nytt kollagen. Fungerer også som en kraftig antioksidant som beskytter huden mot UV-skader.",
          video: citrusVideo
        },
        {
          name: "Vitamin E",
          dose: "12 mg (100%)",
          details: "En kraftig antioksidant som beskytter cellene mot oksidativt stress og bidrar til å bevare hudens ungdommelighet.",
          video: almondsVideo
        },
        {
          name: "Sink",
          dose: "10 mg (100%)",
          details: "Bidrar til normal proteinsyntese og vedlikehold av normal hud. Viktig for hudens evne til å reparere seg selv.",
          video: oystersVideo
        }
      ]
    },
    {
      category: "B-vitaminkompleks",
      ingredients: [
        {
          name: "Vitamin B3 (Niacin)",
          dose: "16 mg (100%)",
          details: "Bidrar til normal funksjon av huden og nervesystemet. Støtter energiomsetningen i kroppen.",
          video: peanutsVideo
        },
        {
          name: "Vitamin B5 (Pantotensyre)",
          dose: "6 mg (100%)",
          details: "Viktig for syntese og metabolisme av steroidhormoner, vitamin D og nevrotransmittere.",
          video: avocadoVideo
        },
        {
          name: "Vitamin B6",
          dose: "1,4 mg (100%)",
          details: "Bidrar til normal proteinsyntese og energiomsetning. Viktig for immunforsvaret.",
          video: bananasVideo
        },
        {
          name: "Vitamin B2 (Riboflavin)",
          dose: "1,4 mg (100%)",
          details: "Bidrar til å opprettholde normal hud og syn. Støtter cellenes energiproduksjon.",
          video: milkVideo
        },
        {
          name: "Vitamin B1 (Tiamin)",
          dose: "1,1 mg (100%)",
          details: "Viktig for normal energiomsetning og nervesystemets funksjon.",
          video: wheatVideo
        },
        {
          name: "Folsyre",
          dose: "200 µg (100%)",
          details: "Bidrar til normal celledeling og aminosyresyntese. Viktig for dannelse av nye celler.",
          video: spinachVideo
        },
        {
          name: "Biotin",
          dose: "200 µg (100%)",
          details: "Bidrar til vedlikehold av normalt hår og hud. Essensielt for hår- og negle-helse.",
          video: eggwhiteVideo
        },
        {
          name: "Vitamin B12",
          dose: "10 µg (100%)",
          details: "Bidrar til normal dannelse av røde blodceller og reduserer tretthet og utmattelse.",
          video: salmonVideo
        }
      ]
    },
    {
      category: "Mineraler & Sporstoffer",
      ingredients: [
        {
          name: "Mangan",
          dose: "2 mg (100%)",
          details: "Bidrar til normal dannelse av bindevev og beskytter cellene mot oksidativt stress.",
          video: hazelnutsVideo
        },
        {
          name: "Selen",
          dose: "100 µg (100%)",
          details: "En viktig antioksidant som beskytter cellene mot oksidativt stress og støtter immunforsvaret.",
          video: brazilnutsVideo
        },
        {
          name: "Jod",
          dose: "100 µg (100%)",
          details: "Bidrar til normal funksjon av skjoldbruskkjertelen og normal hudtilstand.",
          video: seaweedVideo
        },
        {
          name: "Krom",
          dose: "40 µg (100%)",
          details: "Bidrar til normalt stoffskifte av makronæringsstoffer og opprettholdelse av normalt blodsukker.",
          video: broccoliVideo
        }
      ]
    }
  ];

  let globalIngNum = 0;
  const allIngredientsFlat = scienceBreakdown.flatMap(cat => cat.ingredients.map(ing => ({ ...ing, category: cat.category, num: ++globalIngNum })));
  void allIngredientsFlat;

  return (
    <div className="min-h-screen bg-stone-50 font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead 
        title="Virkestoffer i Royal Tan - 21 aktive ingredienser for hud, hår og negler"
        description="Se alle 21 virkestoffene i Royal Tan med nøyaktige doser. Fra betakaroten og kollagen til B-vitaminkompleks. EFSA-godkjente påstander."
        keywords="royal tan virkestoffer, betakaroten ingredienser, kollagen kosttilskudd, biotin hår, sink hud, vitamin e antioksidant"
        canonicalPath="/virkestoffer"
      />
      <Header />
      
      <main>
        {/* HERO SECTION */}
        <section className="relative pt-32 pb-20 lg:pt-40 lg:pb-32 bg-[#1C1C1C] text-white overflow-hidden">
          <div className="absolute inset-0">
            {/* Current video */}
            <video 
              ref={videoRef}
              key={`current-${currentVideoIndex}`}
              src={ingredientVideos[currentVideoIndex]} 
              autoPlay
              muted
              playsInline
              preload="auto"
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${isTransitioning ? 'opacity-0' : 'opacity-100'}`}
            />
            {/* Next video (for crossfade) */}
            <video 
              ref={nextVideoRef}
              key={`next-${nextVideoIndex}`}
              src={ingredientVideos[nextVideoIndex]} 
              muted
              playsInline
              preload="auto"
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${isTransitioning ? 'opacity-100' : 'opacity-0'}`}
            />
            {/* Gradient overlay for text contrast */}
            <div className="absolute inset-0 bg-gradient-to-r from-[#1C1C1C]/90 via-[#1C1C1C]/70 to-[#1C1C1C]/50" />
          </div>
          
          <div className="container mx-auto px-4 relative z-10">
            <div className="max-w-3xl">
              <motion.span 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block"
              >
                21 aktive ingredienser
              </motion.span>
              <motion.h1 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="text-4xl md:text-6xl font-serif mb-6 leading-tight"
              >
                Virkestoffene i <br/> <span className="text-[#D4AF37] italic">Royal Tan</span>
              </motion.h1>
              <motion.p 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="text-lg text-gray-400 max-w-xl leading-relaxed"
              >
                En komplett oversikt over alle ingrediensene i Royal Tan – med nøyaktige doser, vitenskapelig dokumenterte effekter og EFSA-godkjente påstander.
              </motion.p>
            </div>
          </div>
        </section>

        {/* VARIANT SELECTOR */}
        <div className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-stone-200 py-3">
          <div className="container mx-auto px-4 flex items-center justify-center gap-3">
            <span className="text-xs text-stone-400 uppercase tracking-wider mr-2">Design:</span>
            {(["A", "B", "C", "D"] as const).map(v => (
              <button
                key={v}
                onClick={() => setDesignVariant(v)}
                className={`px-4 py-1.5 text-xs font-semibold tracking-wide transition-all ${
                  designVariant === v
                    ? "bg-[#1C1C1C] text-white"
                    : "bg-stone-100 text-stone-500 hover:bg-stone-200"
                }`}
                data-testid={`btn-variant-${v}`}
              >
                {v === "A" ? "Editorial Grid" : v === "B" ? "Black Luxury" : v === "C" ? "Staggered Magazine" : "Gallery Tiles"}
              </button>
            ))}
          </div>
        </div>

        {/* VARIANT A: EDITORIAL GRID — video backgrounds per ingredient, asymmetric grid */}
        {designVariant === "A" && (
          <section className="py-24 bg-[#1C1C1C] relative z-20 -mt-10">
            <div className="container mx-auto px-4 max-w-7xl">
              {scienceBreakdown.map((category, catIdx) => (
                <div key={catIdx} className="mb-20 last:mb-0" data-testid={`category-${catIdx}`}>
                  <div className="flex items-center gap-4 mb-10">
                    <div className="h-px flex-1 bg-[#D4AF37]/30" />
                    <h3 className="text-[#D4AF37] font-bold tracking-[0.3em] uppercase text-xs shrink-0">{category.category}</h3>
                    <div className="h-px flex-1 bg-[#D4AF37]/30" />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {category.ingredients.map((ing, i) => {
                      const isLarge = i === 0 && category.ingredients.length > 2;
                      return (
                        <motion.div
                          key={i}
                          initial={{ opacity: 0, y: 30 }}
                          whileInView={{ opacity: 1, y: 0 }}
                          viewport={{ once: true }}
                          transition={{ delay: i * 0.1 }}
                          className={`relative overflow-hidden group ${isLarge ? "md:col-span-2 aspect-[21/9]" : "aspect-[4/3]"}`}
                        >
                          <video
                            src={ing.video}
                            autoPlay loop muted playsInline
                            className="absolute inset-0 w-full h-full object-cover scale-105 group-hover:scale-110 transition-transform duration-700"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/20 group-hover:from-black/95 transition-all duration-500" />
                          <div className="absolute inset-0 flex flex-col justify-end p-8 md:p-10">
                            <span className="text-[#D4AF37] font-mono text-xs tracking-wider mb-2">{ing.dose}</span>
                            <h4 className="font-serif text-2xl md:text-3xl text-white mb-3">{ing.name}</h4>
                            <p className="text-stone-300 text-sm leading-relaxed max-w-lg opacity-0 group-hover:opacity-100 transition-opacity duration-500">{ing.details}</p>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* VARIANT B: BLACK LUXURY — gold accents, horizontal cards, large dose numbers */}
        {designVariant === "B" && (
          <section className="py-24 bg-[#1C1C1C] relative z-20 -mt-10">
            <div className="container mx-auto px-4 max-w-5xl">
              {scienceBreakdown.map((category, catIdx) => (
                <div key={catIdx} className="mb-16 last:mb-0" data-testid={`category-${catIdx}`}>
                  <div className="mb-8">
                    <span className="text-[#D4AF37]/40 font-serif text-6xl md:text-8xl font-bold leading-none select-none">
                      {String(catIdx + 1).padStart(2, "0")}
                    </span>
                    <h3 className="text-white font-serif text-2xl -mt-4 ml-1">{category.category}</h3>
                  </div>
                  <div className="space-y-3">
                    {category.ingredients.map((ing, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, x: -20 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true }}
                        transition={{ delay: i * 0.08 }}
                        className="group border-l-2 border-[#D4AF37]/30 hover:border-[#D4AF37] pl-8 py-6 pr-6 bg-white/[0.02] hover:bg-white/[0.05] transition-all duration-300"
                      >
                        <div className="flex items-start gap-6">
                          <div className="shrink-0 w-20 text-right">
                            <span className="text-[#D4AF37] font-serif text-3xl font-bold leading-none">
                              {ing.dose.split(" ")[0]}
                            </span>
                            <span className="block text-stone-500 text-[10px] uppercase tracking-wider mt-1">
                              {ing.dose.split(" ").slice(1).join(" ")}
                            </span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <h4 className="text-white font-serif text-xl mb-1 group-hover:text-[#D4AF37] transition-colors duration-300">{ing.name}</h4>
                            <p className="text-stone-400 text-sm leading-relaxed">{ing.details}</p>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* VARIANT C: STAGGERED MAGAZINE — full-width bands, large background numbers, alternating */}
        {designVariant === "C" && (
          <section className="relative z-20 -mt-10" data-testid="variant-c">
            {(() => {
              let num = 0;
              return scienceBreakdown.map((category, catIdx) => (
                <div key={catIdx}>
                  <div className={`py-12 bg-[#1C1C1C] ${catIdx === 0 ? "pt-20" : ""}`}>
                    <div className="container mx-auto px-4 max-w-6xl">
                      <div className="flex items-center gap-6">
                        <span className="text-[#D4AF37] font-serif text-5xl font-bold">{String(catIdx + 1).padStart(2, "0")}</span>
                        <div>
                          <h3 className="text-white font-serif text-2xl">{category.category}</h3>
                          <span className="text-stone-500 text-xs">{category.ingredients.length} ingredienser</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  {category.ingredients.map((ing, i) => {
                    num++;
                    const isEven = num % 2 === 0;
                    return (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0 }}
                        whileInView={{ opacity: 1 }}
                        viewport={{ once: true }}
                        className={`py-16 md:py-20 ${isEven ? "bg-[#FAFAF5]" : "bg-white"}`}
                      >
                        <div className="container mx-auto px-4 max-w-6xl">
                          <div className={`flex flex-col ${isEven ? "md:flex-row-reverse" : "md:flex-row"} gap-8 md:gap-16 items-center`}>
                            <div className="md:w-2/5 relative aspect-[4/3] w-full overflow-hidden">
                              <video
                                src={ing.video}
                                autoPlay loop muted playsInline
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="md:w-3/5 relative">
                              <span className="absolute -top-8 left-0 text-stone-100 font-serif text-[120px] md:text-[180px] font-bold leading-none select-none -z-[1]">
                                {String(num).padStart(2, "0")}
                              </span>
                              <div className="relative z-10">
                                <span className="text-[#D4AF37] font-mono text-xs tracking-widest uppercase mb-3 block">{ing.dose}</span>
                                <h4 className="font-serif text-3xl md:text-4xl text-[#1C1C1C] mb-4">{ing.name}</h4>
                                <p className="text-stone-600 leading-relaxed max-w-md">{ing.details}</p>
                              </div>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              ));
            })()}
          </section>
        )}

        {/* VARIANT D: GALLERY TILES — dark grid, video tiles, hover reveal */}
        {designVariant === "D" && (
          <section className="py-24 bg-[#111] relative z-20 -mt-10">
            <div className="container mx-auto px-4 max-w-7xl">
              {scienceBreakdown.map((category, catIdx) => (
                <div key={catIdx} className="mb-16 last:mb-0" data-testid={`category-${catIdx}`}>
                  <h3 className="text-center text-[#D4AF37] tracking-[0.4em] uppercase text-[10px] font-bold mb-8 flex items-center gap-4 justify-center">
                    <span className="w-12 h-px bg-[#D4AF37]/40" />
                    {category.category}
                    <span className="w-12 h-px bg-[#D4AF37]/40" />
                  </h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-1">
                    {category.ingredients.map((ing, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, scale: 0.95 }}
                        whileInView={{ opacity: 1, scale: 1 }}
                        viewport={{ once: true }}
                        transition={{ delay: i * 0.05 }}
                        className="relative aspect-square overflow-hidden group cursor-pointer"
                      >
                        <video
                          src={ing.video}
                          autoPlay loop muted playsInline
                          className="absolute inset-0 w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                        />
                        <div className="absolute inset-0 bg-black/50 group-hover:bg-black/80 transition-all duration-500" />
                        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
                          <span className="text-[#D4AF37] font-serif text-lg md:text-xl font-bold mb-1 group-hover:mb-2 transition-all duration-300">{ing.name}</span>
                          <span className="text-white/60 font-mono text-[10px] tracking-wider">{ing.dose}</span>
                          <p className="text-stone-300 text-xs leading-relaxed mt-3 max-w-[200px] opacity-0 group-hover:opacity-100 transition-opacity duration-500 line-clamp-4">{ing.details}</p>
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 h-px bg-[#D4AF37]/0 group-hover:bg-[#D4AF37]/60 transition-all duration-500" />
                      </motion.div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Full nutrition info */}
        <section className="py-16 bg-stone-50">
          <div className="container mx-auto px-4 max-w-4xl">
            <div className="text-center mb-8">
              <h2 className="text-3xl font-serif text-[#1C1C1C] mb-4">Komplett næringsdeklarasjon</h2>
              <p className="text-stone-600">Alle doser og full ingrediensliste</p>
            </div>
            <NutritionAccordion />
          </div>
        </section>

        {/* EU Quality Section */}
        <section className="py-16 bg-white">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="bg-gradient-to-br from-[#F9F6F0] to-[#F5F0E6] p-8 md:p-12 border border-stone-200"
            >
              <div className="flex items-start gap-6">
                <div className="w-14 h-14 bg-[#D4AF37] flex items-center justify-center shrink-0">
                  <Shield className="w-7 h-7 text-black" />
                </div>
                <div>
                  <h2 className="font-serif text-2xl text-stone-900 mb-4">EU-godkjent kvalitet</h2>
                  <p className="text-stone-600 leading-relaxed mb-6">
                    Royal Tan produseres under strenge kvalitetskrav i EU-godkjent GMP-fabrikk. Alle ingredienser er godkjent av EFSA (European Food Safety Authority) og oppfyller de høyeste standardene for kosttilskudd i EU.
                  </p>
                  <ul className="grid md:grid-cols-2 gap-4 mb-6">
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <CheckCircle2 className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">GMP-sertifisert produksjon</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <CheckCircle2 className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">EFSA-godkjente ingredienser</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <CheckCircle2 className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">Produsert i henhold til EU-regelverk</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center">
                        <CheckCircle2 className="w-3 h-3 text-green-600" />
                      </div>
                      <span className="text-stone-700 text-sm">Gluten- og laktosefri</span>
                    </li>
                  </ul>
                  <Link href="/teknologi">
                    <span data-testid="link-teknologi" className="inline-flex items-center gap-2 text-[#D4AF37] font-semibold hover:underline cursor-pointer">
                      Les mer om teknologien bak Royal Tan
                      <ArrowRight className="w-4 h-4" />
                    </span>
                  </Link>
                  <div className="mt-6 pt-6 border-t border-stone-200">
                    <a 
                      href="https://royaltan.no" 
                      className="inline-flex items-center gap-2 bg-[#1C1C1C] text-white font-semibold px-6 py-3 hover:bg-[#2A2A2A] transition-colors"
                    >
                      Prøv Norges beste betakaroten
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        <OrderSection />
        <PageContentSection path="/virkestoffer" />
      </main>

      <Footer />
    </div>
  );
}
