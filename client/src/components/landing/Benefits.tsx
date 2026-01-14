import { productConfig } from "@/lib/productConfig";
import { Sun, Shield, Zap } from "lucide-react";
import { motion } from "framer-motion";
import tanImage from "@assets/generated_images/golden_tanned_skin_close_up.png";
import beautyImage from "@assets/generated_images/natural_beauty_portrait_glowing_skin.png";
import absorptionImage from "@assets/generated_images/golden_molecular_absorption_visualization.png";

const icons: Record<string, any> = {
  Sun,
  Shield,
  Zap,
};

const featureImages = [tanImage, beautyImage, absorptionImage];

export function Benefits() {
  return (
    <section className="py-24 bg-white overflow-hidden" id="benefits">
      <div className="container mx-auto px-4">
        <div className="flex flex-col gap-32"> 
          {productConfig.features.slice(1).map((feature, idx) => {
            const Icon = icons[feature.icon] || Sun;
            // featureImages has 3 images.
            // slice(1) takes index 1 and 2 from features.
            // corresponding images are at index 1 and 2.
            const imageIndex = idx + 1;
            
            // Alternating logic:
            // FeatureSpotlight (feature 0) was Text Left, Image Right.
            // So next one (idx=0 here, feature 1) should be Image Left, Text Right.
            // One after (idx=1 here, feature 2) should be Text Left, Image Right.
            
            const isImageLeft = idx % 2 === 0;

            return (
              <div key={idx} className="grid md:grid-cols-2 gap-16 items-center">
                 {/* Text Content */}
                 <motion.div 
                    initial={{ opacity: 0, x: isImageLeft ? 50 : -50 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.8 }}
                    viewport={{ once: true }}
                    className={`order-2 ${isImageLeft ? 'md:order-2' : 'md:order-1'}`}
                  >
                     <div className="mb-8">
                        <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-3 block">Premium Egenskap</span>
                        <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] leading-tight">{feature.title}</h2>
                     </div>

                     <div className="bg-[#FDFCF8] border border-stone-100 p-8 rounded-2xl shadow-lg relative overflow-hidden group hover:border-[#D4AF37]/30 transition-colors">
                        <div className="absolute top-0 right-0 w-32 h-32 bg-[#D4AF37]/5 rounded-full -mr-16 -mt-16 blur-3xl group-hover:bg-[#D4AF37]/10 transition-colors" />
                        
                        <div className="flex gap-5 items-start relative z-10">
                            <div className="shrink-0 w-12 h-12 bg-white rounded-xl flex items-center justify-center shadow-sm border border-stone-100 group-hover:scale-110 transition-transform duration-300">
                                <Icon className="w-5 h-5 text-[#D4AF37]" />
                            </div>
                            <p className="text-stone-600 text-lg font-light leading-relaxed pt-1">
                              {feature.description}
                            </p>
                        </div>
                     </div>
                 </motion.div>

                 {/* Image Content */}
                 <motion.div 
                    initial={{ opacity: 0, scale: 0.9 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.8 }}
                    viewport={{ once: true }}
                    className={`order-1 ${isImageLeft ? 'md:order-1' : 'md:order-2'} relative`}
                  >
                    <div className="aspect-[4/5] rounded-2xl overflow-hidden shadow-2xl relative">
                      <img 
                        src={featureImages[imageIndex]} 
                        alt={feature.title} 
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-700"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent" />
                    </div>
                    
                    {/* Decorative element */}
                     <div className={`absolute -bottom-10 w-64 h-64 bg-[#D4AF37]/10 rounded-full blur-3xl -z-10 ${isImageLeft ? '-left-10' : '-right-10'}`} />
                  </motion.div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
