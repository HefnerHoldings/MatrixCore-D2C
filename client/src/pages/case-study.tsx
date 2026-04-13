import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { Quote, ArrowRight, Sun, Calendar, CheckCircle2 } from "lucide-react";
import marianneImage from "@assets/generated_images/tanned_scandinavian_woman_natural_portrait.webp";
import tabletImage from "@assets/_DSC4139_1768375786166.jpg";

export default function CaseStudyPage() {
  return (
    <div className="min-h-screen bg-white font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead 
        title="Mariannes historie - Fra soleksem til naturlig brunfarge med betakaroten"
        description="Marianne (36) slet med soleksem hele livet. Les hvordan Royal Tan betakaroten endret alt, og hvordan hun nå blir brun på rekordtid."
        keywords="soleksem løsning, betakaroten mot soleksem, Marianne betakaroten, Royal Tan erfaring, naturlig brunfarge"
        canonicalPath="/historier/marianne"
        ogType="article"
        articlePublishedTime="2025-03-15"
        articleAuthor="Royal Tan"
      />
      <Header />
      
      <main className="pt-32">
        {/* Article Header */}
        <section className="container mx-auto px-4 max-w-4xl text-center mb-12">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 bg-[#D4AF37]/10 text-[#D4AF37] px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest mb-6"
          >
            <Sun size={12} fill="currentColor" />
            <span>Kundeerfaring</span>
          </motion.div>
          
          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-3xl md:text-5xl lg:text-6xl font-serif text-[#1C1C1C] mb-6 leading-tight"
          >
            Oppdaget Royal Tan: <br/>
            <span className="italic text-[#D4AF37]">"Nå blir jeg brun på rekordtid"</span>
          </motion.h1>

          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-lg md:text-xl text-stone-500 max-w-2xl mx-auto leading-relaxed"
          >
            I årevis slet Marianne (36) med at solen ga mer kløe enn farge. Løsningen fant hun i et norsk betakaroten-produkt som endret alt.
          </motion.p>
        </section>

        {/* Hero Image */}
        <section className="container mx-auto px-4 max-w-5xl mb-16">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.3 }}
            className="relative rounded-[2rem] overflow-hidden shadow-2xl aspect-[16/9]"
          >
            <img 
              src={marianneImage} 
              alt="Marianne nyter solen" 
              className="w-full h-full object-cover"
            />
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-8 md:p-12">
              <p className="text-white/90 text-sm md:text-base font-medium max-w-xl">
                – Tidligere måtte jeg gjemme meg i skyggen. Nå nyter jeg solen som alle andre, sier Marianne Svendsen (36).
              </p>
            </div>
          </motion.div>
        </section>

        {/* Article Content */}
        <section className="container mx-auto px-4 max-w-3xl mb-24">
          <div className="mx-auto">
            <p className="text-2xl font-serif text-[#1C1C1C] leading-relaxed mb-8">
              For mange er sommeren årets høydepunkt, men for Marianne Svendsen fra Vormedal var den lenge forbundet med frustrasjon. 
            </p>

            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              – Jeg har slitt med sensitiv hud og soleksem nesten hele livet. Det begynte alltid med små, røde prikker som klødde infernalsk. Ofte våknet jeg om natten av at det klødde sånn. Konsekvensen var at jeg måtte holde meg unna solen, og dermed fikk jeg heller aldri noe farge, forteller 36-åringen.
            </p>

            <div className="bg-[#D4AF37]/5 border-l-4 border-[#D4AF37] p-8 my-10 rounded-r-xl">
              <Quote className="text-[#D4AF37] mb-4 opacity-50" size={32} />
              <p className="text-xl font-serif text-[#1C1C1C] italic mb-0">
                "Det føles nesten som medisin for huden min. Jeg trodde aldri jeg skulle få oppleve å bli så brun."
              </p>
            </div>

            <h3 className="text-2xl font-bold text-[#1C1C1C] mb-4 mt-12">Vendepunktet kom før påske</h3>
            <p className="text-lg text-stone-700 leading-relaxed mb-6">
              Marianne hadde nesten gitt opp håpet om å få den gylne sommergløden, da hun kom over en annonse for Royal Tan. Skeptisk, men villig til å prøve alt, bestilte hun sin første pakke rett før påsken for et par år siden.
            </p>
            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              – Jeg tenkte at det ikke kunne skade å prøve. Jeg begynte å ta tablettene et par uker før solen virkelig begynte å ta, og merket raskt en endring.
            </p>

            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              Resultatet lot ikke vente på seg. For første gang på så lenge hun kunne huske, reagerte ikke huden negativt på solstrålene. I stedet for røde prikker og kløe, kom fargen.
            </p>

            <h3 className="text-2xl font-bold text-[#1C1C1C] mb-4 mt-12">Gyllenbrun på rekordtid</h3>
            <p className="text-lg text-stone-700 leading-relaxed mb-6">
              – Nå blir jeg brun på rekordtid! Og det beste av alt er fargen – den er dyp og gyllen, ikke oransje som jeg har sett med andre produkter. Jeg føler meg så mye freshere, sier Marianne entusiastisk.
            </p>
            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              Hemmeligheten bak Royal Tan ligger i kombinasjonen av ingredienser. Produktet inneholder betakaroten fra sort gulrot («Black Carrot»), som er kjent for å gi en dypere og mer naturlig fargetone enn tradisjonell betakaroten. I tillegg er det tilsatt kobber, som bidrar til normal hudpigmentering, samt sink, biotin og kollagen som styrker huden.
            </p>

            <div className="my-12">
              <div className="relative rounded-2xl overflow-hidden bg-[#1C1C1C] text-white p-8 md:p-12 shadow-xl">
                 <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37] rounded-full blur-[100px] opacity-20" />
                 
                 <div className="relative z-10 flex flex-col md:flex-row gap-8 items-center">
                   <img src={tabletImage} alt="Royal Tan Tabletter" className="w-48 h-auto rounded-xl shadow-lg rotate-3" loading="lazy" decoding="async" />
                   <div>
                     <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-2 block">Fakta om produktet</span>
                     <h4 className="text-2xl font-serif mb-4">Dette er Royal Tan</h4>
                     <ul className="space-y-3 text-gray-300 text-sm mb-6">
                       <li className="flex gap-3">
                         <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                         <span><strong>Betakaroten (Gold Source):</strong> Gir dyp farge uten oransjeskjær</span>
                       </li>
                       <li className="flex gap-3">
                         <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                         <span><strong>Kobber & Sink:</strong> Viktig for normal pigmentering</span>
                       </li>
                       <li className="flex gap-3">
                         <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                         <span><strong>Biotin & Kollagen:</strong> Styrker hud og hår</span>
                       </li>
                     </ul>
                     <button 
                        onClick={() => document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' })}
                        className="bg-[#D4AF37] text-black px-6 py-2 rounded-full font-bold text-sm hover:bg-white transition-colors"
                      >
                        Bestill nå - 40% rabatt
                      </button>
                   </div>
                 </div>
              </div>
            </div>

            <h3 className="text-2xl font-bold text-[#1C1C1C] mb-4 mt-12">Bruker det året rundt</h3>
            <p className="text-lg text-stone-700 leading-relaxed mb-6">
              I dag er Royal Tan en fast del av morgenrutinen til Marianne. Hun tar to tabletter hver dag, hele året.
            </p>
            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              – Jeg tør nesten ikke slutte! Det gir meg en trygghet, og jeg føler at huden min tåler mye mer. I tillegg får jeg mange komplimenter for gløden min, selv om vinteren, smiler hun.
            </p>
            <p className="text-lg text-stone-700 leading-relaxed">
              Hennes råd til andre som sliter med sensitiv hud eller bare ønsker en finere farge er enkelt:
              <br/><br/>
              – Prøv det. Start gjerne litt før sesongen, så er huden klar når solen kommer. For meg har det vært redningen.
            </p>

          </div>
        </section>

        {/* CTA Section */}
        <section className="bg-stone-50 py-20">
          <div className="container mx-auto px-4 text-center">
            <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-6">Vil du oppnå samme resultat?</h2>
            <p className="text-stone-600 mb-8 max-w-xl mx-auto">
              Start forberedelsene nå. Bestill din velkomsttilbud i dag og få 40% rabatt på første forsendelse.
            </p>
            <button 
              onClick={() => document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' })}
              className="bg-[#1C1C1C] text-white px-8 py-4 rounded-full font-bold text-lg hover:bg-[#D4AF37] hover:shadow-xl transition-all inline-flex items-center gap-2"
            >
              Ja, jeg vil bestille <ArrowRight size={20} />
            </button>
            <p className="mt-4 text-xs text-stone-400">14 dagers angrerett • Ingen bindingstid</p>
          </div>
        </section>

        <OrderSection />
      </main>

      <Footer />
    </div>
  );
}
