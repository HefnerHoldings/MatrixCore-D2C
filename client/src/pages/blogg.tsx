import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar, Clock, Eye, ArrowRight, Loader2 } from "lucide-react";
import { Link } from "wouter";

interface Article {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  categoryId: string | null;
  status: string;
  publishedAt: string | null;
  views: number;
  featuredImageUrl: string | null;
  featuredImageAlt: string | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return null;
  return new Date(dateStr).toLocaleDateString("nb-NO", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function readTime(content: string) {
  return Math.ceil(content.split(/\s+/).length / 200);
}

const fadeUp = {
  hidden: { opacity: 0, y: 30 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.5, ease: "easeOut" as const },
  }),
};

export default function BlogPage() {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(12);

  const { data: allArticles = [], isLoading: articlesLoading, error: articlesError } = useQuery<Article[]>({
    queryKey: ["/api/articles", { status: "published", limit: 200 }],
    queryFn: async () => {
      const res = await fetch("/api/articles?status=published&limit=200");
      if (!res.ok) throw new Error("Failed to fetch articles");
      return res.json();
    },
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
  });

  const sortedArticles = [...allArticles].sort(
    (a, b) =>
      new Date(b.publishedAt || 0).getTime() - new Date(a.publishedAt || 0).getTime()
  );

  const filteredArticles = selectedCategory
    ? sortedArticles.filter((a) => a.categoryId === selectedCategory)
    : sortedArticles;

  const featuredArticle = sortedArticles[0];
  const gridArticles = filteredArticles.filter((a) => a.id !== featuredArticle?.id);
  const visibleArticles = gridArticles.slice(0, visibleCount);
  const hasMore = visibleCount < gridArticles.length;

  const getCategoryName = (categoryId: string | null) => {
    if (!categoryId) return null;
    return categories.find((c) => c.id === categoryId)?.name || null;
  };

  const getCategorySlug = (categoryId: string | null) => {
    if (!categoryId) return null;
    return categories.find((c) => c.id === categoryId)?.slug || null;
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] font-sans">
      <SEOHead
        title="Blogg – Artikler om hud, skjønnhet og betakaroten"
        description="Les våre artikler om betakaroten, hudpleie, skjønnhetstips og naturlig glød. Ekspertråd fra Royal Tan."
        canonicalPath="/blogg"
      />
      <Header />

      <main className="pt-32 pb-20">
        {articlesLoading ? (
          <div className="flex items-center justify-center py-40" data-testid="loading-articles">
            <Loader2 className="w-8 h-8 text-[#D4AF37] animate-spin" />
          </div>
        ) : articlesError ? (
          <div className="flex flex-col items-center justify-center py-40 text-center" data-testid="error-articles">
            <p className="text-gray-400 text-lg mb-2">Kunne ikke laste artikler</p>
            <p className="text-gray-500 text-sm">Prøv å laste siden på nytt.</p>
          </div>
        ) : (
          <>
            {featuredArticle && (
              <section className="container mx-auto px-4 max-w-7xl mb-16" data-testid="section-featured">
                <motion.div
                  initial={{ opacity: 0, y: 40 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.7 }}
                >
                  <Link href={`/${featuredArticle.slug}`}>
                    <div className="group relative rounded-2xl overflow-hidden cursor-pointer bg-[#141414] border border-white/5 hover:border-[#D4AF37]/30 transition-all duration-500" data-testid={`card-featured-${featuredArticle.id}`}>
                      <div className="grid md:grid-cols-2 gap-0">
                        <div className="relative aspect-[16/10] md:aspect-auto overflow-hidden">
                          {featuredArticle.featuredImageUrl ? (
                            <img
                              src={featuredArticle.featuredImageUrl}
                              alt={featuredArticle.featuredImageAlt || featuredArticle.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                              loading="eager"
                            />
                          ) : (
                            <div className="w-full h-full min-h-[300px] bg-gradient-to-br from-[#D4AF37]/20 to-[#0a0a0a] flex items-center justify-center">
                              <span className="text-[#D4AF37]/30 text-6xl font-serif">RT</span>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent md:hidden" />
                        </div>
                        <div className="p-8 md:p-12 flex flex-col justify-center">
                          <Badge className="w-fit mb-4 bg-[#D4AF37]/10 text-[#D4AF37] border-[#D4AF37]/20 hover:bg-[#D4AF37]/20 uppercase tracking-widest text-[10px]">
                            {getCategoryName(featuredArticle.categoryId) || "Nyeste"}
                          </Badge>
                          <h2 className="text-2xl md:text-3xl lg:text-4xl font-serif text-white leading-tight mb-4 group-hover:text-[#D4AF37] transition-colors duration-300" data-testid="text-featured-title">
                            {featuredArticle.title}
                          </h2>
                          {featuredArticle.excerpt && (
                            <p className="text-gray-400 leading-relaxed mb-6 line-clamp-3 text-sm md:text-base">
                              {featuredArticle.excerpt}
                            </p>
                          )}
                          <div className="flex items-center gap-5 text-xs text-gray-500">
                            {featuredArticle.publishedAt && (
                              <span className="flex items-center gap-1.5">
                                <Calendar size={13} />
                                {formatDate(featuredArticle.publishedAt)}
                              </span>
                            )}
                            <span className="flex items-center gap-1.5">
                              <Clock size={13} />
                              {readTime(featuredArticle.content)} min lesetid
                            </span>
                          </div>
                          <div className="mt-6 flex items-center gap-2 text-[#D4AF37] text-sm font-medium group-hover:gap-3 transition-all">
                            Les artikkelen <ArrowRight size={16} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              </section>
            )}

            <section className="container mx-auto px-4 max-w-7xl mb-12" data-testid="section-categories">
              <div className="flex items-center gap-3 overflow-x-auto pb-2 scrollbar-hide">
                <button
                  onClick={() => setSelectedCategory(null)}
                  className={`shrink-0 px-5 py-2 rounded-full text-sm font-medium transition-all duration-300 ${
                    selectedCategory === null
                      ? "bg-[#D4AF37] text-black"
                      : "bg-white/5 text-gray-400 hover:bg-white/10 hover:text-white border border-white/10"
                  }`}
                  data-testid="button-category-all"
                >
                  Alle
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() =>
                      setSelectedCategory(selectedCategory === cat.id ? null : cat.id)
                    }
                    className={`shrink-0 px-5 py-2 rounded-full text-sm font-medium transition-all duration-300 ${
                      selectedCategory === cat.id
                        ? "bg-[#D4AF37] text-black"
                        : "bg-white/5 text-gray-400 hover:bg-white/10 hover:text-white border border-white/10"
                    }`}
                    data-testid={`button-category-${cat.slug}`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </section>

            <section className="container mx-auto px-4 max-w-7xl" data-testid="section-articles-grid">
              {visibleArticles.length === 0 ? (
                <div className="text-center py-20 text-gray-500" data-testid="text-no-articles">
                  <p className="text-lg">Ingen artikler funnet i denne kategorien.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8">
                  {visibleArticles.map((article, i) => (
                    <motion.div
                      key={article.id}
                      custom={i}
                      initial="hidden"
                      whileInView="visible"
                      viewport={{ once: true, margin: "-50px" }}
                      variants={fadeUp}
                    >
                      <Link href={`/${article.slug}`}>
                        <div
                          className="group bg-[#141414] rounded-xl overflow-hidden border border-white/5 hover:border-[#D4AF37]/20 transition-all duration-500 cursor-pointer h-full flex flex-col"
                          data-testid={`card-article-${article.id}`}
                        >
                          <div className="relative aspect-[16/10] overflow-hidden">
                            {article.featuredImageUrl ? (
                              <img
                                src={article.featuredImageUrl}
                                alt={article.featuredImageAlt || article.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                                loading="lazy"
                              />
                            ) : (
                              <div className="w-full h-full bg-gradient-to-br from-[#D4AF37]/10 to-[#0a0a0a] flex items-center justify-center">
                                <span className="text-[#D4AF37]/20 text-4xl font-serif">
                                  RT
                                </span>
                              </div>
                            )}
                            {getCategoryName(article.categoryId) && (
                              <Badge className="absolute top-3 left-3 bg-black/70 backdrop-blur-sm text-[#D4AF37] border-0 text-[10px] uppercase tracking-wider">
                                {getCategoryName(article.categoryId)}
                              </Badge>
                            )}
                          </div>
                          <div className="p-5 flex flex-col flex-1">
                            <h3
                              className="text-white font-serif text-lg leading-snug mb-2 group-hover:text-[#D4AF37] transition-colors duration-300 line-clamp-2"
                              data-testid={`text-title-${article.id}`}
                            >
                              {article.title}
                            </h3>
                            {article.excerpt && (
                              <p className="text-gray-500 text-sm leading-relaxed mb-4 line-clamp-2 flex-1">
                                {article.excerpt}
                              </p>
                            )}
                            <div className="flex items-center justify-between text-xs text-gray-600 mt-auto pt-3 border-t border-white/5">
                              <div className="flex items-center gap-4">
                                {article.publishedAt && (
                                  <span className="flex items-center gap-1">
                                    <Calendar size={12} />
                                    {formatDate(article.publishedAt)}
                                  </span>
                                )}
                                <span className="flex items-center gap-1">
                                  <Clock size={12} />
                                  {readTime(article.content)} min
                                </span>
                              </div>
                              <span className="flex items-center gap-1" data-testid={`text-views-${article.id}`}>
                                <Eye size={12} />
                                {article.views}
                              </span>
                            </div>
                          </div>
                        </div>
                      </Link>
                    </motion.div>
                  ))}
                </div>
              )}

              {hasMore && (
                <div className="flex justify-center mt-12">
                  <Button
                    onClick={() => setVisibleCount((prev) => prev + 12)}
                    variant="outline"
                    className="rounded-full px-8 py-3 border-[#D4AF37]/30 text-[#D4AF37] hover:bg-[#D4AF37]/10 hover:border-[#D4AF37] transition-all duration-300"
                    data-testid="button-load-more"
                  >
                    Last inn flere artikler
                  </Button>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
