import { useEffect } from "react";
import { SEOHead } from "@/components/SEOHead";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { useABTest } from "@/hooks/useABTest";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackViewContent, fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { VGCtaBox } from "@/components/landing/VGCtaBox";
import { Quote, Star, CheckCircle, Sun, Pill, Leaf } from "lucide-react";
import marianneImage from "@assets/generated_images/tanned_scandinavian_woman_natural_portrait.png";
import leneImage from "@assets/generated_images/scandinavian_influencer_portrait_golden_tan.png";
import heroImage from "@assets/generated_images/golden_summer_beach_sunset_scene.png";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.png";

const HEADLINES: Record<string, string> = {
  a: "Nordmenn oppdager hemmeligheten bak den perfekte, naturlige gløden",
  b: "Jeg kuttet solarium for godt — dette er hva som skjedde",
};

const facebookComments = [
  {
    name: "May Tove Sørli",
    text: "Disse er veldig bra. Men slit med at dem er stor og svelge, kan man dele dem i to, blir det like bra virkning?",
    reply: "Ja, du kan dele tablettene i to, det påvirker ikke virkningen. Effekten blir den samme.",
  },
  {
    name: "Lill Mari Dromnes",
    text: "Brukes den hele året?",
    reply: "Hvis du ønsker sunn hud, sterkere hår og negler, med en frisk glød hele året, så er det anbefalt å ta hele året.",
  },
  {
    name: "Anna Torsen",
    text: "Det står ingen bindingstid. Jeg bestilte i april etter jeg fikk første sending, ville avbestille men det var umulig 😅",
    reply: "Vi beklager dette! Vennligst kontakt vår kundeservice, vi hjelper deg gjerne.",
  },
  {
    name: "Silje Myhre",
    text: "Har brukt dette i to måneder nå og ser virkelig forskjell! Huden er gyllen og sunn – helt uten sol.",
    reply: null,
  },
  {
    name: "Heidi Kvilesjø",
    text: "Blir man brun av den uten sol?",
    reply: "Betakaroten gir huden en varmere, gyllen undertone som forsterker naturlig brunfarge. Du ser best effekt i kombinasjon med noe sol.",
  },
  {
    name: "Camilla Rønning",
    text: "Startet i mai og var klar til ferien i juni. Aldri fått så mange komplimenter på fargen min!",
    reply: null,
  },
];

function StarRating({ count = 5 }: { count?: number }) {
  return (
    <div className="flex gap-0.5">
      {Array.from({ length: count }).map((_, i) => (
        <Star key={i} className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
      ))}
    </div>
  );
}

