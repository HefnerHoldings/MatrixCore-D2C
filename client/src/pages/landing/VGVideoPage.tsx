import { useEffect } from "react";
import { SEOHead } from "@/components/SEOHead";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackViewContent, fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { VGCtaBox } from "@/components/landing/VGCtaBox";
import { OrderSection } from "@/components/landing/OrderSection";
import { Quote, Star, CheckCircle, Sun, Pill, Leaf } from "lucide-react";
import marianneImage from "@assets/generated_images/tanned_scandinavian_woman_natural_portrait.png";
import leneImage from "@assets/generated_images/scandinavian_influencer_portrait_golden_tan.png";
import heroFallbackImage from "@assets/generated_images/happy_attractive_couple_sunbathing_on_a_luxury_beach.png";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.png";

const facebookComments = [
  {
    name: "Silje Myhre",
    text: "Har brukt dette i to måneder nå og ser virkelig forskjell! Huden er gyllen og sunn – helt uten sol.",
  },
  {
    name: "Camilla Rønning",
    text: "Startet i mai og var klar til ferien i juni. Aldri fått så mange komplimenter på fargen min!",
  },
  {
    name: "Anne-Karin Berge",
    text: "Dette er det beste betakaroten-produktet jeg har prøvd. Fargen er naturlig og varer lenger enn andre jeg har testet.",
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
        title="Royal Tan betakaroten — Naturlig glød fra innsiden"
        description="Se resultater fra ekte kunder. Royal Tan betakaroten gir deg en naturlig, gyllen brunfarge uten sol. Bestill med 40% rabatt og fri frakt."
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

      <section className="relative overflow-hidden bg-[#1C1C1C]" data-testid="section-video-hero" style={{ minHeight: "60vh" }}>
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

        <div className="relative z-10 flex flex-col items-center justify-center text-center px-4 py-24 md:py-32" style={{ minHeight: "60vh" }}>
          <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] text-xs font-bold uppercase tracking-widest px-4 py-1.5 mb-6 border border-[#D4AF37]/30">
            Annonsørinnhold
          </span>
          <h1 className="text-3xl md:text-5xl font-serif text-white leading-tight mb-4 max-w-2xl" data-testid="video-headline">
            Naturlig gyllen glød — uten solarium
          </h1>
          <p className="text-stone-300 text-lg mb-8 max-w-xl leading-relaxed">
            Over 50 000 nordmenn bruker Royal Tan betakaroten for en dyp, naturlig brunfarge fra innsiden.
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

        <h2 className="text-2xl md:text-3xl font-serif text-[#1C1C1C] leading-tight mb-5" data-testid="article-headline">
          Nordmenn oppdager hemmeligheten bak den perfekte, naturlige gløden
        </h2>

        <p className="text-lg text-stone-600 leading-relaxed mb-8 font-light">
          Over 50 000 nordmenn har allerede oppdaget betakaroten som den naturlige veien til en dyp,
          gyllen glød — uten solarium, uten klissete selvbruning og uten UV-skade.
        </p>

        <VGCtaBox
          ctaId="vg_video_top"
          position="top"
          scrollTargetId="order"
          heading="Start din naturlige glød i dag"
        />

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
            – Jeg har slitt med sensitiv hud og soleksem nesten hele livet. Konsekvensen var at jeg
            måtte holde meg unna solen og aldri fikk noe farge. Da jeg fant Royal Tan, endret alt seg.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "Nå blir jeg brun på rekordtid! Fargen er dyp og gyllen — ikke oransje som med andre produkter."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Marianne Svendsen</p>
          </div>
        </section>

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
            Hva sier kundene?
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
              </div>
            ))}
          </div>
        </section>

        <VGCtaBox
          ctaId="vg_video_mid"
          position="mid"
          scrollTargetId="order"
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
            – Jeg ser på Royal Tan som et multiprodukt fordi det har hjulpet meg mot soleksem, gjort
            meg brun, og styrker hår, negler og hud. Black Carrot er nøkkelen — det gir dyp farge
            uten oransjeskjær, sier Lene Angelica.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "Jeg kommer til å velge Royal Tan fremover. Det er mitt foretrukne betakaroten-produkt."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Lene Angelica Nilsen</p>
          </div>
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
          ctaId="vg_video_bottom"
          position="bottom"
          scrollTargetId="order"
          heading="Klar? Bestill Royal Tan her under"
        />

      </main>

      <div id="order">
        <OrderSection />
      </div>

      <footer className="border-t border-stone-200 py-6 px-4" data-testid="footer-vg-video">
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
