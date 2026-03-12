import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";

export default function IntegritetspolicyPage() {
  return (
    <div className="min-h-screen bg-white">
      <SEOHead
        title="Personvernerklæring"
        description="Les vår personvernerklæring. Informasjon om hvordan Royal Tan behandler dine personopplysninger, cookies og dine rettigheter."
        canonicalPath="/integritetspolicy"
        keywords="personvern, personvernerklæring, Royal Tan, GDPR, cookies, personopplysninger"
      />
      <Header />
      
      <main className="pt-32 pb-24">
        <div className="container mx-auto px-4 max-w-4xl">
          <h1 className="text-4xl md:text-5xl font-serif text-[#1C1C1C] mb-8">Integritetspolicyen</h1>
          
          <div className="prose prose-stone max-w-none text-stone-700">
            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-8 mb-4">Behandling av personopplysninger i Vita Pura AS</h2>
            <p className="mb-4">
              Når du er i kontakt med oss som kunde behandler Vita Pura AS personopplysninger om deg. 
              Nedenfor finner du derfor informasjon om hvilke personopplysninger som samles inn, hvorfor vi gjør dette og dine rettigheter knyttet til behandlingen av personopplysningene.
            </p>

            <p className="mb-4">
              Behandlingsansvarlig for personopplysningene vi behandler er Vita Pura AS ved daglig leder André Myrvold Hefner.
            </p>

            <div className="bg-stone-50 p-6 rounded-lg mb-8">
              <p className="mb-2"><strong>Kontaktinformasjon:</strong></p>
              <p className="mb-1">Adresse: Bjørumsvegen 15, 4820 Froland</p>
              <p className="mb-1">E-post: <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline">support@vitapura.com</a></p>
              <p className="mb-1">Telefon: 37 00 59 23</p>
              <p>Organisasjonsnr.: 919 511 427</p>
            </div>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Hvorfor samler vi inn personopplysninger</h2>
            <p className="mb-4">
              Vi samler inn og bruker dine personopplysninger til ulike formål avhengig av hvem du er og hvordan vi kommer i kontakt med deg:
            </p>

            <ul className="list-disc pl-6 mb-6 space-y-3">
              <li><strong>Etablering av kundeforhold</strong> - kontaktinformasjon, betalingsopplysninger, kjøpshistorikk</li>
              <li><strong>Lagring av korrespondanse</strong> - dokumentasjon knyttet til kundeforholdet</li>
              <li><strong>Fakturering</strong> - kontaktinformasjon og betalingsinformasjon</li>
              <li><strong>Markedsføring</strong> - navn og e-postadresse (med samtykke)</li>
              <li><strong>Sikkerhet</strong> - logger, sikkerhetshendelser</li>
            </ul>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Utlevering av personopplysninger</h2>
            <p className="mb-4">
              Vi utleverer ikke personopplysningene dine videre til andre med mindre det foreligger et lovlig grunnlag eller pålegg for slik utlevering.
            </p>
            <p className="mb-4">
              Vita Pura AS bruker følgende databehandlere:
            </p>
            <ul className="list-disc pl-6 mb-6 space-y-2">
              <li><strong>Direct House Arendal AS</strong> - kundeservice og forsendelser</li>
              <li><strong>Riverty Norway AS</strong> - fakturaadministrasjon og inkasso</li>
            </ul>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Lagringstid</h2>
            <p className="mb-4">
              Vi lagrer dine personopplysninger så lenge det er nødvendig for det formål personopplysningene ble samlet inn for:
            </p>
            <ul className="list-disc pl-6 mb-6 space-y-2">
              <li><strong>Kundeopplysninger:</strong> Så lenge kundeforholdet varer og opptil 10 år etter avslutning</li>
              <li><strong>Faktureringsinformasjon:</strong> Opptil 5 år etter regnskapsår</li>
              <li><strong>Sikkerhetslogger:</strong> Opptil 1 år</li>
            </ul>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Dine rettigheter</h2>
            <p className="mb-4">
              Du har rett til å kreve innsyn, retting eller sletting av personopplysningene vi behandler om deg. 
              Du har videre rett til å kreve begrenset behandling og på visse vilkår rette innsigelse mot behandlingen.
            </p>
            <p className="mb-4">
              For å ta i bruk dine rettigheter må du ta kontakt med oss på e-post eller telefon. Vi vil svare på din henvendelse så fort som mulig, og senest innen 30 dager.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Klager</h2>
            <p className="mb-4">
              Dersom du mener at vår behandling av personopplysninger ikke stemmer med det vi har beskrevet her, 
              kan du klage til Datatilsynet på <a href="https://www.datatilsynet.no" className="text-[#D4AF37] hover:underline" target="_blank" rel="noopener noreferrer">www.datatilsynet.no</a>.
            </p>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
