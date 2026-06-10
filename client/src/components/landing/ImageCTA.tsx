import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import ctaImage from "@assets/stock_images/woman_with_beautiful_f1f82cbb.jpg";

export function ImageCTA() {
  const scrollToOrderForm = () => {
    document.getElementById('order-form')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section className="relative h-[600px] w-full overflow-hidden">
      {/* Background Image */}
      <div 
        className="absolute inset-0 z-0"
        style={{
            backgroundImage: `url(${ctaImage})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }}
      />
      {/* Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/40 to-transparent z-10" />
      <div className="container mx-auto px-4 max-w-7xl relative z-20 h-full flex flex-col justify-center">
        <div className="max-w-xl">
          <h2 className="text-4xl md:text-6xl font-serif text-white mb-6 leading-tight">
            Dobbel effekt,<br/>
            <span className="text-[#D4AF37]">dobbel glød</span>
          </h2>
          <p className="text-white/90 text-lg md:text-xl mb-10 leading-relaxed max-w-lg">Akkurat nå har vi stor etterspørsel etter Ditt Produkt. Sikre deg din pakke før vi går tom på lager igjen.</p>
          <Button 
            size="lg" 
            onClick={() => { trackCTA('image_cta'); scrollToOrderForm(); }}
            className="bg-[#D4AF37] hover:bg-[#D4AF37]/90 text-black font-bold h-14 px-8 text-lg rounded-full shadow-[0_0_20px_rgba(212,175,55,0.4)] transition-all duration-300"
          >
            Bestill nå
            <ArrowRight className="ml-2 w-5 h-5" />
          </Button>
        </div>
      </div>
    </section>
  );
}
