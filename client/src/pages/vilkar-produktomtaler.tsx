import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";

export default function VilkarProduktomtalerPage() {
  return (
    <div className="min-h-screen bg-[#1C1C1C] text-white">
      <SEOHead
        title="Vilkår for kundeanmeldelser og produktomtaler | Royal Tan"
        description="Les vilkårene for kundeanmeldelser, produktomtaler og videoomtaler hos Royal Tan / Vita Pura."
        canonicalPath="/vilkar-produktomtaler"
        keywords="vilkår, kundeanmeldelser, produktomtaler, videoomtale, Royal Tan"
      />
      <Header />

      <main className="pt-32 pb-24">
        <div className="container mx-auto px-4 max-w-4xl">
          <h1 className="text-4xl md:text-5xl font-serif mb-4 text-center" data-testid="heading-vilkar-produktomtaler">
            Vilkår for <span className="text-[#D4AF37]">produktomtaler</span>
          </h1>
          <p className="text-stone-400 text-center mb-12 text-lg">
            Vilkår som gjelder for kundeanmeldelser og video-produktomtaler
          </p>

          <div className="space-y-12">
            <section className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800" data-testid="section-vilkar-tekst">
              <h2 className="text-2xl font-serif text-[#D4AF37] mb-6">Vilkår kundeanmeldelser / produktomtaler</h2>
              <div className="space-y-4 text-stone-300 leading-relaxed">
                <p>
                  Ved å skrive en kundeanmeldelse/produktomtale av våre produkter, gir du Vita Pura AS rett til å bruke alle dine anmeldelser/omtaler i vår markedsføring og/eller annonsering, inkludert, men ikke begrenset til, vår nettbutikk, sosiale medier, nyhetsbrev, e-poster og annen kundekommunikasjon, butikkmateriell og andre markedsføringsformål uten å motta kompensasjon.
                </p>
                <p>
                  Videre gir du Vita Pura AS rett til å vurdere anmeldelsene/omtalene før de publiseres. Vi vil kun publisere anmeldelser/omtaler som inneholder relevant informasjon om et produkt og vil derfor ikke publisere anmeldelser/omtaler som generelt anses å være upassende, inneholder uanstendig språk eller informasjon som kan identifisere enkeltpersoner.
                </p>
                <p>
                  Vita Pura AS forbeholder seg retten til å fjerne enhver kundeanmeldelse/produktomtale når som helst, for eksempel hvis kommentaren viser seg å bryte reglene ovenfor, hvis produktet er utsolgt, eller hvis kommentaren på annen måte er utdatert eller irrelevant.
                </p>
              </div>
            </section>

            <section className="bg-stone-900/50 rounded-2xl p-8 border border-stone-800" data-testid="section-vilkar-video">
              <h2 className="text-2xl font-serif text-[#D4AF37] mb-6">Vilkår produktomtale-video</h2>
              <div className="space-y-4 text-stone-300 leading-relaxed">
                <p>
                  Ved å laste opp produktomtale-video, gir du Vita Pura AS rett til å vurdere, og eventuelt redigere, ditt videomateriale før publisering. Vi vil kun publisere omtaler som inneholder relevant informasjon om et produkt, samt er av høy/god videokvalitet og vil derfor ikke publisere omtaler som generelt anses å være upassende, inneholder uanstendig og/eller utydelig språk, video av for lav kvalitet, eller som generelt ikke anses som passende for Vita Pura AS.
                </p>
                <p>
                  Ved opplastning av produktomtale-video av våre produkter, gir du Vita Pura AS rett til å bruke dine video- og bildemateriell i vår markedsføring og/eller annonsering, inkludert, men ikke begrenset til, vår nettbutikk, sosiale medier, nyhetsbrev, e-poster og annen kundekommunikasjon, butikkmateriell og andre markedsføringsformål med en kompensasjon i form av et gavekort pålydende kr 500,- (fem hundre norske kroner) sendt til oppgitt epostadresse ved opplastning, ved publisering av ditt innsendte materiale/når din produktomtale-video tas i bruk.
                </p>
                <p>
                  Du er selv ansvarlig for at riktig epostadresse er oppgitt ved opplastning. Vennligst sjekk spam/søppelpostmappen din om du ser din video er i bruk og du ikke har mottatt noen epost om dette.
                </p>
                <p>
                  Vita Pura AS forbeholder seg retten til å fjerne enhver produktomtale-video når som helst, for eksempel hvis videoen viser seg å bryte reglene ovenfor, hvis produktet er utsolgt, eller hvis videoen på annen måte er utdatert eller irrelevant.
                </p>
              </div>
            </section>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
