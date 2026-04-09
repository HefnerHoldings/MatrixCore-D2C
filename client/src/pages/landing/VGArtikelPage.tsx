import { useEffect } from "react";
import { SEOHead } from "@/components/SEOHead";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { useABTest } from "@/hooks/useABTest";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { fbTrackViewContent, fbTrackInitiateCheckout } from "@/lib/fbTracking";
import { VGCtaBox } from "@/components/landing/VGCtaBox";
import { OrderSection } from "@/components/landing/OrderSection";
import { Quote, Star, FlaskConical, Zap, ShieldCheck, Clock } from "lucide-react";
import marianneImage from "@assets/generated_images/tanned_scandinavian_woman_natural_portrait.webp";
import leneImage from "@assets/generated_images/scandinavian_influencer_portrait_golden_tan.webp";
import heroImage from "@assets/generated_images/golden_summer_beach_sunset_scene.webp";
import bottleImage from "@assets/HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.webp";

const HEADLINES: Record<string, string> = {
  a: "Derfor blir noen aldri brune — og hva du kan gjøre med det",
  b: "Soleksem, hvit hud og oransje tabletter: Myten om betakaroten slått i stykker",
};

function BeautyWithinLogo({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <svg
        viewBox="0 0 280 30"
        width="280"
        height="30"
        aria-label="Beauty Within"
        role="img"
        data-testid="beauty-within-logo"
        style={{ maxWidth: "100%", height: "auto" }}
      >
        <text
          x="140"
          y="22"
          textAnchor="middle"
          fontFamily="Georgia, 'Times New Roman', serif"
          fontSize="20"
          fontWeight="bold"
          fill="#1C1C1C"
          letterSpacing="5"
        >
          BEAUTY WITHIN
        </text>
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 380 56"
      width="380"
      height="56"
      aria-label="Beauty Within — The Magazine"
      role="img"
      data-testid="beauty-within-logo"
      style={{ maxWidth: "100%", height: "auto" }}
    >
      <line x1="4" y1="20" x2="48" y2="20" stroke="#1C1C1C" strokeWidth="0.8" strokeOpacity="0.3" />
      <text
        x="190"
        y="26"
        textAnchor="middle"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="24"
        fontWeight="bold"
        fill="#1C1C1C"
        letterSpacing="6"
      >
        BEAUTY WITHIN
      </text>
      <line x1="332" y1="20" x2="376" y2="20" stroke="#1C1C1C" strokeWidth="0.8" strokeOpacity="0.3" />
      <text
        x="190"
        y="44"
        textAnchor="middle"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="9"
        fill="#888888"
        letterSpacing="5"
      >
        THE MAGAZINE
      </text>
    </svg>
  );
}

function StarRating({ count = 5 }: { count?: number }) {
  return (
    <div className="flex gap-0.5">
      {Array.from({ length: count }).map((_, i) => (
        <Star key={i} className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
      ))}
    </div>
  );
}

