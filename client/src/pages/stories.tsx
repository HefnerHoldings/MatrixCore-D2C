import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { Quote, ArrowRight, Sun, Calendar, CheckCircle2, MapPin, Star } from "lucide-react";
import { Link } from "wouter";
import marianneImage from "@assets/generated_images/tanned_scandinavian_woman_natural_portrait.webp";
import sofieImage from "@assets/generated_images/young_nordic_woman_outdoor_cafe_portrait.webp";
import lisaImage from "@assets/generated_images/professional_nordic_woman_city_portrait.webp";
import leneImage from "@assets/generated_images/scandinavian_influencer_portrait_golden_tan.webp";
import tabletImage from "@assets/_DSC4139_1768375786166.jpg";

const stories = [
  {
    id: "marianne",
    name: "Marianne Svendsen",
    age: 36,
    location: "Vormedal, Karmøy",
    image: marianneImage,
    headline: "Nå blir jeg brun på rekordtid",
    summary: "Trebarnsmoren slet med soleksem hele livet. Et betakaroten-tilskudd endret alt.",
    quote: "Det føles nesten som medisin for huden min. Jeg trodde aldri jeg skulle få oppleve å bli så brun.",
    featured: true
  },
  {
    id: "lene",
    name: "Lene Angelica Nilsen",
    age: 32,
    location: "Oslo",
    image: leneImage,
    headline: "Derfor velger jeg Royal Tan",
    summary: "Influenceren har testet mange betakaroten-produkter. Valget falt på Royal Tan.",
    quote: "Jeg ser på Royal Tan som et multiprodukt – det hjelper mot soleksem, gir meg brunfarge, og styrker hår, negler og hud.",
    featured: false
  },
  {
    id: "sofie",
    name: "Sofie Haugen",
    age: 28,
    location: "Bergen",
    image: sofieImage,
    headline: "Endelig en naturlig glødd hele året",
    summary: "Som student hadde Sofie aldri tid til soling. Nå får hun komplimenter for gløden sin året rundt.",
    quote: "Venner spør om jeg har vært på ferie. Sannheten er at jeg bare tar Royal Tan hver dag!",
    featured: false
  },
  {
    id: "lisa",
    name: "Lisa Andersen",
    age: 45,
    location: "Oslo",
    image: lisaImage,
    headline: "Fra blek til gylden på fire uker",
    summary: "Etter 20 år med kontorjobb var Lisa alltid blekest i rommet. Ikke lenger.",
    quote: "Kollegene mine trodde jeg hadde begynt å bruke solarium. Jeg bare smiler og tar pillene mine.",
    featured: false
  }
];

