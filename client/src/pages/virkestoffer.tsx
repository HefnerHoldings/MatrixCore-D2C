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

import { PageContentSection } from "@/components/PageContentSection";
import heroClip1 from "@assets/generated_videos/hero_honeycomb_drip.mp4";
import heroClip2 from "@assets/generated_videos/hero_orange_macro.mp4";
import heroClip3 from "@assets/generated_videos/hero_leaf_dewdrops.mp4";
import heroClip4 from "@assets/generated_videos/hero_copper_crystals.mp4";
import heroClip5 from "@assets/generated_videos/hero_pomegranate_seeds.mp4";
import heroClip6 from "@assets/generated_videos/hero_carrot_backlit.mp4";

const heroClips = [heroClip1, heroClip2, heroClip3, heroClip4, heroClip5, heroClip6];

import betakarotenImg from "@assets/ingredients/betakaroten.png";
import kobberImg from "@assets/ingredients/kobber.png";
import piperinImg from "@assets/ingredients/piperin.png";
import lecithinImg from "@assets/ingredients/lecithin.png";
import kolinbitartratImg from "@assets/ingredients/kolinbitartrat.png";
import kollagenImg from "@assets/ingredients/kollagen.png";
import vitaminCImg from "@assets/ingredients/vitamin-c.png";
import vitaminEImg from "@assets/ingredients/vitamin-e.png";
import sinkImg from "@assets/ingredients/sink.png";
import niacinImg from "@assets/ingredients/niacin.png";
import pantotensyreImg from "@assets/ingredients/pantotensyre.png";
import vitaminB6Img from "@assets/ingredients/vitamin-b6.png";
import riboflavinImg from "@assets/ingredients/riboflavin.png";
import tiaminImg from "@assets/ingredients/tiamin.png";
import folsyreImg from "@assets/ingredients/folsyre.png";
import biotinImg from "@assets/ingredients/biotin.png";
import vitaminB12Img from "@assets/ingredients/vitamin-b12.png";
import manganImg from "@assets/ingredients/mangan.png";
import selenImg from "@assets/ingredients/selen.png";
import jodImg from "@assets/ingredients/jod.png";
import kromImg from "@assets/ingredients/krom.png";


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
  const videoA = useRef<HTMLVideoElement>(null);
  const videoB = useRef<HTMLVideoElement>(null);
  const clipIndex = useRef(0);
  const activeSlot = useRef<"A" | "B">("A");
  const fadingRef = useRef(false);
  const [, forceRender] = useState(0);

  useEffect(() => {
    const vA = videoA.current;
    const vB = videoB.current;
    if (!vA || !vB) return;

    vA.src = heroClips[0];
    vB.src = heroClips[1];
    vA.playbackRate = 0.6;
    vB.playbackRate = 0.6;
    vA.style.opacity = "1";
    vB.style.opacity = "0";
    vA.play().catch(() => {});

    const onTimeUpdate = () => {
      const active = activeSlot.current === "A" ? vA : vB;
      const inactive = activeSlot.current === "A" ? vB : vA;
      if (fadingRef.current) return;
      if (active.duration - active.currentTime < 1.8) {
        fadingRef.current = true;
        const nextIdx = (clipIndex.current + 1) % heroClips.length;
        inactive.src = heroClips[nextIdx];
        inactive.currentTime = 0;
        inactive.playbackRate = 0.6;
        inactive.play().catch(() => {});

        active.style.opacity = "0";
        inactive.style.opacity = "1";

        setTimeout(() => {
          clipIndex.current = nextIdx;
          activeSlot.current = activeSlot.current === "A" ? "B" : "A";
          active.pause();
          const prepIdx = (nextIdx + 1) % heroClips.length;
          active.src = heroClips[prepIdx];
          active.load();
          fadingRef.current = false;
        }, 1800);
      }
    };

    vA.addEventListener("timeupdate", onTimeUpdate);
    vB.addEventListener("timeupdate", onTimeUpdate);
    return () => {
      vA.removeEventListener("timeupdate", onTimeUpdate);
      vB.removeEventListener("timeupdate", onTimeUpdate);
    };
  }, []);

  const scienceBreakdown = [
    {
      category: "Brunfarge & Pigmentering",
      ingredients: [
        {
          name: "Betakaroten",
          dose: "20 mg",
          details: "Et provitamin A som lagres i hudens fettlag. Forskning viser at jevnlig inntak over tid gir huden en gyllen undertone som oppfattes som sunnere enn solbrenthet.",
          image: betakarotenImg
        },
        {
          name: "Kobber",
          dose: "1 mg (100%)",
          details: "Kobber er helt avgjørende for enzymet tyrosinase, som kroppen bruker for å produsere melanin – ditt naturlige brune pigment.",
          image: kobberImg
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
          image: piperinImg
        },
        {
          name: "Lecithin",
          dose: "40 mg",
          details: "Betakaroten er fettløselig. Lecithin sikrer at virkestoffene emulgeres og tas opp i tarmen, selv om du spiser et magert måltid.",
          image: lecithinImg
        },
        {
          name: "Kolinbitartrat",
          dose: "83 mg",
          details: "Støtter cellemembranene og bidrar til normal fettmetabolisme i kroppen.",
          image: kolinbitartratImg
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
          image: kollagenImg
        },
        {
          name: "Vitamin C",
          dose: "200 mg (250%)",
          details: "Nødvendig for at kroppen skal kunne danne nytt kollagen. Fungerer også som en kraftig antioksidant som beskytter huden mot UV-skader.",
          image: vitaminCImg
        },
        {
          name: "Vitamin E",
          dose: "12 mg (100%)",
          details: "En kraftig antioksidant som beskytter cellene mot oksidativt stress og bidrar til å bevare hudens ungdommelighet.",
          image: vitaminEImg
        },
        {
          name: "Sink",
          dose: "10 mg (100%)",
          details: "Bidrar til normal proteinsyntese og vedlikehold av normal hud. Viktig for hudens evne til å reparere seg selv.",
          image: sinkImg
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
          image: niacinImg
        },
        {
          name: "Vitamin B5 (Pantotensyre)",
          dose: "6 mg (100%)",
          details: "Viktig for syntese og metabolisme av steroidhormoner, vitamin D og nevrotransmittere.",
          image: pantotensyreImg
        },
        {
          name: "Vitamin B6",
          dose: "1,4 mg (100%)",
          details: "Bidrar til normal proteinsyntese og energiomsetning. Viktig for immunforsvaret.",
          image: vitaminB6Img
        },
        {
          name: "Vitamin B2 (Riboflavin)",
          dose: "1,4 mg (100%)",
          details: "Bidrar til å opprettholde normal hud og syn. Støtter cellenes energiproduksjon.",
          image: riboflavinImg
        },
        {
          name: "Vitamin B1 (Tiamin)",
          dose: "1,1 mg (100%)",
          details: "Viktig for normal energiomsetning og nervesystemets funksjon.",
          image: tiaminImg
        },
        {
          name: "Folsyre",
          dose: "200 µg (100%)",
          details: "Bidrar til normal celledeling og aminosyresyntese. Viktig for dannelse av nye celler.",
          image: folsyreImg
        },
        {
          name: "Biotin",
          dose: "200 µg (100%)",
          details: "Bidrar til vedlikehold av normalt hår og hud. Essensielt for hår- og negle-helse.",
          image: biotinImg
        },
        {
          name: "Vitamin B12",
          dose: "10 µg (100%)",
          details: "Bidrar til normal dannelse av røde blodceller og reduserer tretthet og utmattelse.",
          image: vitaminB12Img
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
          image: manganImg
        },
        {
          name: "Selen",
          dose: "100 µg (100%)",
          details: "En viktig antioksidant som beskytter cellene mot oksidativt stress og støtter immunforsvaret.",
          image: selenImg
        },
        {
          name: "Jod",
          dose: "100 µg (100%)",
          details: "Bidrar til normal funksjon av skjoldbruskkjertelen og normal hudtilstand.",
          image: jodImg
        },
        {
          name: "Krom",
          dose: "40 µg (100%)",
          details: "Bidrar til normalt stoffskifte av makronæringsstoffer og opprettholdelse av normalt blodsukker.",
          image: kromImg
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
            <video
              ref={videoA}
              muted
              playsInline
              className="absolute inset-0 w-full h-full object-cover transition-opacity duration-[1800ms] ease-in-out"
              style={{ opacity: 1 }}
            />
            <video
              ref={videoB}
              muted
              playsInline
              className="absolute inset-0 w-full h-full object-cover transition-opacity duration-[1800ms] ease-in-out"
              style={{ opacity: 0 }}
            />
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

        <section className="relative z-20 -mt-10" data-testid="variant-c">
            {(() => {
              let num = 0;
              return scienceBreakdown.map((category, catIdx) => (
                <div key={catIdx}>
                  <div className="py-12 bg-[#1C1C1C] pb-[40px] pt-[40px]">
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
                        initial={{ opacity: 0, y: 30 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: "-50px" }}
                        transition={{ duration: 0.8, ease: "easeOut" }}
                        className={`py-16 md:py-20 ${isEven ? "bg-[#FAFAF5]" : "bg-white"}`}
                      >
                        <div className="container mx-auto px-4 max-w-6xl">
                          <div className={`flex flex-col ${isEven ? "md:flex-row-reverse" : "md:flex-row"} gap-8 md:gap-16 items-center`}>
                            <div className="md:w-2/5 relative aspect-[4/3] w-full overflow-hidden">
                              <img
                                src={ing.image}
                                alt={ing.name}
                                loading="lazy"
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
