import { productConfig } from "@/lib/productConfig";
import { AlertCircle, Mail, Phone, MapPin, Instagram, Facebook } from "lucide-react";
import { NewsletterSignup } from "@/components/NewsletterSignup";

export function Footer() {
  return (
    <footer className="bg-[#0C0C0C] text-white">
      {/* Newsletter Section */}
      <div className="border-b border-white/5">
        <div className="container mx-auto px-4 max-w-7xl py-12">
          <div className="max-w-md mx-auto md:max-w-none md:flex md:items-center md:justify-between md:gap-8">
            <div className="text-center md:text-left mb-6 md:mb-0">
              <div className="flex items-center justify-center md:justify-start gap-2 mb-2">
                <span className="text-xs uppercase tracking-widest text-[#D4AF37]">Vita Pura</span>
                <span className="text-xs text-gray-600">•</span>
                <span className="text-xs uppercase tracking-widest text-gray-500">Nyhetsbrev</span>
              </div>
              <h3 className="text-xl font-serif text-white mb-2">Hold deg oppdatert på helse og skjønnhet</h3>
              <p className="text-gray-400 text-sm">Få eksklusive tilbud, nye produkter og våre beste tips for naturlig velvære.</p>
            </div>
            <div className="flex-1 max-w-md">
              <NewsletterSignup source="footer" compact />
            </div>
          </div>
        </div>
      </div>
      
      {/* Main Footer */}
      <div className="container mx-auto px-4 max-w-7xl py-16 md:py-20">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-12 md:gap-8">
          
          {/* Brand Column */}
          <div className="md:col-span-4 space-y-6">
            <div>
              <h3 className="text-2xl font-serif tracking-wider">
                <span className="text-[#D4AF37]">ROYAL</span> <span className="text-white">TAN</span>
              </h3>
              <p className="text-[10px] text-gray-500 uppercase tracking-[0.3em] mt-1">by Vita Pura</p>
            </div>
            <p className="text-gray-400 text-sm leading-relaxed max-w-xs">Solbrun sommerglød – innenfra. En helhetlig skjønnhetsformel, ikke bare Norges mest potente betakarotentilskudd. 21 virkestoffer for naturlig glød, sterkere hud, hår og negler.</p>
            <a 
              href="https://royaltan.no" 
              target="_blank" 
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-[#D4AF37] text-sm font-medium hover:text-[#E5C76B] transition-colors mt-4"
            >
              Bestill på royaltan.no →
            </a>
            <div className="flex gap-4 pt-2">
              <a href="#" className="w-10 h-10 rounded-full bg-white/5 hover:bg-[#D4AF37]/20 flex items-center justify-center transition-colors group">
                <Instagram size={18} className="text-gray-400 group-hover:text-[#D4AF37]" />
              </a>
              <a href="#" className="w-10 h-10 rounded-full bg-white/5 hover:bg-[#D4AF37]/20 flex items-center justify-center transition-colors group">
                <Facebook size={18} className="text-gray-400 group-hover:text-[#D4AF37]" />
              </a>
            </div>
          </div>
          
          {/* Quick Links */}
          <div className="md:col-span-2">
            <h4 className="text-xs font-bold text-white uppercase tracking-widest mb-6">Navigasjon</h4>
            <ul className="space-y-3 text-sm text-gray-400">
              <li><a href="/slik-fungerer-det" className="hover:text-[#D4AF37] transition-colors">Slik fungerer det</a></li>
              <li><a href="/virkestoffer" className="hover:text-[#D4AF37] transition-colors">Virkestoffer</a></li>
              <li><a href="/teknologi" className="hover:text-[#D4AF37] transition-colors">Teknologi</a></li>
              <li><a href="/historier" className="hover:text-[#D4AF37] transition-colors">Historier</a></li>
              <li><a href="#order-form" className="hover:text-[#D4AF37] transition-colors">Bestill nå</a></li>
            </ul>
          </div>
          
          {/* Support Links */}
          <div className="md:col-span-2">
            <h4 className="text-xs font-bold text-white uppercase tracking-widest mb-6">Kundeservice</h4>
            <ul className="space-y-3 text-sm text-gray-400">
              <li><a href="/support" className="hover:text-[#D4AF37] transition-colors">Support</a></li>
              <li><a href="/support#faq" className="hover:text-[#D4AF37] transition-colors">FAQ</a></li>
              <li><a href="/angrerett-retur" className="hover:text-[#D4AF37] transition-colors">Retur & Angrerett</a></li>
            </ul>
          </div>
          
          {/* Contact */}
          <div className="md:col-span-4">
            <h4 className="text-xs font-bold text-white uppercase tracking-widest mb-6">Kontakt oss</h4>
            <ul className="space-y-4 text-sm text-gray-400">
              <li className="flex items-center gap-3">
                <Mail size={16} className="text-[#D4AF37]" />
                <a href="mailto:support@vitapura.com" className="hover:text-[#D4AF37] transition-colors">support@vitapura.com</a>
              </li>
              <li className="flex items-center gap-3">
                <Phone size={16} className="text-[#D4AF37]" />
                <a href="tel:+4737005923" className="hover:text-[#D4AF37] transition-colors">+47 37 00 59 23</a>
              </li>
              <li className="flex items-start gap-3">
                <MapPin size={16} className="text-[#D4AF37] mt-0.5" />
                <span>Vita Pura AS<br/>Bjørumsvegen 15<br/>4820 Froland</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
      {/* Compliance Block */}
      {productConfig.compliance.showDisclaimer && (
        <div className="border-t border-white/5 bg-[#080808]">
          <div className="container mx-auto px-4 py-5">
            <div className="flex items-start gap-3 text-xs text-gray-500">
              <AlertCircle className="w-4 h-4 text-gray-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <span className="text-gray-400">{productConfig.compliance.disclaimerText}</span>
                <span className="mx-2">•</span>
                {productConfig.compliance.cantPromise.map((item, idx) => (
                  <span key={idx}>
                    {item}{idx < productConfig.compliance.cantPromise.length - 1 ? " • " : ""}
                  </span>
                ))}
              </p>
            </div>
          </div>
        </div>
      )}
      {/* Bottom Bar */}
      <div className="border-t border-white/5 bg-black">
        <div className="container mx-auto px-4 py-6">
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <p className="text-xs text-gray-600">
              © {new Date().getFullYear()} Vita Pura AS. Alle rettigheter reservert.
            </p>
            <div className="flex flex-wrap justify-center gap-6 text-xs text-gray-500">
              <a href="#" className="hover:text-[#D4AF37] transition-colors">Personvern</a>
              <a href="#" className="hover:text-[#D4AF37] transition-colors">Vilkår</a>
              <a href="#" className="hover:text-[#D4AF37] transition-colors">Cookies</a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
