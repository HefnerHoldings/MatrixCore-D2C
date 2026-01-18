import { productConfig } from "@/lib/productConfig";
import { cn } from "@/lib/utils";
import beachBg from "@assets/generated_images/happy_attractive_couple_sunbathing_on_a_luxury_beach.png";

export function HowItWorks() {
  return (
    <section className="py-24 relative overflow-hidden" id="how-it-works">
      {/* Background Image */}
      <div 
        className="absolute inset-0 z-0"
        style={{
            backgroundImage: `url(${beachBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center 40%',
        }}
      />
      
      {/* Gradient Overlay for text readability */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/40 to-black/80 z-10" />

      <div className="container mx-auto px-4 relative z-20">
        <div className="text-center max-w-2xl mx-auto mb-20">
          <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4 block">Enkel rutine</span>
          <h2 className="text-3xl md:text-5xl font-serif text-white mb-6">Slik fungerer Royal Tan</h2>
          <p className="text-white/80 text-lg font-light">Tre enkle steg til din beste farge noensinne.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-16 relative">
          {/* Connector Line (Desktop) - Gold Gradient */}
          <div className="hidden md:block absolute top-12 left-[16%] right-[16%] h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/50 to-transparent z-0" />

          {productConfig.howItWorks.map((step, idx) => (
            <div key={idx} className="relative z-10 flex flex-col items-center text-center group">
              <div className="w-24 h-24 bg-black/40 backdrop-blur-md rounded-full border border-[#D4AF37]/30 flex items-center justify-center mb-8 shadow-xl shadow-black/20 group-hover:border-[#D4AF37] group-hover:scale-110 transition-all duration-500">
                <span className="text-4xl font-serif text-[#D4AF37] font-bold leading-none pt-1">{step.step}</span>
              </div>
              <h3 className="text-xl font-serif font-medium mb-4 text-white">{step.title}</h3>
              <p className="text-white/80 max-w-xs text-lg font-light leading-relaxed">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
