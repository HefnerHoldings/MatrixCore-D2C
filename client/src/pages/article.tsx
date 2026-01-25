import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Calendar, Clock, Eye, ChevronRight, Tag, Home } from "lucide-react";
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
            <div className="h-8 bg-stone-200 rounded w-1/3 mx-auto mb-4"></div>
            <div className="h-4 bg-stone-200 rounded w-2/3 mx-auto"></div>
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
          <h1 className="text-3xl font-serif text-[#1C1C1C] mb-4">Artikkel ikke funnet</h1>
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
        <article className="container mx-auto px-4 max-w-3xl">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <nav 
              aria-label="Breadcrumb" 
              className="mb-8"
              data-testid="nav-breadcrumb"
            >
              <ol className="flex items-center gap-2 text-sm text-stone-500">
                <li>
                  <Link 
                    href="/" 
                    className="inline-flex items-center gap-1 hover:text-[#D4AF37] transition-colors"
                    data-testid="link-breadcrumb-home"
                  >
                    <Home size={14} />
                    Hjem
                  </Link>
                </li>
                <li className="flex items-center">
                  <ChevronRight size={14} className="text-stone-400" />
                </li>
                {category ? (
                  <>
                    <li>
                      <Link 
                        href={`/${category.slug}`}
                        className="hover:text-[#D4AF37] transition-colors"
                        data-testid={`link-breadcrumb-category-${category.slug}`}
                      >
                        {category.name}
                      </Link>
                    </li>
                    <li className="flex items-center">
                      <ChevronRight size={14} className="text-stone-400" />
                    </li>
                  </>
                ) : null}
                <li className="text-[#1C1C1C] font-medium truncate max-w-xs" aria-current="page">
                  {article.title}
                </li>
              </ol>
            </nav>

            {category && (
              <Link 
                href={`/${category.slug}`}
                className="inline-flex items-center gap-2 bg-[#D4AF37]/10 text-[#D4AF37] px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-4 hover:bg-[#D4AF37]/20 transition-colors"
                data-testid={`link-category-${category.slug}`}
              >
                <Tag size={12} />
                {category.name}
              </Link>
            )}

            <h1 
              className="text-3xl md:text-4xl lg:text-5xl font-serif text-[#1C1C1C] mb-6 leading-tight"
              data-testid="text-article-title"
            >
              {article.title}
            </h1>

            <div className="flex flex-wrap items-center gap-4 text-sm text-stone-500 mb-8 pb-8 border-b border-stone-200">
              {publishedDate && (
                <div className="flex items-center gap-2">
                  <Calendar size={14} />
                  <span data-testid="text-publish-date">{publishedDate}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Clock size={14} />
                <span>{readTime} min lesing</span>
              </div>
              <div className="flex items-center gap-2">
                <Eye size={14} />
                <span data-testid="text-view-count">{article.views} visninger</span>
              </div>
            </div>

            {article.excerpt && (
              <p className="text-xl text-stone-600 font-medium leading-relaxed mb-8">
                {article.excerpt}
              </p>
            )}

            <div 
              className="prose prose-lg prose-stone max-w-none
                prose-headings:font-serif prose-headings:text-[#1C1C1C]
                prose-h2:text-2xl prose-h2:mt-12 prose-h2:mb-4
                prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-3
                prose-p:text-stone-700 prose-p:leading-relaxed
                prose-a:text-[#D4AF37] prose-a:no-underline hover:prose-a:underline
                prose-strong:text-[#1C1C1C]
                prose-ul:my-6 prose-li:my-2
                prose-img:rounded-xl prose-img:shadow-lg"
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
