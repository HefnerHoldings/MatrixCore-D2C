import { useEffect } from "react";
import { SEOHead } from "@/components/SEOHead";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackViewContent, fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { VGCtaBox } from "@/components/landing/VGCtaBox";
import { OrderSection } from "@/components/landing/OrderSection";
import { Quote, FlaskConical, Zap, ShieldCheck, Clock } from "lucide-react";
import marianneImage from "@assets/generated_images/tanned_scandinavian_woman_natural_portrait.webp";
import leneImage from "@assets/generated_images/scandinavian_influencer_portrait_golden_tan.webp";
import heroFallbackImage from "@assets/generated_images/happy_attractive_couple_sunbathing_on_a_luxury_beach.webp";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.webp";

function VGVideoPage() {
  useUtmCapture();

  useEffect(() => {
    fbTrackViewContent("vg-video");
  }, []);

  const scrollToOrder = () => {
    const el = document.getElementById("order");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-white font-sans" data-testid="page-vg-video">
      <SEOHead
        title="Hva betakaroten gjør med huden din — Royal Tan forklart"
        description="Vitenskapen bak naturlig brunfarge: melanin, Black Carrot og piperin. Se resultater fra ekte kunder og bestill Royal Tan med fri frakt."
        canonicalPath="/lp/vg-video"
        noIndex
      />

      <header className="sticky top-0 z-50 bg-white border-b border-stone-200 px-4 py-2.5">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <span className="text-xs text-stone-400 font-medium tracking-wide uppercase">
            Annonsørinnhold
          </span>
          <span className="text-sm font-bold text-[#1C1C1C] tracking-wide">Royal Tan</span>
        </div>
      </header>

      {/* ——— VIDEO HERO ——— */}
      <section
        className="relative overflow-hidden bg-[#1C1C1C]"
        data-testid="section-video-hero"
        style={{ minHeight: "60vh" }}
      >
        <video
          autoPlay
          muted
          loop
          playsInline
          className="absolute inset-0 w-full h-full object-cover opacity-60"
          poster={heroFallbackImage}
          data-testid="video-hero"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/30 to-black/70" />

        <div
          className="relative z-10 flex flex-col items-center justify-center text-center px-4 py-24 md:py-32"
          style={{ minHeight: "60vh" }}
        >
          <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] text-xs font-bold uppercase tracking-widest px-4 py-1.5 mb-6 border border-[#D4AF37]/30">
            Annonsørinnhold
          </span>
          <h1
            className="text-3xl md:text-5xl font-serif text-white leading-tight mb-4 max-w-2xl"
            data-testid="video-headline"
          >
            Naturlig brunfarge fra innsiden — slik fungerer det
          </h1>
          <p className="text-stone-300 text-lg mb-8 max-w-xl leading-relaxed">
            Vitenskapen bak betakaroten, melanin og Black Carrot. Over 50 000 nordmenn
            har allerede oppdaget forskjellen.
          </p>
          <button
            onClick={() => {
              trackCTA("vg_video_hero");
              fbTrackInitiateCheckout(228);
              scrollToOrder();
            }}
            className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-8 py-4 text-lg transition-colors"
            data-testid="button-video-hero-cta"
          >
            Bestill her — fri frakt
          </button>
          <p className="text-stone-400 text-xs mt-3">40% velkomstrabatt · Ingen bindingstid</p>
        </div>
      </section>

      <main className="max-w-3xl mx-auto px-4 pb-24 md:pb-8">

        <div className="pt-6 pb-2 border-b border-stone-200 mb-6">
          <span className="text-xs text-stone-400 uppercase tracking-widest font-medium">
            Annonsørinnhold · betakaroten.plus
          </span>
        </div>

        <div className="flex items-center gap-3 mb-5">
          <img src={bottleImage} alt="Royal Tan" className="w-8 h-8 object-contain" />
          <div>
            <p className="text-sm font-bold text-[#1C1C1C]">Royal Tan</p>
            <p className="text-xs text-stone-500">betakaroten.plus</p>
          </div>
        </div>

        <h2
          className="text-2xl md:text-3xl font-serif text-[#1C1C1C] leading-tight mb-5"
          data-testid="article-headline"
        >
          Hvorfor blir noen aldri brune — og hva gjør betakaroten med det?
        </h2>

        <p className="text-lg text-stone-600 leading-relaxed mb-8 font-light">
          Det handler ikke om hudtype alene. Det handler om hva som skjer i kroppen din — og om de
          riktige næringsstoffene er til stede for at melaninproduksjonen skal fungere fullt ut.
        </p>

        {/* ——— VITENSKAPEN KORT ——— */}
        <section className="mb-10" data-testid="section-science">
          <h3 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">
            Melanin: Kroppens eget brunpigment
          </h3>

          <p className="text-stone-700 leading-relaxed mb-4">
            Brunfarge er ikke overflatefarge — det er produksjon av{" "}
            <strong className="text-[#1C1C1C]">melanin</strong> i hudens melanocyttceller.
            Enzymet <strong className="text-[#1C1C1C]">tyrosinase</strong> styrer produksjonen,
            og det er helt avhengig av <strong className="text-[#1C1C1C]">kobber</strong> for å
            virke. Uten tilstrekkelig kobber i kroppen bremses melanindannelsen, uansett sol.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            Betakaroten gjør noe annet: Det lagres i{" "}
            <strong className="text-[#1C1C1C]">hudens fettlag</strong> og reflekterer lys slik at
            huden får en gyllen undertone — uavhengig av soleksponering. Studier viser at høy
            konsentrasjon av karotenider i huden oppfattes som like attraktivt som solbrenthet, og
            gir et sunnere, jevnere utseende.
          </p>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 my-6">
            {[
              { icon: FlaskConical, label: "20 mg betakaroten", sub: "Gold Source-kvalitet" },
              { icon: Zap, label: "+150–200 % opptak", sub: "Piperin bio-enhancer" },
              { icon: ShieldCheck, label: "21 ingredienser", sub: "Hud, hår, negler" },
              { icon: Clock, label: "Synlig effekt uke 4–6", sub: "Full glød uke 6–8" },
            ].map((item, idx) => (
              <div
                key={idx}
                className="bg-stone-50 p-3 text-center border border-stone-200"
                data-testid={`stat-${idx}`}
              >
                <item.icon className="w-5 h-5 text-[#D4AF37] mx-auto mb-2" />
                <p className="text-xs font-bold text-[#1C1C1C] leading-tight">{item.label}</p>
                <p className="text-[10px] text-stone-500 mt-1">{item.sub}</p>
              </div>
            ))}
          </div>
        </section>

        <VGCtaBox
          ctaId="vg_video_top"
          position="top"
          scrollTargetId="order"
          heading="Start din naturlige glød i dag"
        />

        {/* ——— MARIANNE ——— */}
        <section className="mb-10" data-testid="section-marianne">
          <h3 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">
            Soleksem rammer opptil 1 av 5 nordmenn
          </h3>

          <div className="flex items-center gap-3 mb-4">
            <img
              src={marianneImage}
              alt="Marianne Svendsen"
              className="w-14 h-14 rounded-full object-cover"
              loading="lazy"
            />
            <div>
              <p className="font-bold text-[#1C1C1C]">Marianne Svendsen, 36</p>
              <p className="text-xs text-stone-500">Vormedal — soleksem siden tenårene</p>
            </div>
          </div>

          <p className="text-stone-700 leading-relaxed mb-4">
            Polymorf lyseksem — folkets navn er soleksem — skyldes en unormal immunrespons mot
            UV-stråler. Huden reagerer med kløe og rødme, og mange unngår solen helt. Betakaroten
            er en kraftig <strong className="text-[#1C1C1C]">antioksidant</strong> som nøytraliserer
            de frie radikalene som UV-stråler produserer, og kan over tid redusere hudens
            sensitivitet.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            Marianne Svendsen led av soleksem i over 20 år. – Jeg begynte å ta Royal Tan i april,
            og etter én sesong merket jeg tydelig at terskelen var høyere. Jeg reagerer fortsatt
            hvis jeg er uforsiktig, men sommeren er ikke lenger en prøvelse.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "Jeg trodde aldri jeg skulle oppleve å bli brun. Nå er fargen dyp og gyllen —
              ikke oransje som med andre produkter jeg har prøvd."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Marianne Svendsen</p>
          </div>
        </section>

        {/* ——— ROYAL TAN FORKLART — KOMPAKT ——— */}
        <section className="mb-10 bg-stone-50 p-6" data-testid="section-royal-tan">
          <h3 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">
            Hva gjør Royal Tan annerledes?
          </h3>

          <div className="space-y-4 text-sm">
            <div data-testid="ingredient-0">
              <p className="font-bold text-[#1C1C1C] mb-1">Betakaroten 20 mg — Gold Source (ikke syntetisk)</p>
              <p className="text-stone-600 leading-relaxed">
                Naturlig betakaroten fra rene matkilder gir en gyllen, varm hudtone. Syntetisk
                betakaroten — brukt i billige produkter — gir typisk et oransje skjær fordi kroppen
                ikke klarer å bruke det fullt ut.
              </p>
            </div>

            <div data-testid="ingredient-1">
              <p className="font-bold text-[#1C1C1C] mb-1">Black Carrot — sort gulrot fra Tyrkia</p>
              <p className="text-stone-600 leading-relaxed">
                Sort gulrot inneholder <strong>antocyaniner</strong> — mørke naturlige pigmenter som
                dypner hudfargen og motvirker det oransje skjæret. Kombinasjonen av gyllen betakaroten
                og mørk antocyanin gir en naturlig, soldrektig tone.
              </p>
            </div>

            <div data-testid="ingredient-2">
              <p className="font-bold text-[#1C1C1C] mb-1">Kobber 1 mg (100 % av dagsdose) + Piperin 1,5 mg</p>
              <p className="text-stone-600 leading-relaxed">
                Kobber er nødvendig for at tyrosinase-enzymet skal produsere melanin. Piperin
                (sort pepperekstrakt) øker opptaket av betakaroten med{" "}
                <strong>150–200 %</strong> ifølge kliniske studier — slik at kroppen faktisk bruker
                det meste av tabletten.
              </p>
            </div>

            <div data-testid="ingredient-3">
              <p className="font-bold text-[#1C1C1C] mb-1">Kollagen 300 mg + 8 B-vitaminer + Biotin & Sink</p>
              <p className="text-stone-600 leading-relaxed">
                En komplett hudformel: Kollagen og vitamin C for fasthet og elastisitet.
                Biotin og sink for hår og negler. Hele B-vitaminkomplekset for normal
                hudcellefornyelse.
              </p>
            </div>
          </div>
        </section>

        {/* ——— LENE ——— */}
        <section className="mb-10" data-testid="section-lene">
          <div className="flex items-center gap-3 mb-4">
            <img
              src={leneImage}
              alt="Lene Angelica Nilsen"
              className="w-14 h-14 rounded-full object-cover"
              loading="lazy"
            />
            <div>
              <p className="font-bold text-[#1C1C1C]">Lene Angelica Nilsen</p>
              <p className="text-xs text-stone-500">Influencer, testet 7 betakaroten-produkter</p>
            </div>
          </div>

          <p className="text-stone-700 leading-relaxed mb-4">
            Lene Angelica har systematisk testet syv betakaroten-produkter over to år. Konklusjonen
            hennes er klar: Forskjellen mellom produktene er enorm — og henger direkte sammen med
            om de inneholder bio-enhancers, naturlig betakaroten og støtteingredienser.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "De fleste gir opp betakaroten fordi de velger billige produkter uten bio-enhancers.
              Det er som å putte bensin i en bil uten motor. Royal Tan er det eneste produktet
              jeg anbefaler."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Lene Angelica Nilsen</p>
          </div>

          <p className="text-stone-700 leading-relaxed">
            Hun understreker at tålmodighet er nøkkelen. – Karotenoidene trenger 6–8 uker for
            å bygge seg opp i huden. Uke 3–4 ser du de første tegnene. Uke 6–8 er du klar for
            ferien. De som gir opp etter to uker, gir aldri produktet sjansen det fortjener.
          </p>
        </section>

        {/* ——— TIDSLINJE ——— */}
        <section className="mb-10 bg-[#1C1C1C] text-white p-6" data-testid="section-timeline">
          <h3 className="text-xl font-serif font-bold text-white mb-5">Hva skjer i kroppen — uke for uke</h3>
          <div className="space-y-4">
            {[
              {
                week: "Uke 1–2",
                title: "Opptak",
                desc: "Betakaroten absorberes i tynntarmen. Piperin øker biotilgjengeligheten med 150–200 %. Ingen synlige endringer, men prosessen er i gang.",
              },
              {
                week: "Uke 3–4",
                title: "Lagring begynner",
                desc: "Betakaroten lagres gradvis i hudens fettlag. Noen merker friskere utseende og sterkere negler. Soleksem-disponerte rapporterer økt toleranse.",
              },
              {
                week: "Uke 5–6",
                title: "Synlig glød",
                desc: "Karotenoidlagrene er godt oppbygget. Huden reflekterer en gyllen undertone. Kombinert med sol gir melaninproduksjonen dypere og raskere brunfarge.",
              },
              {
                week: "Uke 7–8+",
                title: "Full effekt",
                desc: "Betakaroten og Black Carrot-antocyaniner er i balanse. Dyp, naturlig farge som varer. Vedlikeholdes med daglig bruk.",
              },
            ].map((step, idx) => (
              <div key={idx} className="flex gap-4" data-testid={`timeline-${idx}`}>
                <div className="shrink-0 w-16 text-center">
                  <span className="text-[#D4AF37] text-xs font-bold">{step.week}</span>
                </div>
                <div className="border-l border-stone-700 pl-4">
                  <p className="text-sm font-bold text-white mb-1">{step.title}</p>
                  <p className="text-xs text-stone-400 leading-relaxed">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ——— SLIK BRUKES DET ——— */}
        <section className="mb-10 border border-stone-200 p-6" data-testid="section-how-to-use">
          <h3 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">Slik bruker du Royal Tan</h3>
          <ul className="space-y-4 text-sm text-stone-700">
            <li className="flex gap-3" data-testid="usage-0">
              <span className="text-[#D4AF37] font-bold shrink-0">→</span>
              <div>
                <strong className="text-[#1C1C1C]">2 tabletter daglig med mat</strong> — Betakaroten er fettløselig.
                Ta dem til et måltid med litt naturlig fett (egg, avokado, nøtter) for best opptak.
              </div>
            </li>
            <li className="flex gap-3" data-testid="usage-1">
              <span className="text-[#D4AF37] font-bold shrink-0">→</span>
              <div>
                <strong className="text-[#1C1C1C]">Start 4–6 uker før ferien</strong> — De beste
                resultatene kommer etter 6–8 uker. Start i april og du er klar til juni.
              </div>
            </li>
            <li className="flex gap-3" data-testid="usage-2">
              <span className="text-[#D4AF37] font-bold shrink-0">→</span>
              <div>
                <strong className="text-[#1C1C1C]">Fortsett hele sommeren</strong> — Effekten
                vedlikeholdes med daglig bruk. Mange tar Royal Tan hele året for hudens skyld.
              </div>
            </li>
          </ul>
        </section>

        <VGCtaBox
          ctaId="vg_video_mid"
          position="mid"
          scrollTargetId="order"
          heading="Bli klar til sommeren — bestill Royal Tan her under"
        />

        <div className="text-center py-4" data-testid="order-anchor-label">
          <span className="text-xs text-stone-400 uppercase tracking-widest font-medium">
            ↓ Bestill direkte her — leveres innen 2–4 dager
          </span>
        </div>

      </main>

      {/* ——— ORDRESKJEMA ——— */}
      <div id="order">
        <OrderSection />
      </div>

      <footer className="border-t border-stone-200 py-6 px-4" data-testid="footer-vg-video">
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-stone-400">© Royal Tan | betakaroten.plus</p>
          <div className="flex gap-4 text-xs text-stone-400">
            <a href="/angrerett-retur" className="hover:text-[#D4AF37] transition-colors">Angrerett</a>
            <a href="/vilkar" className="hover:text-[#D4AF37] transition-colors">Vilkår</a>
            <a href="/integritetspolicy" className="hover:text-[#D4AF37] transition-colors">Personvern</a>
          </div>
        </div>
      </footer>

      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#D4AF37] px-4 py-3 flex items-center justify-between"
        data-testid="sticky-cta-mobile-video"
      >
        <div>
          <p className="text-black text-xs font-bold leading-tight">Bestill nå — fri frakt</p>
          <p className="text-black/70 text-[10px]">40% rabatt · Ingen bindingstid</p>
        </div>
        <button
          onClick={() => {
            trackCTA("vg_video_sticky");
            fbTrackInitiateCheckout(228);
            scrollToOrder();
          }}
          className="bg-black text-white text-xs font-bold px-4 py-2 shrink-0"
          data-testid="button-sticky-cta-video"
        >
          Bestill her
        </button>
      </div>
    </div>
  );
}

export default VGVideoPage;
