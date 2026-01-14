import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { OrderSection } from "@/components/landing/OrderSection";
import { SEOHead } from "@/components/SEOHead";
import { Quote, ArrowRight, Sun, CheckCircle2, Sparkles, Droplets, Shield } from "lucide-react";
import leneImage from "@assets/generated_images/scandinavian_influencer_portrait_golden_tan.png";
import tabletImage from "@assets/_DSC4139_1768375786166.jpg";

export default function StoryLenePage() {
  return (
    <div className="min-h-screen bg-white font-sans selection:bg-[#D4AF37]/30 selection:text-black">
      <SEOHead 
        title="Lene Angelicas valg - Influencerens foretrukne betakaroten"
        description="Influenceren Lene Angelica Nilsen har testet mange betakaroten-produkter. Les hvorfor hun valgte Royal Tan for solbrunhet, hår, hud og negler."
        keywords="Lene Angelica betakaroten, influencer Royal Tan, beste betakaroten test, solbrunhet influencer"
        canonicalPath="/historier/lene"
        ogType="article"
        articlePublishedTime="2025-04-10"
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
            <Sparkles size={12} />
            <span>Influencer</span>
          </motion.div>
          
          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-3xl md:text-5xl lg:text-6xl font-serif text-[#1C1C1C] mb-6 leading-tight"
          >
            Derfor velger influenceren <br/>
            <span className="italic text-[#D4AF37]">Royal Tan</span>
          </motion.h1>

          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-lg md:text-xl text-stone-500 max-w-2xl mx-auto leading-relaxed"
          >
            Lene Angelica Nilsen er en av mange som har testet kosttilskuddet Royal Tan for bedre solbrunhet.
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
              src={leneImage} 
              alt="Lene Angelica Nilsen" 
              className="w-full h-full object-cover"
            />
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-8 md:p-12">
              <p className="text-white/90 text-sm md:text-base font-medium max-w-xl">
                – Jeg ser på Royal Tan som et multiprodukt fordi det har hjulpet meg mot soleksem, gjort meg brun, og er bra for hår, negler og hud, sier Lene Angelica.
              </p>
            </div>
          </motion.div>
        </section>

        {/* Article Content */}
        <section className="container mx-auto px-4 max-w-3xl mb-24">
          <div className="mx-auto">
            <p className="text-2xl font-serif text-[#1C1C1C] leading-relaxed mb-8">
              Foran sommeren er det mange som leter etter de beste tipsene for en optimal og langvarig solbrunhet. Den populære influenceren Lene Angelica har sin løsning klar.
            </p>

            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              Hun har testet flere forskjellige betakaroten-produkter – og landet på skjønnhetsproduktet Royal Tan fra Vita Pura som bidrar til en dypere brunfarge som holder seg over lengre tid.
            </p>

            <div className="bg-[#D4AF37]/5 border-l-4 border-[#D4AF37] p-8 my-10 rounded-r-xl">
              <Quote className="text-[#D4AF37] mb-4 opacity-50" size={32} />
              <p className="text-xl font-serif text-[#1C1C1C] italic mb-0">
                "Jeg prøvde betakaroten for første gang for ni år siden, og siden da har jeg testet en del forskjellige merker. Jeg kom over Royal Tan og bestemte meg for å prøve det sammen med andre kosttilskudd fra Vita Pura. Jeg kommer til å velge dette produktet fremover."
              </p>
            </div>

            <h3 className="text-2xl font-bold text-[#1C1C1C] mb-4 mt-12">Black Carrot gjør forskjellen</h3>
            <p className="text-lg text-stone-700 leading-relaxed mb-6">
              Når kroppen fylles på med fargestoffet betakaroten, hovedingrediensen i Royal Tan, omdannes det til vitamin A som booster produksjonen av kroppens fargepigment melanin. Men at Royal Tan også inneholder black carrot er en nøkkelfaktor for Lene Angelica.
            </p>
            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              – Det har definitivt fanget min oppmerksomhet fordi jeg opplever at huden min har blitt oransje av andre lignende kosttilskudd, forteller hun.
            </p>

            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              Royal Tan kommer fra Vita Pura og er nøye sammensatt av 100 prosent naturlige ingredienser med dokumentert effekt. I tillegg til en herlig solbrunhet styrker flere av ingrediensene immunforsvaret og bidrar dessuten positivt til hår og negler.
            </p>

            <div className="my-12">
              <div className="relative rounded-2xl overflow-hidden bg-[#1C1C1C] text-white p-8 md:p-12 shadow-xl">
                 <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37] rounded-full blur-[100px] opacity-20" />
                 
                 <div className="relative z-10 flex flex-col md:flex-row gap-8 items-center">
                   <img src={tabletImage} alt="Royal Tan Tabletter" className="w-48 h-auto rounded-xl shadow-lg rotate-3" />
                   <div>
                     <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-2 block">Multiproduktet</span>
                     <h4 className="text-2xl font-serif mb-4">Derfor elsker Lene Angelica Royal Tan</h4>
                     <ul className="space-y-3 text-gray-300 text-sm mb-6">
                       <li className="flex gap-3">
                         <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                         <span>Hjelper mot soleksem</span>
                       </li>
                       <li className="flex gap-3">
                         <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                         <span>Gir dyp, gyllen brunfarge</span>
                       </li>
                       <li className="flex gap-3">
                         <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                         <span>Styrker hår, negler og hud</span>
                       </li>
                       <li className="flex gap-3">
                         <CheckCircle2 size={18} className="text-[#D4AF37] shrink-0" />
                         <span>Motvirker rynker med sink og vitamin A</span>
                       </li>
                     </ul>
                     <button 
                        onClick={() => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' })}
                        className="bg-[#D4AF37] text-black px-6 py-2 rounded-full font-bold text-sm hover:bg-white transition-colors"
                      >
                        Prøv selv - 40% rabatt
                      </button>
                   </div>
                 </div>
              </div>
            </div>

            <h3 className="text-2xl font-bold text-[#1C1C1C] mb-4 mt-12">Et multiprodukt for hele kroppen</h3>
            <p className="text-lg text-stone-700 leading-relaxed mb-6">
              – Jeg synes det er viktig å ta vare på kroppen både på utsiden og innsiden. Jeg ser på Royal Tan som et multiprodukt fordi det har hjulpet meg mot soleksem, gjort meg brun, og styrker hår, negler og hud, sier Lene Angelica.
            </p>
            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              – Denne typen betakaroten er også bra mot rynker fordi den tilfører sink, vitamin A og melanin, som bidrar til å bygge opp kollagen i huden.
            </p>

            <p className="text-lg text-stone-700 leading-relaxed mb-8">
              For best effekt anbefales et langvarig og regelmessig bruk av Royal Tan. Nå kan man komme i gang med kosttilskuddet i tide til sommeren gjennom en enkel bestilling av sin første pakke.
            </p>

            <div className="bg-[#D4AF37]/5 border-l-4 border-[#D4AF37] p-8 my-10 rounded-r-xl">
              <Quote className="text-[#D4AF37] mb-4 opacity-50" size={32} />
              <p className="text-xl font-serif text-[#1C1C1C] italic mb-0">
                "Tilgjengeligheten er også en av grunnene til at jeg valgte Royal Tan. Produktene fra Vita Pura kommer etter 2-4 dager."
              </p>
            </div>

            {/* Lene's Tips Box */}
            <div className="bg-stone-50 rounded-2xl p-8 mt-12">
              <h4 className="text-xl font-serif text-[#1C1C1C] mb-6 text-center">Lene Angelicas beste tips for fin brunfarge i sommer:</h4>
              <div className="grid md:grid-cols-2 gap-4">
                <div className="flex items-center gap-4 bg-white p-4 rounded-xl shadow-sm">
                  <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center">
                    <Sparkles className="text-[#D4AF37]" size={20} />
                  </div>
                  <span className="text-stone-700 font-medium">Royal Tan daglig</span>
                </div>
                <div className="flex items-center gap-4 bg-white p-4 rounded-xl shadow-sm">
                  <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center">
                    <Shield className="text-[#D4AF37]" size={20} />
                  </div>
                  <span className="text-stone-700 font-medium">Solkrem med SPF 20+</span>
                </div>
                <div className="flex items-center gap-4 bg-white p-4 rounded-xl shadow-sm">
                  <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center">
                    <Sun className="text-[#D4AF37]" size={20} />
                  </div>
                  <span className="text-stone-700 font-medium">Fuktighetskrem i ansiktet og på kroppen</span>
                </div>
                <div className="flex items-center gap-4 bg-white p-4 rounded-xl shadow-sm">
                  <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center">
                    <Droplets className="text-[#D4AF37]" size={20} />
                  </div>
                  <span className="text-stone-700 font-medium">Minst 1,5 liter vann om dagen</span>
                </div>
              </div>
              <p className="text-center text-stone-500 italic mt-6">"Denne kombinasjonen gir en lang, sunn og fin solbrunhet"</p>
            </div>

          </div>
        </section>

        {/* CTA Section */}
        <section className="bg-stone-50 py-20">
          <div className="container mx-auto px-4 text-center">
            <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-6">Klar til å prøve selv?</h2>
            <p className="text-stone-600 mb-8 max-w-xl mx-auto">
              Gjør som Lene Angelica – bestill din første pakke i dag og få 40% velkomstrabatt.
            </p>
            <button 
              onClick={() => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' })}
              className="bg-[#1C1C1C] text-white px-8 py-4 rounded-full font-bold text-lg hover:bg-[#D4AF37] hover:shadow-xl transition-all inline-flex items-center gap-2"
            >
              Ja, jeg vil prøve <ArrowRight size={20} />
            </button>
            <p className="mt-4 text-xs text-stone-400">14 dagers angrerett • Ingen bindingstid • Levering 2-4 dager</p>
          </div>
        </section>

        <OrderSection />
      </main>

      <Footer />
    </div>
  );
}
