import { useState, useEffect, useRef } from "react";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Sun, Sparkles, Zap, Shield, Leaf, Factory, FlaskRound, BadgeCheck, Beaker } from "lucide-react";
import { Link } from "wouter";
import heroImage from "@assets/royal_tan_laboratory_jpg_1769075679353.jpg";
import labVideo from "@assets/generated_videos/laboratory_science.mp4";
import euLabTestingVideo from "@assets/generated_videos/quality/eu_lab_testing.mp4";
import efsaApprovalVideo from "@assets/generated_videos/quality/efsa_approval_docs.mp4";
import gmpProductionVideo from "@assets/generated_videos/quality/gmp_production_line.mp4";
import capsuleAnalysisVideo from "@assets/generated_videos/quality/capsule_analysis.mp4";

const qualityVideos = [
  euLabTestingVideo,
  efsaApprovalVideo,
  gmpProductionVideo,
  capsuleAnalysisVideo
];
import piperinImg from "@/assets/images/piperin.png";
import lecithinImg from "@/assets/images/lecithin.png";
import kolinbitartratImg from "@/assets/images/kolinbitartrat.png";
import blackCarrotImg from "@/assets/images/black-carrot.png";
import goldSourceImg from "@/assets/images/gold-source.png";
import { OrderSection } from "@/components/landing/OrderSection";

