import { productConfig } from "@/lib/productConfig";
import { Star } from "lucide-react";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { Card, CardContent } from "@/components/ui/card";

export function Reviews() {
  return (
    <section className="py-20 bg-background border-t border-border/40">
      <div className="container mx-auto px-4">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-serif text-foreground mb-4">Hva sier kundene?</h2>
          <div className="flex items-center justify-center gap-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <Star key={i} className="w-5 h-5 fill-primary text-primary" />
            ))}
            <span className="ml-2 text-muted-foreground font-medium">4.8 / 5.0</span>
          </div>
        </div>

        <div className="max-w-4xl mx-auto">
          <Carousel opts={{ align: "start", loop: true }} className="w-full">
            <CarouselContent className="-ml-4">
              {productConfig.reviews.map((review, idx) => (
                <CarouselItem key={idx} className="pl-4 md:basis-1/2 lg:basis-1/3">
                  <Card className="h-full border-border/50 shadow-sm bg-card hover:border-primary/20 transition-colors">
                    <CardContent className="p-6 flex flex-col h-full">
                      <div className="flex gap-0.5 mb-4">
                        {[...Array(review.rating)].map((_, i) => (
                          <Star key={i} className="w-4 h-4 fill-primary text-primary" />
                        ))}
                      </div>
                      <p className="text-foreground/80 italic mb-6 flex-grow">"{review.text}"</p>
                      <div className="mt-auto">
                        <p className="font-serif font-medium text-foreground">{review.name}</p>
                        <p className="text-xs text-muted-foreground uppercase tracking-wider">Verifisert kjøper</p>
                      </div>
                    </CardContent>
                  </Card>
                </CarouselItem>
              ))}
            </CarouselContent>
            <div className="hidden md:block">
              <CarouselPrevious className="-left-12 border-primary/20 hover:bg-primary/5 hover:text-primary" />
              <CarouselNext className="-right-12 border-primary/20 hover:bg-primary/5 hover:text-primary" />
            </div>
          </Carousel>
        </div>
      </div>
    </section>
  );
}