function Faktaboks({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <aside className="bg-stone-50 border-l-4 border-[#D4AF37] p-5 my-8" data-testid="faktaboks">
      <p className="text-xs font-bold uppercase tracking-widest text-[#D4AF37] mb-2">{title}</p>
      <div className="text-sm text-stone-700 leading-relaxed space-y-2">{children}</div>
    </aside>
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

  const scrollToOrder = () => {
    const el = document.getElementById("order");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const scrollToTop = () => {
    const el = document.getElementById("vg-cta-top");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen bg-white font-sans" data-testid="page-vg-artikel">
      <SEOHead
        title="Derfor blir noen aldri brune — og hva betakaroten gjør med huden din"
        description="Vitenskapen bak naturlig brunfarge: Slik fungerer melanin, betakaroten og Black Carrot. Les om Royal Tan og hva som faktisk skjer i kroppen din."
        canonicalPath="/lp/vg-artikel"
        noIndex
      />

      <header className="sticky top-0 z-50 bg-white border-b border-stone-200" data-testid="magazine-header">
        <div className="bg-stone-100 text-center py-1">
          <span className="text-[10px] text-stone-400 uppercase tracking-widest">Annonsørinnhold</span>
        </div>
        <div className="max-w-3xl mx-auto px-4 py-2 md:py-3 text-center">
          <span className="md:hidden"><BeautyWithinLogo compact /></span>
          <span className="hidden md:inline"><BeautyWithinLogo /></span>
          <p className="hidden md:block text-[10px] text-stone-400 tracking-[0.3em] uppercase mt-1">
            Skjønnhet · Helse · Livsstil
          </p>
        </div>
        <div className="h-px bg-[#D4AF37] opacity-40" />
      </header>

      <main className="max-w-3xl mx-auto px-4 pb-24 md:pb-8">

        <div className="pt-6 pb-2 border-b border-stone-200 mb-6">
          <span className="text-xs text-stone-400 uppercase tracking-widest font-medium">
            Presentert av Royal Tan · betakaroten.plus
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
          Mange nordmenn bruker uker i solen uten å bli skikkelig brune. Andre brenner seg heller enn å
          tanke. Årsaken er ikke mangel på sol — det handler om hva som faktisk skjer inne i huden.
          Vitenskapen kan forklare det, og et norsk kosttilskudd bruker den samme vitenskapen for å
          hjelpe.
        </p>

        <div className="relative mb-8 overflow-hidden aspect-[16/9]" data-testid="article-hero-image">
          <img
            src={heroImage}
            alt="Naturlig glød i sommersolen"
            className="w-full h-full object-cover"
            loading="eager"
          />
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-4">
            <p className="text-white text-xs">
              Melaninproduksjonen er nøkkelen til naturlig brunfarge. Den kan påvirkes innenfra.
            </p>
          </div>
        </div>

        {/* ——— SEKSJON 1: VITENSKAPEN ——— */}
        <section className="mb-10" data-testid="section-science">
          <h2 className="text-xl md:text-2xl font-serif font-bold text-[#1C1C1C] mb-4">
            Slik fungerer brunfargen — fra solstråle til hudfarge
          </h2>

          <p className="text-stone-700 leading-relaxed mb-4">
            Når UV-stråler treffer huden, sender hudcellene et nødsignal til spesialiserte celler kalt
            <strong className="text-[#1C1C1C]"> melanocytter</strong>. Disse cellene produserer melanin
            — kroppens eget brune pigment. Det er melanin som farger huden og beskytter den mot videre
            UV-skade.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            Men melaninproduksjonen er avhengig av en enzymatisk kjede. Enzymet{" "}
            <strong className="text-[#1C1C1C]">tyrosinase</strong> omdanner aminosyren tyrosin til
            melanin — og tyrosinase er igjen avhengig av{" "}
            <strong className="text-[#1C1C1C]">kobber</strong> for å fungere. Uten tilstrekkelig kobber
            i kroppen bremses melaninproduksjonen, uansett hvor mye sol du får.
          </p>

          <p className="text-stone-700 leading-relaxed mb-6">
            Det er her mange som «aldri blir brune» skiller seg fra de som tanker lett. Det handler
            ikke alltid om hudtype — det handler om næringsgrunnlaget melanocyttene jobber med.
          </p>

          <Faktaboks title="Slik produseres melanin — steg for steg">
            <p><strong>1. UV-eksponering</strong> aktiverer melanocytter i epidermis</p>
            <p><strong>2. Tyrosinase</strong> (kobberavhengig enzym) omdanner tyrosin → DOPA → melanin</p>
            <p><strong>3. Melanin</strong> transporteres til hudcellene og gir brunfarge</p>
            <p><strong>4. Betakaroten</strong> lagres parallelt i det subkutane fettlaget og gir en gyllen undertone fra innsiden</p>
          </Faktaboks>
        </section>

        {/* ——— BETAKAROTEN-FORKLARING ——— */}
        <section className="mb-10" data-testid="section-betakaroten">
          <h2 className="text-xl md:text-2xl font-serif font-bold text-[#1C1C1C] mb-4">
            Hva betakaroten faktisk gjør med huden
          </h2>

          <p className="text-stone-700 leading-relaxed mb-4">
            Betakaroten er et <strong className="text-[#1C1C1C]">karotenoid</strong> — en gruppe
            naturlige fargestoffer som finnes i gulrøtter, paprika og mango. Når du spiser eller tar
            betakaroten som tilskudd, lagres det i hudens fettlag (subkutis). Derfra reflekterer det
            lys og gir huden en varmere, gyllen undertone.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            Dette er ikke selvbruning eller farge på overflaten. Det er en faktisk endring i hudens
            lysrefleksjon, fordi karotenoidene er fysisk til stede i vevet. Forskning publisert i{" "}
            <em>PLOS ONE</em> viser at høyere karotenoider i huden oppfattes av andre som{" "}
            <strong className="text-[#1C1C1C]">sunnere og mer attraktivt</strong> enn solbrenthet —
            og at effekten er målbar allerede etter 6–8 uker med regelmessig inntak.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            I tillegg fungerer betakaroten som et{" "}
            <strong className="text-[#1C1C1C]">provitamin A</strong>: kroppen omdanner det til retinol
            (vitamin A) etter behov. Vitamin A er avgjørende for normal hudcellefornyelse og holder
            overflaten jevn og frisk.
          </p>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 my-8">
            {[
              { icon: FlaskConical, label: "20 mg betakaroten", sub: "Gold Source-kvalitet" },
              { icon: Zap, label: "150–200% økt opptak", sub: "Piperin bio-enhancer" },
              { icon: ShieldCheck, label: "21 aktive ingredienser", sub: "Komplett hudformel" },
              { icon: Clock, label: "2–4 uker til første effekt", sub: "Synlig glød etter 6–8 uker" },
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

        {/* ——— MARIANNE ——— */}
        <section className="mb-10" data-testid="section-marianne">
          <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-5">
            Soleksem: Når immunforsvaret angriper sin egen hud
          </h2>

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
            Soleksem — medisinsk kalt <em>polymorft lyseksem</em> — rammer opptil{" "}
            <strong className="text-[#1C1C1C]">20 % av den norske befolkningen</strong>, ifølge
            Norsk Helseinformatikk. Tilstanden skyldes en unormal immunrespons der kroppen reagerer
            på UV-stråler med kløe, rødme og blemmer — og gjør sommeren til en prøvelse.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            For Marianne Svendsen begynte det i tenårene. – Det startet alltid med røde prikker som
            klødde infernalsk, allerede etter en halv time i solen. Konsekvensen var at jeg måtte
            holde meg unna, og jeg ble aldri brun. Jeg misunnte alle rundt meg, forteller hun.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            Betakaroten har lenge vært forsket på som støttebehandling ved soleksem. Mekanismen er
            todelt: Betakaroten er en kraftig{" "}
            <strong className="text-[#1C1C1C]">antioksidant</strong> som nøytraliserer frie radikaler
            som dannes ved UV-eksponering, og det bygger opp hudens naturlige pigmentbeskyttelse.
            Studier indikerer at regelmessig betakaroteninntak kan redusere sensitiviteten mot solstråler
            hos disponerte.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "Jeg begynte å ta Royal Tan noen uker før sommeren. Etter ett år merket jeg at jeg
              tålte solen mye bedre. Og for første gang i voksenlivet ble jeg faktisk brun."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Marianne Svendsen</p>
          </div>

          <p className="text-stone-700 leading-relaxed">
            Marianne understreker at hun ikke er kurert. – Jeg reagerer fortsatt hvis jeg er uforsiktig.
            Men terskelen er mye høyere nå. Jeg kan faktisk nyte en sommerdag uten å se frem til
            kløen i etterkant, sier hun.
          </p>
        </section>

        {ctaAfterIntro ? (
          <div id="vg-cta-top">
            <VGCtaBox
              ctaId="vg_artikel_top"
              position="top"
              scrollTargetId="order"
              heading="Start din naturlige glød i dag"
            />
          </div>
        ) : (
          <div id="vg-cta-top">
            <VGCtaBox
              ctaId="vg_artikel_top"
              position="top"
              scrollTargetId="order"
              heading="Gjør som Marianne — bestill Royal Tan"
            />
          </div>
        )}

        {/* ——— HVORFOR DE FLESTE PRODUKTER FEILER ——— */}
        <section className="mb-10" data-testid="section-why-fail">
          <h2 className="text-xl md:text-2xl font-serif font-bold text-[#1C1C1C] mb-4">
            Problemet med de fleste betakaroten-produkter
          </h2>

          <p className="text-stone-700 leading-relaxed mb-4">
            Betakaroten er et <strong className="text-[#1C1C1C]">fettløselig</strong> stoff. Det betyr
            at det ikke løses opp i vann, men krever fett for å absorberes i tarmen og transporteres
            til huden. Et vanlig betakaroten-tilskudd tatt på tom mage kan ha et opptak på under
            10 % av det som faktisk er i tabletten.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            Det andre problemet er kilden. Syntetisk betakaroten, som brukes i billige produkter, gir
            en annen fargenivårespons enn naturlig betakaroten — og er også årsaken til det beryktet
            oransje skjæret. Naturlig betakaroten fra matkilder gir en varmere, gylden tone.
          </p>

          <p className="text-stone-700 leading-relaxed mb-6">
            Det tredje problemet er mangelen på <strong className="text-[#1C1C1C]">synergistiske
            ingredienser</strong>. Betakaroten alene bygger opp farge, men uten kobber fungerer ikke
            melaninproduksjonen optimalt. Uten kollagen taper huden elastisitet. Uten vitamin E
            brytes fargepigmentene raskere ned. Et komplett produkt må håndtere hele kjeden.
          </p>

          <Faktaboks title="Slik øker du opptaket av betakaroten">
            <p>
              <strong>Ta med et fettholdig måltid:</strong> Avokado, egg eller nøtter øker
              opptaket betydelig. Fett er nødvendig for at tarmveggen skal absorbere fettløselige
              karotenider.
            </p>
            <p>
              <strong>Piperin:</strong> Ekstrakt av sort pepper (piperin) hemmer enzymer som
              bryter ned betakaroten i tarmen. Studier viser 150–200 % økt biotilgjengelighet.
            </p>
            <p>
              <strong>Konsistens:</strong> Betakaroten lagres gradvis. Daglig inntak over 6–8 uker
              gir målbar effekt. Sporadisk bruk gir lite.
            </p>
          </Faktaboks>
        </section>

        {/* ——— ROYAL TAN FORKLART ——— */}
        <section className="mb-10 bg-stone-50 p-6" data-testid="section-royal-tan">
          <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">
            Hva gjør Royal Tan annerledes?
          </h2>

          <p className="text-stone-600 text-sm leading-relaxed mb-5">
            Royal Tan er utviklet rundt tre kjerneproblemer: opptak, fargekvalitet og fullspektrum
            hudstøtte. Formelen inneholder 21 aktive ingredienser.
          </p>

          <div className="space-y-5">
            <div data-testid="ingredient-betakaroten">
              <p className="font-bold text-[#1C1C1C] text-sm mb-1">
                Betakaroten 20 mg — Gold Source
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">
                Naturlig betakaroten fra ikke-syntetiske kilder. Gold Source-kvalitet gir en ren,
                gyllen undertone — ikke oransje. Lagres i underhuden og øker over tid med regelmessig
                bruk.
              </p>
            </div>

            <div data-testid="ingredient-black-carrot">
              <p className="font-bold text-[#1C1C1C] text-sm mb-1">
                Black Carrot — sort gulrot fra Tyrkia
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">
                Sort gulrot inneholder <strong>antocyaniner</strong> — mørke naturlige pigmenter som
                forsterker og dypner hudfargen utover hva betakaroten alene gir. Kombinasjonen av
                gyllen betakaroten og mørk antocyanin er det som gir Royal Tan sin karakteristiske
                dype, naturlige tone. Sort gulrot er dyrket i Anatolia i tusenvis av år og er blant
                de mest pigmenterte naturlige kildene kjent.
              </p>
            </div>

            <div data-testid="ingredient-kobber">
              <p className="font-bold text-[#1C1C1C] text-sm mb-1">
                Kobber 1 mg (100 % av anbefalt dagsdose)
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">
                Kobber er det kofaktoren enzymet tyrosinase er avhengig av for å produsere melanin.
                Uten tilstrekkelig kobber bremses melaninproduksjonen — uansett sol. Royal Tan
                dekker 100 % av anbefalt daglig inntak, noe de fleste betakaroten-produkter
                overser helt.
              </p>
            </div>

            <div data-testid="ingredient-piperin">
              <p className="font-bold text-[#1C1C1C] text-sm mb-1">
                Piperin 1,5 mg — bio-enhancer fra sort pepper
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">
                Piperin hemmer tarmens cytokrom P450-enzymer som ellers bryter ned betakaroten
                før det absorberes. Kliniske studier viser at piperin kan øke opptaket av
                betakaroten med <strong>150–200 %</strong>. Det betyr at kroppen faktisk bruker
                mesteparten av det som er i tabletten, ikke bare en brøkdel.
              </p>
            </div>

            <div data-testid="ingredient-kollagen">
              <p className="font-bold text-[#1C1C1C] text-sm mb-1">
                Kollagen 300 mg + Vitamin C 200 mg
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">
                Kollagen er hudens strukturelle byggekloss. Vitamin C er nødvendig for at kroppen
                skal kunne syntetisere nytt kollagen. Kombinasjonen støtter hudens fasthet og
                gjør at glansen varer lengre — ikke bare overflatefarge.
              </p>
            </div>

            <div data-testid="ingredient-biotin">
              <p className="font-bold text-[#1C1C1C] text-sm mb-1">
                Biotin, Sink, B-vitaminkompleks (8 B-vitaminer)
              </p>
              <p className="text-sm text-stone-600 leading-relaxed">
                Biotin og sink støtter normal hår- og neglestruktur. B-vitaminene er sentrale
                for cellemetabolisme og hudcellefornyelse. Hele B-vitaminkomplekset (B1 til B12)
                er inkludert for en komplett formel.
              </p>
            </div>
          </div>
        </section>

        <VGCtaBox
          ctaId="vg_artikel_mid"
          position="mid"
          scrollTargetId="order"
          heading="Bli klar til sommeren — bestill Royal Tan"
        />

        {/* ——— LENE ——— */}
        <section className="mb-10" data-testid="section-lene">
          <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-5">
            Influenceren som testet markedet — og fant én vinner
          </h2>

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
            For Lene Angelica Nilsen startet det som et prosjekt. Som influencer med stor interesse
            for hudpleie ønsket hun å finne det beste betakaroten-produktet på det norske markedet
            — og hun var systematisk. – Jeg testet syv ulike produkter over to år. Og jeg lærte
            fort at det er stor forskjell, forteller hun.
          </p>

          <p className="text-stone-700 leading-relaxed mb-4">
            – Det første og tydeligste problemet med billige betakaroten-tabletter er oransje skjær.
            Det skyldes syntetisk betakaroten. Kroppen klarer ikke å bruke det fullt ut, så det
            hoper seg opp i huden og gir en kunstig, kald tone. Black Carrot i Royal Tan motvirker
            dette fordi antocyaninene toner ned oransjen og gir dybde, forklarer hun.
          </p>

          <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-6">
            <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
            <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">
              "Royal Tan er det eneste produktet jeg har testet som gir en faktisk naturlig farge.
              Jeg ser ut som om jeg har vært i syden — ikke som om jeg har spist for mange gulrøtter."
            </p>
            <p className="text-xs text-stone-500 mt-2 font-medium">— Lene Angelica Nilsen</p>
          </div>

          <p className="text-stone-700 leading-relaxed mb-4">
            Lene legger til at resultater tar tid — og at det er en vanlig feil å gi opp for tidlig.
            – De fleste forventer resultater etter to uker. Men kroppen trenger 6–8 uker for å bygge
            opp karotenoidlagrene i huden. Det er ingen snarvei. Du starter gradvis å se en
            forskjell fra uke 3–4, men den virkelige gløden kommer mellom uke 6 og 8, sier hun.
          </p>

          <p className="text-stone-700 leading-relaxed">
            – Jeg ser på Royal Tan som et multiprodukt. Det har hjulpet mot soleksem, gjort meg
            brun, og gitt bedre hår og negler. Det er den eneste tabletten jeg fortsetter å ta
            hele året, avslutter hun.
          </p>
        </section>

        {/* ——— TIDSLINJE ——— */}
        <section className="mb-10 bg-[#1C1C1C] text-white p-6" data-testid="section-timeline">
          <h2 className="text-xl font-serif font-bold text-white mb-6">
            Hva skjer i kroppen — uke for uke
          </h2>
          <div className="space-y-5">
            {[
              {
                week: "Uke 1–2",
                title: "Opptak og fordeling",
                desc: "Betakaroten absorberes i tynntarmen og binder seg til lipoproteiner i blodet. Piperin sørger for at opptaket er 150–200 % høyere enn uten enhancer. Kobber begynner å støtte tyrosinase-aktiviteten. Ingen synlig endring ennå.",
              },
              {
                week: "Uke 3–4",
                title: "Lagring i underhuden",
                desc: "Betakaroten lagres gradvis i det subkutane fettlaget. Noen merker at huden virker litt friskere og mer jevntont. Neglene kan kjennes sterkere. Soleksem-disponerte rapporterer at terskelen for reaksjon begynner å øke.",
              },
              {
                week: "Uke 5–6",
                title: "Synlig glød",
                desc: "Karotenoidlagrene er godt oppbygget. Huden reflekterer nå lys annerledes — en varmere, gyllen undertone er synlig. Kombinert med normal soleksponering aktiveres melaninproduksjonen raskere og dypere enn før.",
              },
              {
                week: "Uke 7–8+",
                title: "Full effekt — gyllen glød",
                desc: "Betakaroten og antocyaniner fra Black Carrot er i balanse i huden. Naturlig brunfarge er dypere og varer lengre. Kollagen støtter fasthet. Effekten vedlikeholdes med daglig bruk.",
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

        {/* ——— HVEM PASSER DET FOR ——— */}
        <section className="mb-10" data-testid="section-who">
          <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">
            Passer Royal Tan for deg?
          </h2>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-stone-50 p-4 border border-stone-200">
              <p className="text-sm font-bold text-[#1C1C1C] mb-3">Typisk passer godt for:</p>
              <ul className="space-y-2 text-sm text-stone-600">
                <li className="flex gap-2">
                  <span className="text-[#D4AF37] font-bold shrink-0">✓</span>
                  Lyse hudtyper (type I–II) som sjelden tanker
                </li>
                <li className="flex gap-2">
                  <span className="text-[#D4AF37] font-bold shrink-0">✓</span>
                  De som lider av soleksem / polymorf lyseksem
                </li>
                <li className="flex gap-2">
                  <span className="text-[#D4AF37] font-bold shrink-0">✓</span>
                  De som vil forsterke naturlig brunfarge
                </li>
                <li className="flex gap-2">
                  <span className="text-[#D4AF37] font-bold shrink-0">✓</span>
                  De som vil ha sunnere hår, hud og negler generelt
                </li>
                <li className="flex gap-2">
                  <span className="text-[#D4AF37] font-bold shrink-0">✓</span>
                  Kvinner og menn over 18 år
                </li>
              </ul>
            </div>
            <div className="bg-stone-50 p-4 border border-stone-200">
              <p className="text-sm font-bold text-[#1C1C1C] mb-3">Bør vente eller konsultere lege:</p>
              <ul className="space-y-2 text-sm text-stone-600">
                <li className="flex gap-2">
                  <span className="text-stone-400 font-bold shrink-0">—</span>
                  Gravide og ammende
                </li>
                <li className="flex gap-2">
                  <span className="text-stone-400 font-bold shrink-0">—</span>
                  De som allerede tar høydose vitamin A (retinol)
                </li>
                <li className="flex gap-2">
                  <span className="text-stone-400 font-bold shrink-0">—</span>
                  Røykere (høydose betakaroten anbefales ikke)
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* ——— SLIK BRUKER DU DET ——— */}
        <section className="mb-10 border border-stone-200 p-6" data-testid="section-how-to-use">
          <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-4">Slik bruker du Royal Tan</h2>
          <ol className="space-y-4">
            <li className="flex gap-4" data-testid="usage-step-0">
              <span className="w-6 h-6 bg-[#D4AF37] text-black text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
              <div>
                <p className="font-bold text-[#1C1C1C] text-sm mb-1">Ta 2 tabletter daglig — alltid med mat</p>
                <p className="text-sm text-stone-600">Betakaroten er fettløselig. Et måltid med naturlig fett (egg, avokado, nøtter) kan øke opptaket med 30–50 % sammenlignet med å ta dem på tom mage.</p>
              </div>
            </li>
            <li className="flex gap-4" data-testid="usage-step-1">
              <span className="w-6 h-6 bg-[#D4AF37] text-black text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
              <div>
                <p className="font-bold text-[#1C1C1C] text-sm mb-1">Start 4–6 uker før sommersesongen</p>
                <p className="text-sm text-stone-600">Karotenoidene trenger tid til å bygge seg opp i huden. De som starter i april er klar til ferien i juni. Du ser de beste resultatene etter 6–8 uker.</p>
              </div>
            </li>
            <li className="flex gap-4" data-testid="usage-step-2">
              <span className="w-6 h-6 bg-[#D4AF37] text-black text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">3</span>
              <div>
                <p className="font-bold text-[#1C1C1C] text-sm mb-1">Fortsett hele sommeren — gjerne hele året</p>
                <p className="text-sm text-stone-600">Effekten vedlikeholdes med daglig bruk. Mange fortsetter året rundt for de generelle hud-, hår- og neglefordelene B-vitaminer og kollagen gir.</p>
              </div>
            </li>
          </ol>
        </section>

        <div className="text-center py-4" data-testid="order-anchor-label">
          <span className="text-xs text-stone-400 uppercase tracking-widest font-medium">
            ↓ Bestill direkte her — leveres innen 2–4 dager
          </span>
        </div>

        <button
          onClick={scrollToTop}
          className="text-xs text-stone-400 underline hover:text-[#D4AF37] transition-colors mt-2 mb-6 block mx-auto"
          data-testid="button-scroll-top"
        >
          ↑ Tilbake til toppen
        </button>
      </main>

      <div id="order">
        <OrderSection />
      </div>

      <footer className="border-t border-stone-200 py-6 px-4 mt-8" data-testid="footer-vg">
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
            scrollToOrder();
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
