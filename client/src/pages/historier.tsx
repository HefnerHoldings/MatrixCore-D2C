import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Calendar, Eye, ChevronRight, Tag } from "lucide-react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import type { Article, Category } from "@shared/schema";
import poolsideHeroImage from "@assets/generated_images/medium_shot_poolside_tanned_women.webp";
import marianneImage from "@assets/generated_images/nordic_woman_50s_radiant_tan.webp";
import leneImage from "@assets/generated_images/nordic_woman_30s_healthy_glow.webp";
import { PageContentSection } from "@/components/PageContentSection";
import { useMemo } from "react";

interface VideoReview {
  id: string;
  firstName: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  duration?: number;
  createdAt?: string;
}

export default function Historier() {
  const [, setLocation] = useLocation();
  
  const { data: articles = [], isLoading: articlesLoading } = useQuery<Article[]>({
    queryKey: ["/api/articles?status=published"],
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
  });

  const { data: videoReviews = [] } = useQuery<VideoReview[]>({
    queryKey: ["/api/video-reviews"],
  });

  const formatDate = (date: string | Date | null) => {
    if (!date) return "";
    return new Date(date).toLocaleDateString("nb-NO", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  const getCategoryName = (categoryId: string | null) => {
    if (!categoryId) return null;
    const category = categories.find((c) => c.id === categoryId);
    return category?.name;
  };

  const videoObjectSchemas = useMemo(() => {
    if (videoReviews.length === 0) return [];
    return videoReviews.map((video) => ({
      "@context": "https://schema.org",
      "@type": "VideoObject",
      "name": `${video.firstName} — Kundehistorie Royal Tan`,
      "description": `${video.firstName} deler sin erfaring med Royal Tan betakaroten-tilskudd.`,
      "thumbnailUrl": video.thumbnailUrl || "https://betakaroten.plus/og-image.png",
      "contentUrl": video.videoUrl,
      "uploadDate": video.createdAt || new Date().toISOString(),
      ...(video.duration ? { "duration": `PT${video.duration}S` } : {}),
      "publisher": {
        "@type": "Organization",
        "name": "Royal Tan by Vita Pura",
        "logo": { "@type": "ImageObject", "url": "https://betakaroten.plus/og-image.png" },
      },
      "inLanguage": "nb-NO",
    }));
  }, [videoReviews]);

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title="Blogg & Historier | Royal Tan - Betakaroten.plus"
        description="Les våre artikler om betakaroten, hudpleie, naturlig brunfarge og brukerhistorier. Tips og råd for sunn hud og naturlig glød."
        keywords="betakaroten blogg, royal tan historier, hudpleie tips, naturlig brunfarge, brukerhistorier"
        canonicalPath="/historier"
      />

      {videoObjectSchemas.map((schema, i) => (
        <script
          key={`video-schema-${i}`}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
        />
      ))}

      <Header />

      <main>
        {/* Hero */}
        <section className="relative pt-40 pb-16 md:pt-48 md:pb-24 text-white overflow-hidden">
          <div 
            className="absolute inset-0 bg-cover bg-center bg-no-repeat"
            style={{ backgroundImage: `url(${poolsideHeroImage})` }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/85 via-[#1C1C1C]/75 to-[#2A2A2A]/90" />
          <div className="container mx-auto px-4 max-w-5xl relative z-10">
            <Link href="/" className="inline-flex items-center gap-2 text-stone-400 hover:text-white mb-8 transition-colors">
              <ArrowLeft size={16} />
              <span className="text-sm">Tilbake til forsiden</span>
            </Link>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
                Blogg & Historier
              </span>
              <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl mb-6">
                Kunnskap & <span className="text-[#D4AF37]">Inspirasjon</span>
              </h1>
              <p className="text-xl text-stone-300 leading-relaxed max-w-2xl">
                Les våre artikler om betakaroten, hudpleie, naturlig brunfarge og ekte historier fra fornøyde kunder.
              </p>
            </motion.div>
          </div>
        </section>

        {/* Customer Stories */}
        <section className="py-12 bg-white border-b border-stone-200">
          <div className="container mx-auto px-4 max-w-5xl">
            <h2 className="font-serif text-2xl text-stone-900 mb-6">Kundehistorier</h2>
            <div className="grid md:grid-cols-2 gap-6">
              <div
                onClick={() => setLocation("/historier/marianne")}
                className="group cursor-pointer bg-white rounded-xl overflow-hidden border border-stone-200 hover:border-[#D4AF37]/50 transition-colors shadow-sm hover:shadow-md"
              >
                <div className="h-48 overflow-hidden">
                  <img 
                    src={marianneImage} 
                    alt="Marianne - Royal Tan kunde" 
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-6">
                  <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-3 py-1 rounded-full mb-3">
                    Kundehistorie
                  </span>
                  <h3 className="font-serif text-xl text-stone-900 group-hover:text-[#D4AF37] transition-colors mb-2">
                    Marianne (52) - "Endelig en naturlig glød"
                  </h3>
                  <p className="text-stone-600 text-sm">
                    Les hvordan Marianne opplevde synlige resultater etter bare noen uker med Royal Tan.
                  </p>
                </div>
              </div>
              <div
                onClick={() => setLocation("/historier/lene")}
                className="group cursor-pointer bg-white rounded-xl overflow-hidden border border-stone-200 hover:border-[#D4AF37]/50 transition-colors shadow-sm hover:shadow-md"
              >
                <div className="h-48 overflow-hidden">
                  <img 
                    src={leneImage} 
                    alt="Lene - Royal Tan kunde" 
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-6">
                  <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-3 py-1 rounded-full mb-3">
                    Kundehistorie
                  </span>
                  <h3 className="font-serif text-xl text-stone-900 group-hover:text-[#D4AF37] transition-colors mb-2">
                    Lene (38) - "Blek hud til naturlig brunfarge"
                  </h3>
                  <p className="text-stone-600 text-sm">
                    Lene deler sin reise fra blek hud til en naturlig, sunn glød.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Categories */}
        {categories.length > 0 && (
          <section className="py-8 bg-stone-50 border-b border-stone-200">
            <div className="container mx-auto px-4 max-w-5xl">
              <div className="flex flex-wrap gap-3 items-center">
                <span className="text-sm font-medium text-stone-500 mr-2">Kategorier:</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full text-xs"
                  onClick={() => setLocation("/historier")}
                >
                  Alle
                </Button>
                {categories.map((category) => (
                  <Button
                    key={category.id}
                    variant="outline"
                    size="sm"
                    className="rounded-full text-xs"
                    onClick={() => setLocation(`/kategori/${category.slug}`)}
                  >
                    {category.name}
                  </Button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Articles Grid */}
        <section className="py-16 md:py-20 bg-white">
          <div className="container mx-auto px-4 max-w-5xl">
            {articlesLoading ? (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="animate-pulse">
                    <div className="bg-stone-200 h-48 rounded-xl mb-4" />
                    <div className="bg-stone-200 h-4 rounded w-1/3 mb-2" />
                    <div className="bg-stone-200 h-6 rounded mb-2" />
                    <div className="bg-stone-200 h-4 rounded w-full" />
                  </div>
                ))}
              </div>
            ) : articles.length === 0 ? (
              <div className="text-center py-16">
                <h2 className="font-serif text-2xl text-stone-900 mb-4">Ingen artikler ennå</h2>
                <p className="text-stone-600">Vi jobber med å skrive spennende innhold. Kom tilbake snart!</p>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
                {articles.map((article, idx) => (
                  <motion.article
                    key={article.id}
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: idx * 0.1 }}
                    className="group cursor-pointer"
                    onClick={() => setLocation(`/artikkel/${article.slug}`)}
                  >
                    <div className="bg-gradient-to-br from-[#D4AF37]/10 to-[#D4AF37]/5 rounded-xl h-48 mb-4 flex items-center justify-center border border-stone-200 group-hover:border-[#D4AF37]/50 transition-colors">
                      <span className="font-serif text-4xl text-[#D4AF37]/40">RT</span>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center gap-3 text-xs text-stone-500">
                        {getCategoryName(article.categoryId) && (
                          <span className="flex items-center gap-1">
                            <Tag size={12} />
                            {getCategoryName(article.categoryId)}
                          </span>
                        )}
                        {article.publishedAt && (
                          <span className="flex items-center gap-1">
                            <Calendar size={12} />
                            {formatDate(article.publishedAt)}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Eye size={12} />
                          {article.views}
                        </span>
                      </div>
                      <h3 className="font-serif text-xl text-stone-900 group-hover:text-[#D4AF37] transition-colors line-clamp-2">
                        {article.title}
                      </h3>
                      {article.excerpt && (
                        <p className="text-stone-600 text-sm line-clamp-2">{article.excerpt}</p>
                      )}
                      <div className="flex items-center gap-1 text-[#D4AF37] text-sm font-medium pt-2">
                        Les mer <ChevronRight size={14} />
                      </div>
                    </div>
                  </motion.article>
                ))}
              </div>
            )}
          </div>
        </section>
        <PageContentSection path="/historier" />
      </main>

      <Footer />
    </div>
  );
}
