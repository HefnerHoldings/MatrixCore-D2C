import { productConfig } from "@/lib/productConfig";
import { Button } from "@/components/ui/button";
import { BuyModal } from "./BuyModal";
import { motion } from "framer-motion";
import { ArrowRight, Star } from "lucide-react";
// Import the generated image using the alias
import bottleImage from "@assets/generated_images/premium_beta-carotene_supplement_bottle_mockup.png";

export function Hero() {
  return (
    <section className="relative pt-32 pb-20 md:pt-48 md:pb-32 overflow-hidden">
      {/* Background Decor */}
      <div className="absolute top-0 right-0 w-1/2 h-full bg-secondary/30 -z-10 rounded-bl-[100px]" />
      <div className="absolute top-20 left-10 w-64 h-64 bg-primary/5 rounded-full blur-3xl -z-10" />

      <div className="container mx-auto px-4">
        <div className="grid md:grid-cols-2 gap-12 items-center">
          
          <motion.div 
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.8, ease: "easeOut" }}
            className="space-y-8"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary border border-primary/20">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
              </span>
              <span className="text-xs font-bold tracking-wider uppercase">Best i test 2026</span>
            </div>
            
            <h1 className="text-5xl md:text-7xl font-serif leading-[1.1] text-foreground">
              {productConfig.tagline}
            </h1>
            
            <p className="text-xl text-muted-foreground leading-relaxed max-w-lg">
              Gi huden din den beste starten på sesongen. {productConfig.productName} støtter hudens naturlige pigmentering og beskytter mot oksidativt stress.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-4 items-start pt-4">
              <BuyModal>
                <Button size="lg" className="bg-primary hover:bg-primary/90 text-white h-14 px-8 text-lg rounded-full shadow-lg hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
                  Kjøp nå - {productConfig.price},-
                  <ArrowRight className="ml-2 w-5 h-5" />
                </Button>
              </BuyModal>
              
              <Button variant="ghost" size="lg" className="h-14 px-8 text-foreground/80 hover:bg-secondary/50 rounded-full" onClick={() => document.getElementById('ingredients')?.scrollIntoView({ behavior: 'smooth' })}>
                Les ingredienser
              </Button>
            </div>
            
            <div className="flex items-center gap-4 pt-4 text-sm text-muted-foreground">
              <div className="flex -space-x-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="w-8 h-8 rounded-full border-2 border-background bg-gray-200" />
                ))}
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Star key={i} className="w-3 h-3 fill-primary text-primary" />
                  ))}
                </div>
                <span>Elsket av 1000+ kunder</span>
              </div>
            </div>
          </motion.div>
          
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="relative flex justify-center"
          >
            <div className="relative z-10 w-full max-w-md aspect-[4/5] md:aspect-square flex items-center justify-center">
               <img 
                 src={bottleImage} 
                 alt="Premium Beta Carotene Bottle" 
                 className="object-contain w-full h-full drop-shadow-2xl hover:scale-105 transition-transform duration-700"
               />
            </div>
            
            {/* Abstract blobs behind image */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[120%] h-[120%] bg-secondary/40 rounded-full blur-3xl -z-10" />
          </motion.div>

        </div>
      </div>
    </section>
  );
}
