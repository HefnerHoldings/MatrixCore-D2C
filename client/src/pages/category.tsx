import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Calendar, ArrowRight, Tag, ChevronRight, Folder } from "lucide-react";
import { Link } from "wouter";

interface Article {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  publishedAt: string | null;
  views: number;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  sortOrder: number | null;
  showInNav: boolean | null;
}

export default function CategoryPage() {
  const [, params] = useRoute("/:slug");
  const slug = params?.slug;

  const { data: category, isLoading: categoryLoading } = useQuery<Category>({
    queryKey: ["category", slug],
    queryFn: async () => {
      const res = await fetch(`/api/categories/${slug}`);
      if (!res.ok) throw new Error("Kategori ikke funnet");
      return res.json();
    },
    enabled: !!slug,
  });

  const { data: articles, isLoading: articlesLoading } = useQuery<Article[]>({
    queryKey: ["articles-by-category", slug],
    queryFn: async () => {
      const res = await fetch(`/api/articles/by-category/${slug}`);
      return res.json();
    },
    enabled: !!slug,
  });

  const { data: childCategories } = useQuery<Category[]>({
    queryKey: ["child-categories", category?.id],
    queryFn: async () => {
      const res = await fetch(`/api/categories/${category!.id}/children`);
      return res.json();
    },
    enabled: !!category?.id,
  });

  const { data: parentCategory } = useQuery<Category | null>({
    queryKey: ["parent-category", category?.parentId],
    queryFn: async () => {
      const res = await fetch(`/api/categories/by-id/${category!.parentId}`);
      if (!res.ok) return null; // Return null instead of throwing
      return res.json();
    },
    enabled: !!category?.parentId,
  });

  if (categoryLoading) {
    return (
      <div className="min-h-screen bg-white">
        <Header />
        <div className="pt-32 pb-20 text-center">
          <div className="animate-pulse">
            <div className="h-8 bg-stone-200 rounded w-1/3 mx-auto mb-4"></div>
          </div>
        </div>
      </div>
    );
  }

  if (!category) {
    return (
      <div className="min-h-screen bg-white">
        <Header />
        <div className="pt-32 pb-20 text-center">
          <h1 className="text-3xl font-serif text-[#1C1C1C] mb-4">Kategori ikke funnet</h1>
          <Link href="/" className="text-[#D4AF37] hover:underline">
            Tilbake til forsiden
          </Link>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white font-sans">
      <SEOHead 
        title={`${category.name} - Artikler om ${category.name.toLowerCase()}`}
        description={category.description || `Les våre artikler om ${category.name.toLowerCase()}. Lær mer om betakaroten, hudpleie og naturlig skjønnhet.`}
        keywords={`${category.name.toLowerCase()}, betakaroten, Royal Tan, artikler`}
        canonicalPath={`/${category.slug}`}
      />
      <Header />
      
      <main className="pt-32 pb-20">
        <div className="container mx-auto px-4 max-w-5xl">
          {/* Breadcrumb for subcategories */}
          {parentCategory && (
            <nav className="flex items-center gap-2 text-sm text-stone-500 mb-6" data-testid="nav-breadcrumb">
              <Link href="/historier" className="hover:text-[#D4AF37]" data-testid="link-breadcrumb-stories">
                Historier
              </Link>
              <ChevronRight size={14} />
              <Link href={`/${parentCategory.slug}`} className="hover:text-[#D4AF37]" data-testid="link-breadcrumb-parent">
                {parentCategory.name}
              </Link>
              <ChevronRight size={14} />
              <span className="text-[#1C1C1C] font-medium" data-testid="text-breadcrumb-current">{category.name}</span>
            </nav>
          )}

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center mb-16"
          >
            <div className="inline-flex items-center gap-2 bg-[#D4AF37]/10 text-[#D4AF37] px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-widest mb-6">
              <Tag size={12} />
              <span>{parentCategory ? "Underkategori" : "Kategori"}</span>
            </div>
            
            <h1 
              className="text-4xl md:text-5xl font-serif text-[#1C1C1C] mb-4"
              data-testid="text-category-title"
            >
              {category.name}
            </h1>

            {category.description && (
              <p className="text-lg text-stone-500 max-w-2xl mx-auto">
                {category.description}
              </p>
            )}
          </motion.div>

          {/* Subcategories */}
          {childCategories && childCategories.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-12"
            >
              <h2 className="text-lg font-medium text-[#1C1C1C] mb-4 flex items-center gap-2">
                <Folder size={18} className="text-[#D4AF37]" />
                Underkategorier
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {childCategories.map((child) => (
                  <Link
                    key={child.id}
                    href={`/${child.slug}`}
                    className="group bg-stone-50 hover:bg-[#D4AF37]/10 border border-stone-100 hover:border-[#D4AF37]/30 rounded-xl p-4 text-center transition-all"
                    data-testid={`link-subcategory-${child.slug}`}
                  >
                    <h3 className="font-medium text-[#1C1C1C] group-hover:text-[#D4AF37] transition-colors">
                      {child.name}
                    </h3>
                    {child.description && (
                      <p className="text-xs text-stone-500 mt-1 line-clamp-2">
                        {child.description}
                      </p>
                    )}
                  </Link>
                ))}
              </div>
            </motion.div>
          )}

          {articlesLoading ? (
            <div className="grid md:grid-cols-2 gap-8">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="animate-pulse">
                  <div className="h-48 bg-stone-200 rounded-xl mb-4"></div>
                  <div className="h-6 bg-stone-200 rounded w-3/4 mb-2"></div>
                  <div className="h-4 bg-stone-200 rounded w-full"></div>
                </div>
              ))}
            </div>
          ) : articles && articles.length > 0 ? (
            <div className="grid md:grid-cols-2 gap-8">
              {articles.map((article, index) => (
                <motion.div
                  key={article.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                >
                  <Link 
                    href={`/${article.slug}`}
                    className="group block bg-stone-50 rounded-2xl p-6 hover:shadow-lg transition-all duration-300 border border-stone-100 hover:border-[#D4AF37]/30"
                    data-testid={`link-article-${article.slug}`}
                  >
                    <h2 className="text-xl font-serif text-[#1C1C1C] mb-3 group-hover:text-[#D4AF37] transition-colors">
                      {article.title}
                    </h2>
                    
                    {article.excerpt && (
                      <p className="text-stone-600 mb-4 line-clamp-2">
                        {article.excerpt}
                      </p>
                    )}

                    <div className="flex items-center justify-between">
                      {article.publishedAt && (
                        <div className="flex items-center gap-2 text-sm text-stone-500">
                          <Calendar size={14} />
                          <span>
                            {new Date(article.publishedAt).toLocaleDateString("nb-NO", {
                              day: "numeric",
                              month: "short",
                              year: "numeric"
                            })}
                          </span>
                        </div>
                      )}
                      
                      <span className="flex items-center gap-1 text-[#D4AF37] text-sm font-medium group-hover:gap-2 transition-all">
                        Les mer <ArrowRight size={14} />
                      </span>
                    </div>
                  </Link>
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="text-center py-16">
              <p className="text-stone-500">Ingen artikler i denne kategorien ennå.</p>
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}
