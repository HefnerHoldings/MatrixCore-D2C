import { productConfig } from "@/lib/productConfig";

export function Footer() {
  return (
    <footer className="bg-black text-white border-t border-primary/10 py-20">
      <div className="container mx-auto px-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-16 mb-16">
          <div className="md:col-span-2 space-y-6">
            <h3 className="text-3xl font-serif text-primary tracking-wide">{productConfig.brandName}</h3>
            <p className="text-gray-400 max-w-sm leading-relaxed">
              Dedikert til å utvikle markedets mest eksklusive og effektive skjønnhetsprodukter. Royal Tan setter en ny standard for hva du kan forvente av et kosttilskudd.
            </p>
          </div>
          
          <div>
            <h4 className="font-serif text-lg text-primary mb-6">Kundeservice</h4>
            <ul className="space-y-4 text-sm text-gray-400">
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Kontakt oss</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Frakt og levering</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Retur og angrerett</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Personvern</a></li>
            </ul>
          </div>
          
          <div>
            <h4 className="font-serif text-lg text-primary mb-6">Produkt</h4>
            <ul className="space-y-4 text-sm text-gray-400">
              <li><a href="#ingredients" className="hover:text-primary transition-colors duration-300">Ingredienser</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Om oss</a></li>
              <li><a href="#" className="hover:text-primary transition-colors duration-300">Bli forhandler</a></li>
            </ul>
          </div>
        </div>
        
        <div className="pt-8 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-6 text-xs text-gray-600 uppercase tracking-widest">
          <p>© {new Date().getFullYear()} {productConfig.brandName}. Alle rettigheter reservert.</p>
          <div className="flex gap-8">
            <span className="hover:text-primary transition-colors cursor-default">Produsert i EU</span>
            <span className="hover:text-primary transition-colors cursor-default">GMP Sertifisert</span>
            <span className="hover:text-primary transition-colors cursor-default">Best i Test 2026</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
