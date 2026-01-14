import { productConfig } from "@/lib/productConfig";
import { AlertCircle } from "lucide-react";

export function Footer() {
  return (
    <footer className="bg-black text-white border-t border-primary/10 pt-20">
      <div className="container mx-auto px-4 mb-20">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-16">
          <div className="md:col-span-2 space-y-6">
            <h3 className="text-3xl font-serif text-primary tracking-wide">Best i Test 2026</h3>
            <p className="text-gray-400 max-w-sm leading-relaxed">
              Vi er en uavhengig testportal dedikert til å finne de beste skjønnhetsproduktene på markedet. Våre tester er basert på grundige analyser av ingredienser, effekt og brukeropplevelser.
            </p>
            <p className="text-xs text-gray-600 italic">
              Denne siden inneholder annonselenker. Vi kan motta provisjon hvis du kjøper produkter via våre lenker. Dette påvirker ikke våre testresultater eller redaksjonelle integritet.
            </p>
          </div>
          
          <div>
            <h4 className="font-serif text-lg text-primary mb-6">Informasjon</h4>
            <ul className="space-y-4 text-sm text-gray-400">
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Om testen</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Slik tester vi</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Personvern</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Annonsering</a></li>
            </ul>
          </div>
          
          <div>
            <h4 className="font-serif text-lg text-primary mb-6">Kategorier</h4>
            <ul className="space-y-4 text-sm text-gray-400">
              <li><a href="#ingredients" className="hover:text-primary transition-colors duration-300">Hudpleie</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Kosttilskudd</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Sol & Sommer</a></li>
            </ul>
          </div>
        </div>
      </div>
      
      {/* Compliance Block - Full Width Section */}
      {productConfig.compliance.showDisclaimer && (
        <div className="w-full bg-[#0A0A0A] border-y border-white/5 py-12">
          <div className="container mx-auto px-4">
            <div className="flex flex-col md:flex-row gap-8 items-start max-w-5xl mx-auto">
              <AlertCircle className="w-6 h-6 text-primary shrink-0 mt-1" />
              <div className="text-sm text-gray-400 space-y-6 w-full">
                <div className="space-y-2">
                  <p className="font-serif font-bold text-white text-lg">Viktig informasjon</p>
                  <p className="leading-relaxed max-w-2xl">{productConfig.compliance.disclaimerText}</p>
                </div>
                <div className="pt-6 border-t border-white/5 w-full">
                  <p className="font-medium text-white mb-3">Presisering av effekt:</p>
                  <ul className="grid md:grid-cols-2 gap-x-8 gap-y-3">
                    {productConfig.compliance.cantPromise.map((item, idx) => (
                      <li key={idx} className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-primary/50" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="container mx-auto px-4 py-8">
        <div className="flex flex-col md:flex-row justify-between items-center gap-6 text-xs text-gray-600 uppercase tracking-widest">
          <p>© {new Date().getFullYear()} Best i Test Guiden. Alle rettigheter reservert.</p>
          <div className="flex gap-8">
            <span className="hover:text-primary transition-colors cursor-default">Uavhengig</span>
            <span className="hover:text-primary transition-colors cursor-default">Objektiv</span>
            <span className="hover:text-primary transition-colors cursor-default">Kvalitetssikret</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
