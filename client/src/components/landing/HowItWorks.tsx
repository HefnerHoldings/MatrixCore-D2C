import { productConfig } from "@/lib/productConfig";
import { cn } from "@/lib/utils";
import beachBg from "@assets/generated_images/luxury_beach_club_sunset_background.png";

export function HowItWorks() {
  return (
    <section className="py-24 relative overflow-hidden bg-[#FDFCF8] border-t border-stone-200" id="how-it-works">
      <div className="container mx-auto px-4 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-20">
          <h2 className="text-3xl md:text-4xl font-serif text-stone-900 mb-4">Slik fungerer Royal Tan</h2>
          <p className="text-stone-600 text-lg">Tre enkle steg til din beste farge noensinne.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-16 relative">
          {/* Connector Line (Desktop) - Gold Gradient */}
          <div className="hidden md:block absolute top-12 left-[16%] right-[16%] h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/30 to-transparent z-0" />

          {productConfig.howItWorks.map((step, idx) => (
            <div key={idx} className="relative z-10 flex flex-col items-center text-center group">
              <div className="w-24 h-24 bg-white rounded-full border border-stone-200 flex items-center justify-center mb-8 shadow-xl shadow-stone-200/50 group-hover:border-[#D4AF37]/50 transition-all duration-500">
                <span className="text-4xl font-serif text-[#D4AF37] font-bold">{step.step}</span>
              </div>
              <h3 className="text-xl font-serif font-medium mb-4 text-stone-900">{step.title}</h3>
              <p className="text-stone-600 max-w-xs text-lg">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
