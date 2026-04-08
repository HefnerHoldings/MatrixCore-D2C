import { productConfig } from "@/lib/productConfig";
import { Star, Quote } from "lucide-react";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { Card, CardContent } from "@/components/ui/card";
import waterBg from "@assets/generated_images/dark_moody_ocean_water_with_gold_ripples.webp";

export function Reviews() {
  return (
    <section className="py-24 relative overflow-hidden border-t border-primary/10">
      {/* Background Image */}
      <div 
        className="absolute inset-0 z-0 opacity-40"
        style={{
            backgroundImage: `url(${waterBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }}
      />
      <div className="absolute inset-0 bg-background/80 z-0" />

      <div className="container mx-auto px-4 max-w-7xl relative z-10">
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-5xl font-serif text-foreground mb-6">Det sier ekspertene</h2>
          <div className="flex items-center justify-center gap-2">
            <div className="flex">
              {[1, 2, 3, 4, 5].map((i) => (
                <Star key={i} className="w-6 h-6 fill-primary text-primary" />
              ))}
            </div>
            <span className="ml-3 text-lg text-primary font-bold">4.9 / 5.0</span>
          </div>
        </div>

        <div className="max-w-5xl mx-auto">
          <Carousel opts={{ align: "start", loop: true }} className="w-full">
            <CarouselContent className="-ml-4">
              {productConfig.reviews.map((review, idx) => (
                <CarouselItem key={idx} className="pl-4 md:basis-1/2 lg:basis-1/3">
                  <Card className="h-full border-primary/20 bg-black/60 backdrop-blur-md shadow-lg hover:shadow-[0_0_30px_rgba(184,134,11,0.15)] transition-all duration-300 hover:-translate-y-1">
                    <CardContent className="p-8 flex flex-col h-full relative">
                      <Quote className="absolute top-6 right-6 text-primary/20 w-12 h-12" />
                      <div className="flex gap-1 mb-6">
                        {[...Array(review.rating)].map((_, i) => (
                          <Star key={i} className="w-4 h-4 fill-primary text-primary" />
                        ))}
                      </div>
                      <p className="text-foreground/90 italic mb-8 flex-grow text-lg leading-relaxed">"{review.text}"</p>
                      <div className="mt-auto border-t border-primary/10 pt-4">
                        <p className="font-serif font-bold text-primary tracking-wide">{review.name}</p>
                        <p className="text-xs text-muted-foreground uppercase tracking-widest mt-1">Verifisert Omtale</p>
                      </div>
                    </CardContent>
                  </Card>
                </CarouselItem>
              ))}
            </CarouselContent>
            <div className="hidden md:block">
              <CarouselPrevious className="-left-16 border-primary/20 bg-background/50 hover:bg-primary hover:text-black hover:border-primary text-primary w-12 h-12" />
              <CarouselNext className="-right-16 border-primary/20 bg-background/50 hover:bg-primary hover:text-black hover:border-primary text-primary w-12 h-12" />
            </div>
          </Carousel>
        </div>
      </div>
    </section>
  );
}