function VGArtikelPage() {
  useUtmCapture();

  const { content: abHeadline, variant: headlineVariant } = useABTest("vg_native", "headline");
  const { variant: ctaPlacementVariant } = useABTest("vg_native", "cta_placement");

  const headline = (headlineVariant && HEADLINES[headlineVariant]) || abHeadline || HEADLINES.a;
  const ctaAfterIntro = ctaPlacementVariant !== "b";

  useEffect(() => {
    fbTrackViewContent("vg-artikel");
  }, []);

  const scrollToTop = () => {
    const el = document.getElementById("vg-cta-top");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-white font-sans" data-testid="page-vg-artikel">
      <SEOHead
        title="Nordmenn oppdager hemmeligheten bak naturlig glød — Royal Tan"
        description="Les om hvordan tusenvis av nordmenn oppnår en naturlig, gyllen brunfarge med betakaroten. Bestill Royal Tan med 40% rabatt i dag."
        canonicalPath="/lp/vg-artikel"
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

      <main className="max-w-3xl mx-auto px-4 pb-24 md:pb-8">

        <div className="pt-6 pb-2 border-b border-stone-200 mb-6">
          <span className="text-xs text-stone-400 uppercase tracking-widest font-medium">
            Annonsørinnhold · betakaroten.plus
          </span>
        </div>

        <div className="flex items-center gap-3 mb-5" data-testid="article-byline">
          <img src={bottleImage} alt="Royal Tan" className="w-8 h-8 object-contain" />
          <div>
            <p className="text-sm font-bold text-[#1C1C1C]">Royal Tan</p>
            <p className="text-xs text-stone-500">betakaroten.plus</p>
          </div>
        </div>

        <h1
          className="text-2xl md:text-4xl font-serif text-[#1C1C1C] leading-tight mb-5"
          data-testid="article-headline"
        >
          {headline}
        </h1>

        <p className="text-lg text-stone-600 leading-relaxed mb-6 font-light" data-testid="article-ingress">
          Over 50 000 nordmenn har allerede oppdaget betakaroten som den naturlige veien til en dyp,
          gyllen glød — uten solarium, uten klissete selvbruning og uten UV-skade. Vi har snakket med
          to av dem.
        </p>

        <div className="relative mb-8 overflow-hidden aspect-[16/9]" data-testid="article-hero-image">
          <img
            src={heroImage}
            alt="Naturlig glød i sommersolen"
            className="w-full h-full object-cover"
            loading="eager"
          />
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/50 to-transparent p-4">
            <p className="text-white text-xs">Tusenvis av nordmenn opplever naturlig gylden glød med Royal Tan betakaroten.</p>
          </div>
        </div>

        {ctaAfterIntro && (
          <div id="vg-cta-top">
            <VGCtaBox
              ctaId="vg_artikel_top"
              position="top"
              heading="Start din naturlige glød i dag"
            />
          </div>
        )}

        <section className="mb-10" data-testid="section-marianne">
          <div className="flex items-center gap-3 mb-4">
            <img
              src={marianneImage}
              alt="Marianne Svendsen"
              className="w-14 h-14 rounded-full object-cover"
              loading="lazy"
            />
            <div>
              <p className="font-bold text-[#1C1C1C]">Marianne Svendsen, 36</p>
              <p className="text-xs text-stone-500">Vormedal</p>
            </div>
          </div>

          <p className="text-stone-700 leading-relaxed mb-4">
            For mange er sommeren årets høydepunkt. For Marianne Svendsen var den lenge forbundet med
            frustrasjon. – Jeg har slitt med sensitiv hud og soleksem nesten hele livet. Det begynte
            alltid med røde prikker som klødde infernalsk. Konsekvensen var at jeg måtte holde meg
            unna solen, forteller hun.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "Det føles nesten som medisin for huden min. Jeg trodde aldri jeg skulle få oppleve å bli så brun."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Marianne Svendsen</p>
          </div>

          <p className="text-stone-700 leading-relaxed mb-4">
            Vendepunktet kom da hun oppdaget Royal Tan betakaroten. – Jeg begynte å ta tablettene noen
            uker før solen virkelig begynte å ta, og merket raskt en endring. For første gang reagerte
            ikke huden negativt på solstrålene. I stedet kom fargen.
          </p>

          <p className="text-stone-700 leading-relaxed">
            – Nå blir jeg brun på rekordtid! Og fargen er dyp og gyllen, ikke oransje som jeg har sett
            med andre produkter. Jeg føler meg så mye freshere, smiler 36-åringen.
          </p>
        </section>

        {!ctaAfterIntro && (
          <div id="vg-cta-top">
            <VGCtaBox
              ctaId="vg_artikel_top"
              position="top"
              heading="Gjør som Marianne — prøv Royal Tan"
            />
          </div>
        )}

        <section className="mb-10 bg-stone-50 p-6" data-testid="section-what-is">
          <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">Hva er Royal Tan?</h2>
          <p className="text-stone-600 text-sm leading-relaxed mb-5">
            Royal Tan er et norsk betakaroten-kosttilskudd med 21 aktive ingredienser som arbeider
            sammen for å gi huden en naturlig, gyllen undertone fra innsiden.
          </p>
          <ul className="space-y-3">
            {[
              { icon: Pill, label: "Betakaroten 20 mg", desc: "Bygger opp naturlig pigment innenfra" },
              { icon: Leaf, label: "Black Carrot", desc: "Gir dyp farge uten oransjeskjær" },
              { icon: Sun, label: "Kollagen 300 mg", desc: "Styrker hudstruktur og gir elastisitet" },
              { icon: CheckCircle, label: "Biotin & Sink", desc: "Styrker hår og negler" },
            ].map((item, idx) => (
              <li key={idx} className="flex items-start gap-3" data-testid={`ingredient-${idx}`}>
                <item.icon className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <span className="text-sm text-stone-700">
                  <strong className="text-[#1C1C1C]">{item.label}</strong> — {item.desc}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mb-10" data-testid="section-comments">
          <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-5">
            Hva sier kundene? (Fra Facebook)
          </h2>
          <div className="space-y-4">
            {facebookComments.map((comment, idx) => (
              <div
                key={idx}
                className="border border-stone-200 p-4 bg-white"
                data-testid={`comment-${idx}`}
              >
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-full bg-stone-200 flex items-center justify-center text-xs font-bold text-stone-600">
                    {comment.name.charAt(0)}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#1C1C1C]">{comment.name}</p>
                    <StarRating count={5} />
                  </div>
                </div>
                <p className="text-sm text-stone-700 leading-relaxed">{comment.text}</p>
                {comment.reply && (
                  <div className="mt-3 ml-4 pl-3 border-l-2 border-[#D4AF37]/40">
                    <p className="text-xs font-bold text-[#D4AF37] mb-1">Royal Tan svarte:</p>
                    <p className="text-xs text-stone-600 leading-relaxed">{comment.reply}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <VGCtaBox
          ctaId="vg_artikel_mid"
          position="mid"
          heading="Bli klar til sommeren — bestill Royal Tan"
        />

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
              <p className="text-xs text-stone-500">Influencer & Royal Tan-kunde</p>
            </div>
          </div>

          <p className="text-stone-700 leading-relaxed mb-4">
            Den populære influenceren Lene Angelica har testet mange betakaroten-produkter — og landet
            på Royal Tan. – Jeg opplever at huden min har blitt oransje av andre lignende produkter.
            Det er ikke tilfellet med Royal Tan fordi det inneholder Black Carrot.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "Jeg ser på Royal Tan som et multiprodukt fordi det har hjulpet meg mot soleksem, gjort meg brun, og styrker hår, negler og hud."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Lene Angelica Nilsen</p>
          </div>

          <p className="text-stone-700 leading-relaxed">
            – Tilgjengeligheten er også en av grunnene til at jeg valgte Royal Tan. Produktene fra
            Vita Pura kommer etter 2–4 dager, og abonnementet er enkelt å administrere.
          </p>
        </section>

        <section className="mb-10 bg-[#1C1C1C] text-white p-6" data-testid="section-how-it-works">
          <h2 className="text-xl font-serif font-bold text-white mb-5">Slik virker det</h2>
          <div className="grid grid-cols-3 gap-4 text-center">
            {[
              { icon: "💊", title: "Ta 2 tabletter", desc: "Daglig med et glass vann" },
              { icon: "⏳", title: "Vent 2–3 uker", desc: "Betakaroten bygges opp gradvis" },
              { icon: "✨", title: "Se resultater", desc: "Gyllen, naturlig glød" },
            ].map((step, idx) => (
              <div key={idx} className="text-center" data-testid={`step-${idx}`}>
                <div className="text-3xl mb-2">{step.icon}</div>
                <p className="text-sm font-bold text-white mb-1">{step.title}</p>
                <p className="text-xs text-stone-400 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <VGCtaBox
          ctaId="vg_artikel_bottom"
          position="bottom"
          heading="Klar til å prøve Royal Tan?"
        />

        <button
          onClick={scrollToTop}
          className="text-xs text-stone-400 underline hover:text-[#D4AF37] transition-colors mt-4 block mx-auto"
          data-testid="button-scroll-top"
        >
          ↑ Tilbake til toppen
        </button>
      </main>

      <footer className="border-t border-stone-200 py-6 px-4 mt-8" data-testid="footer-vg">
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-stone-400">
            © Royal Tan | betakaroten.plus
          </p>
          <div className="flex gap-4 text-xs text-stone-400">
            <a href="/angrerett-retur" className="hover:text-[#D4AF37] transition-colors">Angrerett</a>
            <a href="/vilkar" className="hover:text-[#D4AF37] transition-colors">Vilkår</a>
            <a href="/integritetspolicy" className="hover:text-[#D4AF37] transition-colors">Personvern</a>
          </div>
        </div>
      </footer>

      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#D4AF37] px-4 py-3 flex items-center justify-between shadow-lg"
        data-testid="sticky-cta-mobile"
      >
        <div>
          <p className="text-black text-xs font-bold leading-tight">Royal Tan — 40% rabatt</p>
          <p className="text-black/70 text-[10px]">Fri frakt · Ingen bindingstid</p>
        </div>
        <button
          onClick={() => {
            trackCTA("vg_artikel_sticky");
            fbTrackInitiateCheckout(228);
            const el = document.getElementById("vg-cta-top");
            if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="bg-black text-white text-xs font-bold px-4 py-2 shrink-0"
          data-testid="button-sticky-cta"
        >
          Bestill nå
        </button>
      </div>
    </div>
  );
}

export default VGArtikelPage;
