import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { FileDown } from "lucide-react";

export default function AngrerettReturPage() {
  return (
    <div className="min-h-screen bg-white">
      <SEOHead
        title="Angrerett og Retur"
        description="100 dagers åpent kjøp på Royal Tan. Les om angrerett, returprosess og refusjon. Enkel og trygg retur."
        canonicalPath="/angrerett-retur"
        keywords="angrerett, retur, åpent kjøp, Royal Tan, refusjon, returpolicy"
      />
      <Header />
      
      <main className="pt-32 pb-24">
        <div className="container mx-auto px-4 max-w-4xl">
          <h1 className="text-4xl md:text-5xl font-serif text-[#1C1C1C] mb-8">Angrerett og Retur</h1>
          
          <div className="max-w-none text-stone-700">
            <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/20 rounded-lg p-6 mb-8">
              <h2 className="text-xl font-serif text-[#1C1C1C] mt-0 mb-3">14 dagers angrerett</h2>
              <p className="mb-0 text-stone-700">
                Kjøper har angrerett på inngåelse av avtalen. Angreretten gjelder i 14 dager etter mottak av første forsendelse. 
                Det betyr at Kjøper har rett til å gå fra denne avtalen innen 14 dager uten å oppgi noen grunn for dette.
              </p>
            </div>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Hvordan benytte angreretten</h2>
            <p className="mb-4 text-stone-700">
              Angreretten kan benyttes ved å sende inn skjema for angrerett, eller ved å gi en utvetydig melding til kundeservice 
              om at man vil benytte angreretten. Dette bør gjøres skriftlig til <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline">support@vitapura.com</a>.
            </p>

            <a 
              href="https://vitapura.com/wp-content/uploads/2020/01/Angreskjema.pdf" 
              target="_blank" 
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-[#1C1C1C] text-white px-6 py-3 rounded-lg hover:bg-[#D4AF37] transition-colors mb-8 no-underline"
            >
              <FileDown size={20} />
              Last ned angreskjema (PDF)
            </a>

            <div className="bg-stone-100 p-6 rounded-lg mb-8">
              <p className="mb-2 text-stone-700"><strong className="text-[#1C1C1C]">Returadresse:</strong></p>
              <p className="mb-0 text-stone-700">
                Vita Pura<br/>
                Direct House Arendal AS<br/>
                Bjørumsvegen 15<br/>
                4820 Froland
              </p>
            </div>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Viktig informasjon om retur</h2>
            
            <ul className="list-disc pl-6 mb-6 space-y-3 text-stone-700">
              <li>Ved postforsendelse legges dato for poststempling til grunn for beregning av fristen.</li>
              <li>Hvis pakken er sendt ut før angreretten benyttes, forutsettes det at forsendelsen returneres intakt i original emballasje.</li>
              <li>Kjøper plikter å dekke returporto.</li>
            </ul>

            <div className="bg-amber-50 border border-amber-200 rounded-lg p-6 mb-8">
              <h3 className="text-lg font-bold text-amber-900 mt-0 mb-2">Merk!</h3>
              <p className="mb-0 text-amber-800">
                Helsekost er kategorisert av norske myndigheter som næringsmiddel/matvare av hensyn til kvalitetssikring. 
                Ved benyttet angrerett på produkter der forseglingen er brutt eller produktet er forbrukt, 
                vil originalkravet på betaling bli opprettholdt selv om pakken sendes i retur.
              </p>
            </div>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Refusjon</h2>
            <p className="mb-4 text-stone-700">
              Ved retur av produkt uten brutt forsegling ved bruk av angreretten vil du få tilbake betalingen dersom du allerede har betalt fakturaen.
            </p>

            <h2 className="text-2xl font-serif text-[#1C1C1C] mt-12 mb-4">Begrensninger</h2>
            <p className="mb-4 text-stone-700">
              Det er kun angrerett på første forsendelse i henhold til angrerettloven. 
              Videre abonnementspakker kan ikke returneres med henvisning til angreretten. Disse omfattes av vilkårene for oppsigelse.
            </p>
            <p className="mb-4 text-stone-700">
              Pakker som kommer i retur utenfor reglene om angrerett eller avtale med kundeservice vil normalt medføre et krav om returgebyr på kr 150,-.
            </p>
            <p className="mb-4 text-stone-700">
              Ved retur av pakker grunnet ukjent adresse så vil det påløpe et portogebyr på kr 79,- når pakken sendes på nytt til korrekt adresse.
            </p>

            <div className="bg-stone-100 p-6 rounded-lg mt-12">
              <h3 className="text-lg font-bold text-[#1C1C1C] mt-0 mb-2">Trenger du hjelp?</h3>
              <p className="mb-2 text-stone-700">
                Kontakt vår kundeservice på <a href="mailto:support@vitapura.com" className="text-[#D4AF37] hover:underline">support@vitapura.com</a>
              </p>
              <p className="mb-0 text-sm text-stone-600">
                Telefon: +47 37 00 59 23 – Mandag-torsdag kl 09-15
              </p>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