export default function StoriesPage() {
  return (
    <div className="min-h-screen bg-white font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead 
        title="Kundehistorier - Ekte erfaringer med betakaroten fra Royal Tan"
        description="Les ekte historier fra nordmenn som har oppnådd naturlig brunfarge med Royal Tan betakaroten. Marianne, Lene, Sofie og Lisa deler sine erfaringer."
        keywords="betakaroten erfaringer, Royal Tan anmeldelser, kundehistorier betakaroten, soleksem løsning, naturlig brunfarge"
        canonicalPath="/historier"
      />
      <Header />
      
      <main className="pt-32">
        {/* Page Header */}
        <section className="container mx-auto px-4 max-w-5xl text-center mb-16">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 bg-[#D4AF37]/10 text-[#D4AF37] px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest mb-6"
          >
            <Sun size={12} fill="currentColor" />
            <span>Kundeerfaringer</span>
          </motion.div>
          
          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-4xl md:text-5xl lg:text-6xl font-serif text-[#1C1C1C] mb-6 leading-tight"
          >
            Ekte historier fra <br/>
            <span className="italic text-[#D4AF37]">fornøyde kunder</span>
          </motion.h1>

          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-lg md:text-xl text-stone-500 max-w-2xl mx-auto leading-relaxed"
          >
            Les om hvordan Royal Tan har hjulpet nordmenn over hele landet med å oppnå den perfekte sommergløden.
          </motion.p>
        </section>

        {/* Featured Story */}
        <section className="container mx-auto px-4 max-w-6xl mb-20">
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="bg-[#1C1C1C] rounded-[2rem] overflow-hidden shadow-2xl"
          >
            <div className="grid lg:grid-cols-2">
              <div className="relative aspect-[3/4] lg:aspect-auto">
                <img 
                  src={marianneImage} 
                  alt="Marianne Svendsen" 
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-6 left-6 bg-[#D4AF37] text-black px-4 py-2 rounded-full text-xs font-bold uppercase tracking-wider">
                  Hovedhistorie
                </div>
              </div>
              <div className="p-8 md:p-12 lg:p-16 flex flex-col justify-center">
                <div className="flex items-center gap-2 text-stone-400 text-sm mb-4">
                  <MapPin size={14} />
                  <span>Vormedal, Karmøy</span>
                </div>
                <h2 className="text-3xl md:text-4xl font-serif text-white mb-4">
                  "{stories[0].headline}"
                </h2>
                <p className="text-stone-300 mb-6 leading-relaxed">
                  {stories[0].name} ({stories[0].age}) har slitt med soleksem hele livet. Mens andre nøt sommersolen, måtte hun dekke seg til med langbukser og høyhalsede topper. Helt til hun oppdaget Royal Tan.
                </p>
                <blockquote className="border-l-4 border-[#D4AF37] pl-6 mb-8">
                  <p className="text-xl font-serif text-white italic">
                    "{stories[0].quote}"
                  </p>
                </blockquote>
                <Link href="/historier/marianne" className="inline-flex items-center gap-2 bg-[#D4AF37] text-black px-6 py-3 rounded-full font-bold hover:bg-white transition-colors w-fit">
                  Les hele historien <ArrowRight size={18} />
                </Link>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Other Stories Grid */}
        <section className="container mx-auto px-4 max-w-6xl mb-24">
          <h3 className="text-2xl font-serif text-[#1C1C1C] mb-8 text-center">Flere suksesshistorier</h3>
          <div className="grid md:grid-cols-3 gap-6">
            {stories.slice(1).map((story, idx) => (
              <Link key={story.id} href={`/historier/${story.id}`}>
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.4 + idx * 0.1 }}
                  className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-lg hover:shadow-xl transition-shadow group cursor-pointer"
                >
                  <div className="relative aspect-[3/4] overflow-hidden">
                    <img 
                      src={story.image} 
                      alt={story.name} 
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    {story.id === "lene" && (
                      <div className="absolute top-4 left-4 bg-[#D4AF37] text-black px-3 py-1 rounded-full text-xs font-bold uppercase">
                        Influencer
                      </div>
                    )}
                  </div>
                  <div className="p-5">
                    <div className="flex items-center gap-2 text-stone-400 text-xs mb-2">
                      <MapPin size={12} />
                      <span>{story.location}</span>
                    </div>
                    <h4 className="text-lg font-serif text-[#1C1C1C] mb-1">{story.name}, {story.age}</h4>
                    <p className="text-[#D4AF37] font-medium text-sm mb-2">"{story.headline}"</p>
                    <p className="text-stone-600 text-xs mb-3 line-clamp-2">{story.summary}</p>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1 text-[#D4AF37]">
                        {[...Array(5)].map((_, i) => <Star key={i} size={12} fill="currentColor" />)}
                      </div>
                      <span className="text-xs text-stone-400 group-hover:text-[#D4AF37] transition-colors flex items-center gap-1">
                        Les mer <ArrowRight size={12} />
                      </span>
                    </div>
                  </div>
                </motion.div>
              </Link>
            ))}
          </div>
        </section>

        {/* Marianne Full Story Section */}
        <section className="bg-stone-50 py-20">
          <div className="container mx-auto px-4 max-w-3xl">
            <div className="text-center mb-12">
              <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Fra VG Annonsørinnhold</span>
              <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-4">
                Oppdaget Royal Tan: Nå kan jeg nyte sommersola som alle andre
              </h2>
              <p className="text-stone-500">Marianne Svendsen (36) fra Vormedal</p>
            </div>

            <div className="bg-white rounded-2xl p-8 md:p-12 shadow-lg">
              <p className="text-2xl font-serif text-[#1C1C1C] leading-relaxed mb-8">
                Trebarnsmoren fra Vormedal på Karmøy har slitt med soleksem i hele sitt voksne liv. Mens andre finner fram shorts og bikini når vårsola titter fram, har hun pleid å dekke seg til med langbukser og høyhalsede topper.
              </p>

              <p className="text-lg text-stone-700 leading-relaxed mb-8">
                – På det verste har jeg hatt store, røde prikker over hele kroppen – og jeg har våknet om natten fordi jeg har klødd overalt. Eneste kur har vært å holde seg mye borte fra sola. Ulempen er jo at jeg da heller ikke får farge, sier hun.
              </p>

              <p className="text-lg text-stone-700 leading-relaxed mb-8">
                Helt til hun ble tipset om å prøve Royal Tan – et av Norges sterkeste og mest potente betakarotentilskudd.
              </p>

              <div className="bg-[#D4AF37]/5 border-l-4 border-[#D4AF37] p-8 my-10 rounded-r-xl">
                <Quote className="text-[#D4AF37] mb-4 opacity-50" size={32} />
                <p className="text-xl font-serif text-[#1C1C1C] italic mb-0">
                  "Folk skryter mye av betakaroten, men jeg hadde aldri trodd at det skulle funke så bra! Nå trenger jeg ikke være mye ute i sola for å få farge, dermed har også soleksemen min blitt mye bedre."
                </p>
              </div>

              <h3 className="text-2xl font-bold text-[#1C1C1C] mb-4 mt-12">Får farge kjempefort</h3>
              <p className="text-lg text-stone-700 leading-relaxed mb-6">
                Svendsen bestilte sin første pakke med Royal Tan i 2022 – og har ikke sett seg tilbake siden. Effekten lot nemlig ikke vente på seg. Kløe og prikker er byttet ut med gyllen sommerhud.
              </p>
              <p className="text-lg text-stone-700 leading-relaxed mb-8">
                – Jeg har jo aldri blitt brun før, men nå blir jeg det på rekordtid. En ting som er veldig kjekt med Royal Tan er at du ikke blir oransje, men gyllen.
              </p>

              <div className="my-12">
                <div className="relative rounded-2xl overflow-hidden bg-[#1C1C1C] text-white p-8 md:p-12 shadow-xl">
                   <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37] rounded-full blur-[100px] opacity-20" />
                   
                   <div className="relative z-10 flex flex-col md:flex-row gap-8 items-center">
                     <img src={tabletImage} alt="Royal Tan Tabletter" className="w-48 h-auto rounded-xl shadow-lg rotate-3" />
                     <div>
                       <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-2 block">Hovedingredienser</span>
                       <h4 className="text-2xl font-serif mb-4">Derfor virker Royal Tan</h4>
                       <ul className="space-y-3 text-gray-300 text-sm mb-6">
                         <li className="flex gap-3">
                           <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                           <span><strong>Betakaroten:</strong> Gir raskere og dypere farge</span>
                         </li>
                         <li className="flex gap-3">
                           <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                           <span><strong>Black Carrot:</strong> Mørkere fargestoff som hindrer oransjeskjær</span>
                         </li>
                         <li className="flex gap-3">
                           <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                           <span><strong>Kollagen:</strong> Motvirker rynker og fine linjer</span>
                         </li>
                         <li className="flex gap-3">
                           <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                           <span><strong>Kobber:</strong> Sørger for normal pigmentering</span>
                         </li>
                       </ul>
                       <button 
                          onClick={() => document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' })}
                          className="bg-[#D4AF37] text-black px-6 py-2 rounded-full font-bold text-sm hover:bg-white transition-colors"
                        >
                          Oppdag Royal Tan - 40% rabatt
                        </button>
                     </div>
                   </div>
                </div>
              </div>

              <h3 className="text-2xl font-bold text-[#1C1C1C] mb-4 mt-12">Starter behandlingen tidlig</h3>
              <p className="text-lg text-stone-700 leading-relaxed mb-6">
                Marianne bruker kosttilskuddet jevnlig gjennom sommerhalvåret og starter opp litt før påske.
              </p>
              <p className="text-lg text-stone-700 leading-relaxed mb-8">
                – For min del er dette medisin. Det er viktig å ha et «forsvar» klart før vårsola kommer – akkurat som man starter med allergitabletter i god tid før pollensesongen. Deretter tar jeg det daglig i rundt seks måneder.
              </p>

              <div className="bg-[#D4AF37]/5 border-l-4 border-[#D4AF37] p-8 my-10 rounded-r-xl">
                <Quote className="text-[#D4AF37] mb-4 opacity-50" size={32} />
                <p className="text-xl font-serif text-[#1C1C1C] italic mb-0">
                  "Det er enkelt å bestille produktet på nett – og det dukker opp i postkassen etter få dager. Jeg tipper det er mange rundt omkring som sliter med soleksem. Derfor er det viktig å fortelle at det faktisk finnes en løsning som kan hjelpe."
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="py-20 bg-white">
          <div className="container mx-auto px-4 text-center">
            <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-6">Klar for din egen suksesshistorie?</h2>
            <p className="text-stone-600 mb-8 max-w-xl mx-auto">
              Bli med de tusenvis av nordmenn som allerede har oppdaget hemmeligheten bak den perfekte gløden.
            </p>
            <button 
              onClick={() => document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' })}
              className="bg-[#1C1C1C] text-white px-8 py-4 rounded-full font-bold text-lg hover:bg-[#D4AF37] hover:shadow-xl transition-all inline-flex items-center gap-2"
            >
              Start din reise i dag <ArrowRight size={20} />
            </button>
            <p className="mt-4 text-xs text-stone-400">14 dagers angrerett • Ingen bindingstid • Fri frakt</p>
          </div>
        </section>

        <OrderSection />
      </main>

      <Footer />
    </div>
  );
}
