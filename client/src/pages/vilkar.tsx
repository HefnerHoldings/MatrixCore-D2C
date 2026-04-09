import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";

export default function VilkarPage() {
  return (
    <div className="min-h-screen bg-white">
      <SEOHead
        title="Kjøpsbetingelser"
        description="Les kjøpsbetingelsene for Royal Tan betakaroten. Informasjon om bestilling, betaling, levering, abonnement og angrerett."
        canonicalPath="/vilkar"
        keywords="kjøpsbetingelser, vilkår, Royal Tan, betakaroten bestilling, angrerett"
      />
      <Header />
      
      <main className="pt-32 pb-24">
        <div className="container mx-auto px-4 max-w-4xl">
          <h1 className="text-4xl md:text-5xl font-serif text-[#1C1C1C] mb-8">Kjøpsbetingelser</h1>
          
          <div className="prose prose-stone max-w-none text-stone-700">
            <p className="text-lg text-stone-600 mb-8">
              Kjøpsbetingelsene gjelder for alt salg av varer fra Vita Pura AS til forbrukere ved salg fra nettbutikk. 
              Ordrebekreftelse og bestilling utgjør sammen med disse betingelser det samlede avtalegrunnlaget for handelen.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Partene i avtalen</h2>
            <p className="mb-4">
              <strong>Selger:</strong> Vita Pura AS<br/>
              Postboks 19<br/>
              4855 Froland
            </p>
            <p className="mb-4">
              Vita Pura AS har organisasjonsnummer 919 511 427
            </p>
            <p className="mb-4">
              Adresse for retur av produkter:<br/>
              Direct House Arendal AS<br/>
              Bjørumsvegen 15<br/>
              4820 Froland
            </p>
            <p className="mb-4">
              <strong>Kundeservice:</strong> Henvendelser til kundeservice bes rettet til: <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline">support@vitapura.com</a>. 
              Telefon +47 37 00 59 23 – Mandag-torsdag kl 09-15.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Avtalen</h2>
            <p className="mb-4">
              Når bestilling er mottatt av Selger er avtalen bindende for begge parter. Selger sender ordrebekreftelse til Kjøper pr e-post 
              som viser bestilte Produkt(er), pris og leveringsintervall. Kjøper er forpliktet til å kontrollere ordrebekreftelsen, 
              og gi Selger beskjed straks dersom ordrebekreftelsen ikke stemmer med bestillingen.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Salg og pris</h2>
            <p className="mb-4">
              Produktet selges gjennom et abonnement uten bindingstid. Ved å godta betingelsene inngår Kjøper en avtale om abonnement 
              med fast levering av det bestilte produktet til prisen som til enhver tid er oppgitt på produktenes nettside og/eller ordrebekreftelse, + frakt, inkl. mva.
            </p>
            <p className="mb-4">
              Det sendes ut en pakke med 90 dagers forbruk hver 80.-90. dag slik at hver forsendelse koster tilsvarende tre måneders pris + frakt, inkl. mva, 
              om ikke annet er oppgitt ved bestilling og ordrebekreftelse. Abonnementet løper frem til oppsigelse.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Levering</h2>
            <p className="mb-4">
              Produktet leveres til Kjøpers postkasse. Forventet leveringstid for første forsendelse er inntil to uker fra bestilling. 
              Kjøper må være over 18 år for å kunne bestille Produktet.
            </p>
            <p className="mb-4">
              Første ordinære forsendelse sendes ut fra 25-30 dager etter velkomsttilbudet og innen 80-90 dager for påfølgende leveranser. 
              Forventet levering er normalt innen 3-10 dager fra forsendelse.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Oppsigelse</h2>
            <p className="mb-4">
              Oppsigelse må skje innen 14 dager etter fakturadato for utsendt Produkt i Tjenesten. Oppsigelse kan skje til kundeservice 
              per e-post eller brev. Ved for sen oppsigelse forplikter Kjøper seg til å motta neste planlagte levering i Tjenesten før abonnementet opphører.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Reklamasjon</h2>
            <p className="mb-4">
              Vi tilstreber en høy kvalitetssikring av våre varer. Skulle det allikevel være feil med forsendelsen må Kjøper ta kontakt 
              med kundeservice så fort som mulig, i motsatt fall tapes rett til reklamasjon. Reklamasjonsretten for Produktet er begrenset til angitt holdbarhetsdato.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Betaling</h2>
            <p className="mb-4">
              Produktene selges som en abonnementsordning. Betaling kan skje via automatiske trekk fra kort eller faktura. 
              Ved betaling med kort aksepterer du automatisk trekk i henhold til abonnementssyklus basert pris, valgt mengde og intervall.
            </p>
            <p className="mb-4">
              Betaling via kort skjer med automatiske trekk via den anerkjente og internasjonale betalingsløsning Stripe. 
              Betaling via faktura organiseres via våre tilbydere Finans2 eller Riverty Norway AS.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Angrerett og retur</h2>
            <p className="mb-4">
              Kjøper har 14 dagers angrerett etter mottak av første forsendelse. Det er kun angrerett på første forsendelse i henhold til angrerettloven. 
              Videre abonnementspakker kan ikke returneres med henvisning til angreretten.
            </p>
            <p className="mb-4">
              Ved retur av produkt uten brutt forsegling ved bruk av angreretten vil du få tilbake betalingen dersom du allerede har betalt fakturaen.
            </p>
            <p className="mb-4">
              Les mer om angrerett og retur her: <a href="/angrerett-retur" className="text-[#D4AF37] hover:underline">Informasjon om angrerett og retur</a>
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Personopplysninger</h2>
            <p className="mb-4">
              Selger garanterer at bruk og oppbevaring av persondata vil bli behandlet konfidensielt og i henhold til personopplysningsloven. 
              Vi oppbevarer ikke sensitiv konto eller kredittinformasjon. Vi viser til vår <a href="/integritetspolicy" className="text-[#D4AF37] hover:underline">personvernerklæring</a>.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Lovvalg og verneting</h2>
            <p className="mb-4">
              Avtalen er underlagt norsk rett. Tvist mellom Kjøper og Selger skal søkes løst gjennom forhandlinger. Rett verneting er Oslo Tingrett.
            </p>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
