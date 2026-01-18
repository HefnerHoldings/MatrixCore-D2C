import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Calendar, Eye, ChevronRight, Tag } from "lucide-react";
import { Link, useParams, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import type { Article, Category } from "@shared/schema";

export default function Kategori() {
  const { slug } = useParams<{ slug: string }>();
  const [, setLocation] = useLocation();

  const { data: category, isLoading: categoryLoading } = useQuery<Category>({
    queryKey: ["/api/categories", slug],
    queryFn: async () => {
      const res = await fetch(`/api/categories/${slug}`);
      if (!res.ok) throw new Error("Kategori ikke funnet");
      return res.json();
    },
    enabled: !!slug,
  });

  const { data: articles = [], isLoading: articlesLoading } = useQuery<Article[]>({
    queryKey: ["/api/articles/by-category", slug],
    queryFn: async () => {
      const res = await fetch(`/api/articles/by-category/${slug}`);
      return res.json();
    },
    enabled: !!slug,
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
    queryFn: async () => {
      const res = await fetch("/api/categories");
      return res.json();
    },
  });

  const formatDate = (date: string | Date | null) => {
    if (!date) return "";
    return new Date(date).toLocaleDateString("nb-NO", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  if (categoryLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="pt-32 pb-16">
          <div className="container mx-auto px-4 max-w-5xl">
            <div className="animate-pulse space-y-4">
              <div className="bg-stone-200 h-12 rounded w-1/3" />
              <div className="bg-stone-200 h-6 rounded w-1/2" />
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!category) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="pt-32 pb-16">
          <div className="container mx-auto px-4 max-w-5xl text-center">
            <h1 className="font-serif text-3xl text-stone-900 mb-4">Kategori ikke funnet</h1>
            <p className="text-stone-600 mb-8">Beklager, vi kunne ikke finne kategorien du leter etter.</p>
            <Link href="/historier">
              <Button className="bg-[#D4AF37] hover:bg-[#C4A030] text-black">
                Tilbake til bloggen
              </Button>
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={`${category.name} | Blogg - Royal Tan`}
        description={category.description || `Les artikler om ${category.name.toLowerCase()} fra Royal Tan.`}
        keywords={`${category.name.toLowerCase()}, betakaroten, royal tan, hudpleie`}
        canonicalPath={`/kategori/${category.slug}`}
      />

      <Header />

      <main>
        {/* Hero */}
        <section className="relative pt-40 pb-16 md:pt-48 md:pb-24 bg-gradient-to-b from-[#1C1C1C] to-[#2A2A2A] text-white">
          <div className="container mx-auto px-4 max-w-5xl">
            <Link href="/historier" className="inline-flex items-center gap-2 text-stone-400 hover:text-white mb-8 transition-colors">
              <ArrowLeft size={16} />
              <span className="text-sm">Tilbake til bloggen</span>
            </Link>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] font-bold tracking-widest uppercase text-xs px-4 py-2 rounded-full mb-6">
                Kategori
              </span>
              <h1 className="font-serif text-4xl md:text-5xl lg:text-6xl mb-6">
                {category.name}
              </h1>
              {category.description && (
                <p className="text-xl text-stone-300 leading-relaxed max-w-2xl">
                  {category.description}
                </p>
              )}
            </motion.div>
          </div>
        </section>

        {/* Categories */}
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
              {categories.map((cat) => (
                <Button
                  key={cat.id}
                  variant={cat.slug === slug ? "default" : "outline"}
                  size="sm"
                  className={`rounded-full text-xs ${cat.slug === slug ? "bg-[#D4AF37] hover:bg-[#C4A030] text-black" : ""}`}
                  onClick={() => setLocation(`/kategori/${cat.slug}`)}
                >
                  {cat.name}
                </Button>
              ))}
            </div>
          </div>
        </section>

        {/* Articles Grid */}
        <section className="py-16 md:py-20 bg-white">
          <div className="container mx-auto px-4 max-w-5xl">
            {articlesLoading ? (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
                {[1, 2, 3].map((i) => (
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
                <h2 className="font-serif text-2xl text-stone-900 mb-4">Ingen artikler i denne kategorien</h2>
                <p className="text-stone-600">Vi jobber med å skrive innhold. Kom tilbake snart!</p>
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
      </main>

      <Footer />
    </div>
  );
}
