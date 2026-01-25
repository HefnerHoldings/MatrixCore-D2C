import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { motion } from "framer-motion";
import { ArrowLeft, Calendar, Eye, Tag, Clock, Share2, ChevronDown } from "lucide-react";
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { OrderSection } from "@/components/landing/OrderSection";
import type { Article, Category } from "@shared/schema";
import { sanitizeHtml } from "@/lib/sanitize";

export default function Artikkel() {
  const { slug } = useParams<{ slug: string }>();

  const { data: article, isLoading, error } = useQuery<Article>({
    queryKey: ["/api/articles/by-slug", slug],
    queryFn: async () => {
      const res = await fetch(`/api/articles/by-slug/${slug}`);
      if (!res.ok) throw new Error("Artikkel ikke funnet");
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

  const getCategoryName = (categoryId: string | null) => {
    if (!categoryId) return null;
    const category = categories.find((c) => c.id === categoryId);
    return category?.name;
  };

  const getCategorySlug = (categoryId: string | null) => {
    if (!categoryId) return null;
    const category = categories.find((c) => c.id === categoryId);
    return category?.slug;
  };

  const estimateReadTime = (content: string) => {
    const words = content.split(/\s+/).length;
    const minutes = Math.ceil(words / 200);
    return `${minutes} min lesing`;
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="pt-32 pb-16">
          <div className="container mx-auto px-4 max-w-3xl">
            <div className="animate-pulse space-y-4">
              <div className="bg-stone-200 h-8 rounded w-1/3" />
              <div className="bg-stone-200 h-12 rounded w-2/3" />
              <div className="bg-stone-200 h-4 rounded w-full" />
              <div className="bg-stone-200 h-4 rounded w-full" />
              <div className="bg-stone-200 h-4 rounded w-3/4" />
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="pt-32 pb-16">
          <div className="container mx-auto px-4 max-w-3xl text-center">
            <h1 className="font-serif text-3xl text-stone-900 mb-4">Artikkel ikke funnet</h1>
            <p className="text-stone-600 mb-8">Beklager, vi kunne ikke finne artikkelen du leter etter.</p>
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

  const categoryName = getCategoryName(article.categoryId);
  const categorySlug = getCategorySlug(article.categoryId);

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={article.metaTitle || `${article.title} | Royal Tan`}
        description={article.metaDescription || article.excerpt || "Les vår artikkel om betakaroten og hudpleie."}
        keywords={article.keywords || "betakaroten, royal tan, hudpleie"}
        canonicalPath={`/artikkel/${article.slug}`}
      />

      <Header />

      <main>
        {/* Breadcrumbs & Header */}
        <section className="pt-32 pb-8 bg-white border-b border-stone-100">
          <div className="container mx-auto px-4 max-w-3xl">
            <nav className="flex items-center gap-2 text-sm text-stone-500 mb-6">
              <Link href="/" className="hover:text-[#D4AF37]">Hjem</Link>
              <span>/</span>
              <Link href="/historier" className="hover:text-[#D4AF37]">Blogg</Link>
              {categoryName && categorySlug && (
                <>
                  <span>/</span>
                  <Link href={`/kategori/${categorySlug}`} className="hover:text-[#D4AF37]">{categoryName}</Link>
                </>
              )}
            </nav>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <div className="flex flex-wrap items-center gap-4 text-sm text-stone-500 mb-4">
                {categoryName && (
                  <span className="inline-flex items-center gap-1 bg-[#D4AF37]/10 text-[#D4AF37] px-3 py-1 rounded-full font-medium">
                    <Tag size={14} />
                    {categoryName}
                  </span>
                )}
                {article.publishedAt && (
                  <span className="flex items-center gap-1">
                    <Calendar size={14} />
                    {formatDate(article.publishedAt)}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Clock size={14} />
                  {estimateReadTime(article.content)}
                </span>
                <span className="flex items-center gap-1">
                  <Eye size={14} />
                  {article.views} visninger
                </span>
              </div>

              <h1 className="font-serif text-3xl md:text-4xl lg:text-5xl text-stone-900 mb-6 leading-tight">
                {article.title}
              </h1>

              {article.excerpt && (
                <p className="text-xl text-stone-600 leading-relaxed">
                  {article.excerpt}
                </p>
              )}
            </motion.div>
          </div>
        </section>

        {/* Article Content */}
        <article className="py-12 bg-white">
          <div className="container mx-auto px-4 max-w-3xl">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="prose prose-lg prose-stone max-w-none
                prose-headings:font-serif prose-headings:text-stone-900
                prose-h2:text-2xl prose-h2:mt-10 prose-h2:mb-4
                prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-3
                prose-p:text-stone-700 prose-p:leading-relaxed
                prose-a:text-[#D4AF37] prose-a:no-underline hover:prose-a:underline
                prose-strong:text-stone-900
                prose-ul:my-6 prose-li:text-stone-700
                prose-blockquote:border-l-[#D4AF37] prose-blockquote:text-stone-600 prose-blockquote:italic"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(article.content.replace(/\n/g, "<br />")) }}
            />

            {/* Share buttons */}
            <div className="mt-12 pt-8 border-t border-stone-200">
              <div className="flex items-center gap-4">
                <span className="text-sm font-medium text-stone-600">Del denne artikkelen:</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    if (navigator.share) {
                      navigator.share({
                        title: article.title,
                        url: window.location.href,
                      });
                    }
                  }}
                >
                  <Share2 size={14} className="mr-2" />
                  Del
                </Button>
              </div>
            </div>
          </div>
        </article>

        {/* Dynamic CTA Section */}
        <section className="bg-stone-50 py-20">
          <div className="container mx-auto px-4 text-center">
            <p className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mb-4">
              Over 50 000 nordmenn har allerede valgt Royal Tan
            </p>
            <h2 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mb-6">
              {article.ctaHeadline || "Klar for naturlig glød?"}
            </h2>
            <p className="text-stone-600 mb-4 max-w-xl mx-auto">
              {article.ctaSubheadline || "Prøv Royal Tan og få 40% velkomstrabatt på din første bestilling."}
            </p>
            <p className="text-stone-500 max-w-xl mx-auto mb-6">
              {article.ctaCallToAction || "Fyll inn mobilnummeret ditt under for å bestille"}
            </p>
            <ChevronDown size={32} className="mx-auto text-[#D4AF37] animate-bounce" />
          </div>
        </section>

        {/* Order Section */}
        <OrderSection />
      </main>

      <Footer />
    </div>
  );
}
