import { productConfig } from "@/lib/productConfig";

export function Footer() {
  return (
    <footer className="bg-foreground text-background py-16">
      <div className="container mx-auto px-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-12">
          <div className="md:col-span-2">
            <h3 className="text-2xl font-serif mb-6 text-white">{productConfig.brandName}</h3>
            <p className="text-white/60 max-w-sm mb-6">
              Premium kosttilskudd utviklet med omtanke for kvalitet, renhet og effekt. 
              Din daglige støtte for naturlig velvære.
            </p>
          </div>
          
          <div>
            <h4 className="font-medium text-white mb-4">Kundeservice</h4>
            <ul className="space-y-3 text-sm text-white/60">
              <li><a href="#" className="hover:text-primary transition-colors">Kontakt oss</a></li>
              <li><a href="#" className="hover:text-primary transition-colors">Frakt og levering</a></li>
              <li><a href="#" className="hover:text-primary transition-colors">Retur og angrerett</a></li>
              <li><a href="#" className="hover:text-primary transition-colors">Personvern</a></li>
            </ul>
          </div>
          
          <div>
            <h4 className="font-medium text-white mb-4">Produkt</h4>
            <ul className="space-y-3 text-sm text-white/60">
              <li><a href="#" className="hover:text-primary transition-colors">Ingredienser</a></li>
              <li><a href="#" className="hover:text-primary transition-colors">Om oss</a></li>
              <li><a href="#" className="hover:text-primary transition-colors">Abonnement</a></li>
            </ul>
          </div>
        </div>
        
        <div className="pt-8 border-t border-white/10 flex flex-col md:flex-row justify-between items-center gap-4 text-xs text-white/40">
          <p>© {new Date().getFullYear()} {productConfig.brandName}. Alle rettigheter reservert.</p>
          <div className="flex gap-4">
            <span>Produsert i EU</span>
            <span>GMP Sertifisert</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
