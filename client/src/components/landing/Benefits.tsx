import { productConfig } from "@/lib/productConfig";
import { Sun, Shield, Zap, ArrowRight } from "lucide-react";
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
    <section className="bg-white overflow-hidden pb-24">
      <div className="container mx-auto px-4">
        <div className="flex flex-col"> 
          {productConfig.features.slice(1).map((feature, idx) => {
            const Icon = icons[feature.icon] || Sun;
            const imageIndex = idx + 1;
            
            // Alternating logic matches FeatureSpotlight (Text Left, Image Right)
            // So first item here should be Image Left, Text Right
            const isImageLeft = idx % 2 === 0;

            return (
              <div key={idx} className="grid md:grid-cols-2 min-h-[600px]">
                 {/* Text Content */}
                 <motion.div 
                    initial={{ opacity: 0, x: isImageLeft ? 50 : -50 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.8 }}
                    viewport={{ once: true }}
                    className={`order-2 ${isImageLeft ? 'md:order-2' : 'md:order-1'} flex flex-col justify-center p-8 md:p-20 bg-white`}
                  >
                     <div className="mb-6">
                        <span className="text-[#D4AF37] font-bold tracking-widest uppercase text-xs mb-4 block">Premium Egenskap</span>
                        <h2 className="text-3xl md:text-5xl font-serif text-[#1C1C1C] leading-tight mb-6">{feature.title}</h2>
                        <p className="text-stone-600 text-lg font-light leading-relaxed mb-8">
                          {feature.description}
                        </p>
                        
                        <div className="flex items-center gap-2 text-[#1C1C1C] font-medium group cursor-pointer w-fit">
                          <Icon className="w-5 h-5 text-[#D4AF37] mr-2" />
                          <span className="uppercase tracking-widest text-xs border-b border-[#D4AF37] pb-1 group-hover:border-[#1C1C1C] transition-colors">Les mer</span>
                          <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
                        </div>
                     </div>
                 </motion.div>

                 {/* Image Content */}
                 <motion.div 
                    initial={{ opacity: 0, scale: 0.95 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.8 }}
                    viewport={{ once: true }}
                    className={`order-1 ${isImageLeft ? 'md:order-1' : 'md:order-2'} relative h-full min-h-[400px]`}
                  >
                    <img 
                      src={featureImages[imageIndex]} 
                      alt={feature.title} 
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/5 mix-blend-multiply" />
                  </motion.div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
