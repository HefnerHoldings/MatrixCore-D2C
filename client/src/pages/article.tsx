import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Calendar, Clock, Eye, ChevronRight, Home } from "lucide-react";
import { Link } from "wouter";
import { sanitizeHtml } from "@/lib/sanitize";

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
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

export default function ArticlePage() {
  const [, params] = useRoute("/:slug");
  const slug = params?.slug;

  const { data: article, isLoading, error } = useQuery<Article>({
    queryKey: ["article", slug],
    queryFn: async () => {
      const res = await fetch(`/api/articles/by-slug/${slug}`);
      if (!res.ok) throw new Error("Artikkel ikke funnet");
      return res.json();
    },
    enabled: !!slug,
  });

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: async () => {
      const res = await fetch("/api/categories");
      return res.json();
    },
  });

  const category = categories?.find(c => c.id === article?.categoryId);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white">
        <Header />
        <div className="pt-32 pb-20 text-center">
          <div className="animate-pulse">
            <div className="h-8 bg-stone-200 w-1/3 mx-auto mb-4"></div>
            <div className="h-4 bg-stone-200 w-2/3 mx-auto"></div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="min-h-screen bg-white">
        <Header />
        <div className="pt-32 pb-20 text-center">
          <h1 className="text-3xl font-serif !text-[#1C1C1C] mb-4">Artikkel ikke funnet</h1>
          <p className="text-stone-500 mb-8">Beklager, vi kunne ikke finne artikkelen du leter etter.</p>
          <Link href="/" className="text-[#D4AF37] hover:underline">
            Tilbake til forsiden
          </Link>
        </div>
        <Footer />
      </div>
    );
  }

  const publishedDate = article.publishedAt 
    ? new Date(article.publishedAt).toLocaleDateString("nb-NO", { 
        year: "numeric", 
        month: "long", 
        day: "numeric" 
      })
    : null;

  const readTime = Math.ceil(article.content.split(/\s+/).length / 200);

  return (
    <div className="min-h-screen bg-white font-sans">
      <SEOHead 
        title={article.metaTitle || article.title}
        description={article.metaDescription || article.excerpt || ""}
        keywords={article.keywords || "betakaroten, Royal Tan"}
        canonicalPath={`/${article.slug}`}
        ogType="article"
        articlePublishedTime={article.publishedAt || undefined}
      />
      <Header />
      
      <main className="pt-32 pb-20">
        <article className="container mx-auto px-4 max-w-2xl">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <nav 
              aria-label="Breadcrumb" 
              className="mb-10"
              data-testid="nav-breadcrumb"
            >
              <ol className="flex items-center gap-1.5 text-sm text-stone-400">
                <li>
                  <Link 
                    href="/" 
                    className="inline-flex items-center gap-1 hover:text-stone-700 transition-colors"
                    data-testid="link-breadcrumb-home"
                  >
                    <Home size={13} />
                    Hjem
                  </Link>
                </li>
                <li className="flex items-center">
                  <ChevronRight size={13} />
                </li>
                {category ? (
                  <>
                    <li>
                      <Link 
                        href={`/${category.slug}`}
                        className="hover:text-stone-700 transition-colors"
                        data-testid={`link-breadcrumb-category-${category.slug}`}
                      >
                        {category.name}
                      </Link>
                    </li>
                    <li className="flex items-center">
                      <ChevronRight size={13} />
                    </li>
                  </>
                ) : null}
                <li className="text-stone-600 truncate max-w-[200px]" aria-current="page">
                  {article.title}
                </li>
              </ol>
            </nav>

            {category && (
              <span className="inline-block text-xs font-semibold uppercase tracking-widest text-[#D4AF37] mb-4">
                {category.name}
              </span>
            )}

            <h1 
              className="text-3xl md:text-4xl font-serif !text-[#1C1C1C] leading-snug mb-5"
              data-testid="text-article-title"
            >
              {article.title}
            </h1>

            <div className="flex items-center gap-5 text-sm text-stone-400 mb-10">
              {publishedDate && (
                <span className="flex items-center gap-1.5" data-testid="text-publish-date">
                  <Calendar size={14} />
                  {publishedDate}
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <Clock size={14} />
                {readTime} min lesing
              </span>
              <span className="flex items-center gap-1.5" data-testid="text-view-count">
                <Eye size={14} />
                {article.views} visninger
              </span>
            </div>

            {article.excerpt && (
              <p className="text-lg text-stone-500 leading-relaxed mb-10 border-l-2 border-[#D4AF37] pl-5">
                {article.excerpt}
              </p>
            )}

            <hr className="border-stone-200 mb-10" />

            <div 
              className="article-body"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(article.content) }}
              data-testid="content-article-body"
            />
          </motion.div>
        </article>
      </main>

      <Footer />
    </div>
  );
}