export default function Teknologi() {
  const [currentQualityIndex, setCurrentQualityIndex] = useState(0);
  const [nextQualityIndex, setNextQualityIndex] = useState(1);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const qualityVideoRef = useRef<HTMLVideoElement>(null);
  const nextQualityVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = qualityVideoRef.current;
    if (!video) return;
    
    const handleTimeUpdate = () => {
      if (video.duration - video.currentTime < 0.5 && !isTransitioning) {
        setIsTransitioning(true);
        if (nextQualityVideoRef.current) {
          nextQualityVideoRef.current.currentTime = 0;
          nextQualityVideoRef.current.play().catch(() => {});
        }
      }
    };
    
    const handleEnded = () => {
      setCurrentQualityIndex(nextQualityIndex);
      setNextQualityIndex((nextQualityIndex + 1) % qualityVideos.length);
      setIsTransitioning(false);
    };
    
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('ended', handleEnded);
    return () => {
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('ended', handleEnded);
    };
  }, [nextQualityIndex, isTransitioning]);

  useEffect(() => {
    const video = qualityVideoRef.current;
    if (video) {
      video.play().catch(() => {});
    }
  }, [currentQualityIndex]);

  return (
    <div className="min-h-screen bg-background">
      <SEOHead 
        title="Teknologien bak Royal Tan | Betakaroten.pro"
        description="Oppdag den avanserte formuleringen bak Royal Tan. Lær om Black Carrot-ekstrakt, Gold Source betakaroten og bio-enhancers som maksimerer opptaket."
        keywords="betakaroten teknologi, black carrot ekstrakt, gold source betakaroten, naturlig brunfarge, piperin opptak"
        canonicalPath="/teknologi"
      />
      <Header />
      <main>
        {/* Hero */}
        <section className="relative pt-40 pb-16 md:pt-48 md:pb-24 text-white overflow-hidden">
          <video 
            autoPlay 
            loop 
            muted 
            playsInline
            className="absolute inset-0 w-full h-full object-cover z-0"
            poster={heroImage}
          >
            <source src={labVideo} type="video/mp4" />
          </video>
          <div className="absolute inset-0 bg-gradient-to-b from-[#0D0D0D]/70 via-[#1C1C1C]/60 to-[#1C1C1C]/90 z-10" />
          <div className="container mx-auto px-4 max-w-4xl relative z-20">
            <Link href="/" className="inline-flex items-center gap-2 text-stone-400 hover:text-white mb-8 transition-colors">
              <ArrowLeft size={16} />
              <span className="text-sm">Tilbake til forsiden</span>
            </Link>
            
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
                Vitenskap & Teknologi
              </span>
              <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl mb-6">
                Hvorfor <span className="text-[#D4AF37]">Royal Tan</span> virker
              </h1>
              <p className="text-xl text-stone-300 leading-relaxed max-w-2xl">
                Vitenskapen bak formuleringen – fra råstoffkvalitet til bio-enhancers som maksimerer opptak.
              </p>
            </motion.div>
          </div>
        </section>

        {/* Quality & Safety */}
        <section className="py-16 md:py-24 bg-stone-50">
          <div className="container mx-auto px-4 max-w-5xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="bg-white rounded-lg overflow-hidden border border-stone-200 shadow-lg"
            >
              <div className="aspect-[21/9] w-full overflow-hidden relative">
                <video
                  ref={qualityVideoRef}
                  key={`quality-${currentQualityIndex}`}
                  src={qualityVideos[currentQualityIndex]}
                  autoPlay
                  muted
                  playsInline
                  preload="auto"
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${isTransitioning ? 'opacity-0' : 'opacity-100'}`}
                />
                <video
                  ref={nextQualityVideoRef}
                  key={`quality-next-${nextQualityIndex}`}
                  src={qualityVideos[nextQualityIndex]}
                  muted
                  playsInline
                  preload="auto"
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${isTransitioning ? 'opacity-100' : 'opacity-0'}`}
                />
              </div>
              <div className="p-8 md:p-12">
                <div className="flex items-start gap-6 mb-8">
                  <div className="w-14 h-14 rounded-xl bg-[#D4AF37] flex items-center justify-center shrink-0">
                    <Shield className="w-7 h-7 text-black" />
                  </div>
                  <div>
                    <h2 className="font-serif text-3xl text-stone-900 mb-4">EU-godkjent kvalitet</h2>
                    <p className="text-stone-600 leading-relaxed text-lg">
                      Royal Tan produseres under strenge kvalitetskrav i EU-godkjent GMP-fabrikk. Alle ingredienser er godkjent av EFSA (European Food Safety Authority) og oppfyller de høyeste standardene for kosttilskudd i EU.
                    </p>
                  </div>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex items-center gap-4 bg-stone-50 rounded-xl p-4">
                    <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                      <BadgeCheck className="w-5 h-5 text-green-600" />
                    </div>
                    <span className="text-stone-800 font-medium">GMP-sertifisert produksjon</span>
                  </div>
                  <div className="flex items-center gap-4 bg-stone-50 rounded-xl p-4">
                    <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                      <BadgeCheck className="w-5 h-5 text-green-600" />
                    </div>
                    <span className="text-stone-800 font-medium">EFSA-godkjente ingredienser</span>
                  </div>
                  <div className="flex items-center gap-4 bg-stone-50 rounded-xl p-4">
                    <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                      <Factory className="w-5 h-5 text-green-600" />
                    </div>
                    <span className="text-stone-800 font-medium">Produsert i henhold til EU-regelverk</span>
                  </div>
                  <div className="flex items-center gap-4 bg-stone-50 rounded-xl p-4">
                    <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                      <BadgeCheck className="w-5 h-5 text-green-600" />
                    </div>
                    <span className="text-stone-800 font-medium">Gluten- og laktosefri</span>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Gold Source */}
        <section className="py-0 bg-gradient-to-br from-[#1C1C1C] to-[#0C0C0C]">
          <div className="grid md:grid-cols-2">
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="p-8 md:p-16 lg:p-20 flex flex-col justify-center order-2 md:order-1"
            >
              <div className="max-w-xl">
                <div className="w-14 h-14 rounded-xl bg-[#D4AF37] flex items-center justify-center mb-6">
                  <Sun className="w-7 h-7 text-black" />
                </div>
                <h2 className="font-serif text-3xl md:text-4xl text-white mb-4">Gold Source Betakaroten</h2>
                <p className="text-gray-300 leading-relaxed mb-8 text-lg">
                  Vi bruker kun betakaroten fra «Gold Source»-kvalitet – de reneste og mest bioaktive kildene tilgjengelig. I motsetning til billigere syntetiske alternativer, gir dette en varm, gyllen tone uten den karakteristiske oransje fargen.
                </p>
                
                <div className="space-y-4">
                  <div className="flex items-start gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-black" />
                    </div>
                    <div>
                      <span className="font-medium text-white">Høyere biotilgjengelighet</span>
                      <p className="text-sm text-gray-400 mt-1">Opptil 3x bedre opptak enn syntetiske kilder</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-black" />
                    </div>
                    <div>
                      <span className="font-medium text-white">Naturlig brunfarge</span>
                      <p className="text-sm text-gray-400 mt-1">Varm, gyllen tone uten oransje skjær</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-black" />
                    </div>
                    <div>
                      <span className="font-medium text-white">Varig resultat</span>
                      <p className="text-sm text-gray-400 mt-1">Jevn og langvarig effekt over tid</p>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
            <motion.div
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true }}
              className="aspect-square md:aspect-auto min-h-[400px] md:min-h-0 overflow-hidden order-1 md:order-2"
            >
              <img src={goldSourceImg} alt="Gold Source Betakaroten" className="w-full h-full object-cover" />
            </motion.div>
          </div>
        </section>

        {/* Black Carrot */}
        <section className="py-0 bg-white">
          <div className="grid md:grid-cols-2">
            <motion.div
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true }}
              className="aspect-square md:aspect-auto min-h-[400px] md:min-h-0 overflow-hidden"
            >
              <img src={blackCarrotImg} alt="Sort gulrot - Black Carrot" className="w-full h-full object-cover" />
            </motion.div>
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="p-8 md:p-16 lg:p-20 flex flex-col justify-center"
            >
              <div className="max-w-xl">
                <div className="w-14 h-14 rounded-xl bg-[#1C1C1C] flex items-center justify-center mb-6">
                  <Leaf className="w-7 h-7 text-[#D4AF37]" />
                </div>
                <h2 className="font-serif text-3xl md:text-4xl text-stone-900 mb-4">Black Carrot-ekstrakt</h2>
                <p className="text-stone-600 leading-relaxed mb-8 text-lg">
                  Black Carrot (sort gulrot) fra Tyrkia er hemmeligheten bak Royal Tans dype, naturlige brunfarge. Denne sjeldne grønnsaken har vært dyrket i tusenvis av år og inneholder naturlige pigmenter som gir en mørkere, rikere tone enn vanlig betakaroten.
                </p>
                
                <div className="space-y-4">
                  <div className="flex items-start gap-4">
                    <div className="w-8 h-8 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                      <span className="text-sm text-black font-bold">1</span>
                    </div>
                    <div>
                      <span className="font-medium text-stone-800">Mørkere pigmentering</span>
                      <p className="text-sm text-stone-600 mt-1">Gir en dypere, mer naturlig brunfarge uten oransjeskjær</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-4">
                    <div className="w-8 h-8 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                      <span className="text-sm text-black font-bold">2</span>
                    </div>
                    <div>
                      <span className="font-medium text-stone-800">Rik på antocyaniner</span>
                      <p className="text-sm text-stone-600 mt-1">Kraftige antioksidanter som beskytter cellene mot oksidativt stress</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-4">
                    <div className="w-8 h-8 rounded-full bg-[#D4AF37] flex items-center justify-center shrink-0">
                      <span className="text-sm text-black font-bold">3</span>
                    </div>
                    <div>
                      <span className="font-medium text-stone-800">Balansert farge</span>
                      <p className="text-sm text-stone-600 mt-1">Kombinert med Gold Source-betakaroten for en gyllen, soldrektig glød</p>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Bio-enhancers */}
        <section className="py-16 md:py-20 bg-[#0C0C0C]">
          <div className="container mx-auto px-4 max-w-4xl">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="text-center mb-12"
            >
              <div className="w-14 h-14 rounded-xl bg-[#D4AF37]/20 flex items-center justify-center mb-6 mx-auto">
                <Beaker className="w-7 h-7 text-[#D4AF37]" />
              </div>
              <h2 className="font-serif text-3xl text-white mb-4">Bio-enhancers: Nøkkelen til opptak</h2>
              <p className="text-gray-400 max-w-2xl mx-auto">
                Det hjelper ikke å ta betakaroten hvis kroppen ikke klarer å absorbere det. Derfor har vi inkludert tre kraftige bio-enhancers.
              </p>
            </motion.div>

            <div className="grid md:grid-cols-3 gap-6">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0 }}
                className="bg-white/5 rounded-xl overflow-hidden border border-white/10"
              >
                <div className="aspect-square w-full overflow-hidden">
                  <img src={piperinImg} alt="Piperin fra sort pepper" className="w-full h-full object-cover" />
                </div>
                <div className="p-6">
                  <h3 className="font-semibold text-white mb-2">Piperin</h3>
                  <p className="text-sm text-[#D4AF37]/80 mb-3">Fra sort pepper (<em>Piper nigrum</em>)</p>
                  <p className="text-sm text-gray-400">
                    Studier viser at piperin kan øke opptaket av betakaroten med opptil 150-200%. Det fungerer ved å hemme enzymer som normalt bryter ned næringsstoffer før de absorberes.
                  </p>
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="bg-white/5 rounded-xl overflow-hidden border border-white/10"
              >
                <div className="aspect-square w-full overflow-hidden">
                  <img src={lecithinImg} alt="Lecithin fra solsikke" className="w-full h-full object-cover" />
                </div>
                <div className="p-6">
                  <h3 className="font-semibold text-white mb-2">Lecithin</h3>
                  <p className="text-sm text-[#D4AF37]/80 mb-3">Fra solsikke (<em>Helianthus annuus</em>)</p>
                  <p className="text-sm text-gray-400">
                    Betakaroten er fettløselig. Lecithin emulgerer virkestoffene og sikrer opptak i tarmen – selv om du spiser et magert måltid.
                  </p>
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.2 }}
                className="bg-white/5 rounded-xl overflow-hidden border border-white/10"
              >
                <div className="aspect-square w-full overflow-hidden">
                  <img src={kolinbitartratImg} alt="Kolinbitartrat molekyl" className="w-full h-full object-cover" />
                </div>
                <div className="p-6">
                  <h3 className="font-semibold text-white mb-2">Kolinbitartrat</h3>
                  <p className="text-sm text-[#D4AF37]/80 mb-3">Essensielt næringsstoff</p>
                  <p className="text-sm text-gray-400">
                    Støtter cellemembranene og bidrar til normal fettmetabolisme. Dette sikrer at de fettløselige vitaminene transporteres effektivt i kroppen.
                  </p>
                </div>
              </motion.div>
            </div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="mt-10 bg-[#D4AF37]/10 border border-[#D4AF37]/20 rounded-2xl p-8 text-center"
            >
              <p className="text-lg font-medium text-[#D4AF37] mb-2">Resultatet?</p>
              <p className="text-gray-300">
                Du får mer effekt ut av hver milligram betakaroten sammenlignet med vanlige tilskudd uten bio-enhancers.
              </p>
            </motion.div>
          </div>
        </section>

        {/* CTA to Virkestoffer */}
        <section className="py-16 bg-white">
          <div className="container mx-auto px-4 max-w-4xl text-center">
            <h2 className="font-serif text-stone-900 mb-4 font-bold text-[27px]">Vil du se alle ingrediensene?</h2>
            <p className="text-stone-600 mb-6">
              Se full oversikt over alle 21 aktive ingredienser med nøyaktige doser og vitenskapelig dokumenterte effekter.
            </p>
            <Link href="/virkestoffer">
              <span data-testid="link-virkestoffer" className="inline-flex items-center gap-2 bg-[#D4AF37] text-black font-semibold px-6 py-3 rounded-full hover:bg-[#C4A035] transition-colors cursor-pointer">
                Se alle virkestoffer
                <Sparkles className="w-4 h-4" />
              </span>
            </Link>
          </div>
        </section>

        <OrderSection />
      </main>
      <Footer />
    </div>
  );
}
