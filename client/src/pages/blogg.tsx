import { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { ArrowRight, Loader2, Pencil } from "lucide-react";
import { Link } from "wouter";
import blogHeroV1 from "@assets/generated_videos/blog_hero_golden_skin.mp4";
import blogHeroV2 from "@assets/generated_videos/blog_hero_skincare_ritual.mp4";
import blogHeroV3 from "@assets/generated_videos/blog_hero_golden_hour_beach.mp4";
import blogHeroV4 from "@assets/generated_videos/blog_hero_natural_ingredients.mp4";
import blogHeroV5 from "@assets/generated_videos/blog_hero_confident_glow.mp4";

const blogHeroVideos = [blogHeroV1, blogHeroV2, blogHeroV3, blogHeroV4, blogHeroV5];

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
  const plainText = content.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return Math.ceil(plainText.split(/\s+/).length / 200);
}

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, duration: 0.4, ease: "easeOut" as const },
  }),
};

export default function BlogPage() {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(12);
  const [activeLayer, setActiveLayer] = useState<0 | 1>(0);
  const heroIdxRef = useRef(0);
  const videoLayerA = useRef<HTMLVideoElement>(null);
  const videoLayerB = useRef<HTMLVideoElement>(null);
  const transitioningRef = useRef(false);

  useEffect(() => {
    const layerA = videoLayerA.current;
    const layerB = videoLayerB.current;
    if (!layerA || !layerB) return;

    layerA.src = blogHeroVideos[0];
    layerB.src = blogHeroVideos[1];
    layerA.load();
    layerB.load();

    const tryPlay = (video: HTMLVideoElement) => {
      video.play().catch(() => {
        const onCanPlay = () => {
          video.play().catch(() => {});
          video.removeEventListener("canplay", onCanPlay);
        };
        video.addEventListener("canplay", onCanPlay);
      });
    };
    tryPlay(layerA);

    const crossfade = (currentVideo: HTMLVideoElement, nextVideo: HTMLVideoElement, nextLayer: 0 | 1) => {
      if (transitioningRef.current) return;
      if (!currentVideo.duration || currentVideo.duration - currentVideo.currentTime > 1.2) return;
      transitioningRef.current = true;

      nextVideo.currentTime = 0;
      nextVideo.play().catch(() => {});
      setActiveLayer(nextLayer);

      setTimeout(() => {
        const nextIdx = (heroIdxRef.current + 2) % blogHeroVideos.length;
        currentVideo.src = blogHeroVideos[nextIdx];
        currentVideo.load();
        heroIdxRef.current = (heroIdxRef.current + 1) % blogHeroVideos.length;
        transitioningRef.current = false;
      }, 1500);
    };

    const onTimeA = () => crossfade(layerA, layerB, 1);
    const onTimeB = () => crossfade(layerB, layerA, 0);

    layerA.addEventListener("timeupdate", onTimeA);
    layerB.addEventListener("timeupdate", onTimeB);
    return () => {
      layerA.removeEventListener("timeupdate", onTimeA);
      layerB.removeEventListener("timeupdate", onTimeB);
    };
  }, []);

  const { data: adminSession } = useQuery<{ authenticated: boolean }>({
    queryKey: ["/api/admin/session"],
    retry: false,
  });

  const { data: allArticles = [], isLoading: articlesLoading, error: articlesError } = useQuery<Article[]>({
    queryKey: ["/api/articles", { status: "published", limit: 200 }],
    queryFn: async () => {
      const res = await fetch("/api/articles?status=published&limit=200");
      if (!res.ok) throw new Error("Failed to fetch articles");
      return res.json();
    },
    retry: 2,
    staleTime: 5 * 60 * 1000,
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
    queryFn: async () => {
      const res = await fetch("/api/categories");
      if (!res.ok) throw new Error("Failed to fetch categories");
      return res.json();
    },
    retry: 2,
    staleTime: 5 * 60 * 1000,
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

  return (
    <div className="min-h-screen bg-[#FAFAF8] font-sans">
      <SEOHead
        title="Magasin – Artikler om hud, skjønnhet og betakaroten"
        description="Les våre artikler om betakaroten, hudpleie, skjønnhetstips og naturlig glød. Ekspertråd fra Royal Tan."
        canonicalPath="/blogg"
        jsonLd={[
          {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "name": "Royal Tan Magasin",
            "description": "Artikler om betakaroten, hudpleie, skjønnhetstips og naturlig glød",
            "url": "https://betakaroten.plus/blogg",
            "inLanguage": "nb-NO",
            "publisher": { "@type": "Organization", "name": "Royal Tan" }
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
              { "@type": "ListItem", "position": 1, "name": "Hjem", "item": "https://betakaroten.plus/" },
              { "@type": "ListItem", "position": 2, "name": "Magasin", "item": "https://betakaroten.plus/blogg" }
            ]
          }
        ]}
      />
      <Header />

      <main className="pt-28 pb-24">
        <section className="relative -mt-28 mb-12 overflow-hidden" data-testid="section-header">
              <div className="absolute inset-0">
                <video
                  ref={videoLayerA}
                  muted
                  autoPlay
                  playsInline
                  preload="auto"
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-[1500ms] ease-in-out ${activeLayer === 0 ? "opacity-100" : "opacity-0"}`}
                />
                <video
                  ref={videoLayerB}
                  muted
                  autoPlay
                  playsInline
                  preload="auto"
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-[1500ms] ease-in-out ${activeLayer === 1 ? "opacity-100" : "opacity-0"}`}
                />
                <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/70 via-[#1C1C1C]/50 to-[#1C1C1C]/80" />
              </div>
              <div className="relative z-10 container mx-auto px-4 max-w-7xl pt-44 pb-20 md:pt-52 md:pb-28">
                <motion.span
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-[#D4AF37] font-bold tracking-[0.3em] uppercase text-xs mb-5 block"
                >
                  Royal Tan
                </motion.span>
                <motion.h1
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 }}
                  className="font-serif text-4xl md:text-5xl lg:text-6xl text-white tracking-tight"
                >
                  Magasin
                </motion.h1>
                <motion.p
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 }}
                  className="mt-4 text-stone-300 text-lg max-w-xl leading-relaxed"
                >
                  Skjønnhet, hudpleie og vitenskap — alt du trenger å vite om naturlig glød.
                </motion.p>
              </div>
            </section>

            <section className="container mx-auto px-4 max-w-7xl mb-12" data-testid="section-categories">
              <nav className="flex items-center gap-6 md:gap-8 overflow-x-auto py-5 scrollbar-hide">
                <button
                  onClick={() => setSelectedCategory(null)}
                  className={`shrink-0 text-sm tracking-wide transition-colors duration-200 pb-1 ${
                    selectedCategory === null
                      ? "text-stone-900 font-semibold border-b-2 border-stone-900"
                      : "text-stone-400 hover:text-stone-700"
                  }`}
                  data-testid="button-category-all"
                >
                  Alle artikler
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() =>
                      setSelectedCategory(selectedCategory === cat.id ? null : cat.id)
                    }
                    className={`shrink-0 text-sm tracking-wide transition-colors duration-200 pb-1 ${
                      selectedCategory === cat.id
                        ? "text-stone-900 font-semibold border-b-2 border-stone-900"
                        : "text-stone-400 hover:text-stone-700"
                    }`}
                    data-testid={`button-category-${cat.slug}`}
                  >
                    {cat.name}
                  </button>
                ))}
              </nav>
            </section>

        {articlesLoading ? (
          <div className="flex items-center justify-center py-40" data-testid="loading-articles">
            <Loader2 className="w-7 h-7 text-[#B8965A] animate-spin" />
          </div>
        ) : articlesError ? (
          <div className="flex flex-col items-center justify-center py-40 text-center" data-testid="error-articles">
            <p className="text-stone-500 text-lg mb-2">Kunne ikke laste artikler</p>
            <p className="text-stone-400 text-sm">Prøv å laste siden på nytt.</p>
          </div>
        ) : (
          <>
            {featuredArticle && !selectedCategory && (
              <section className="container mx-auto px-4 max-w-7xl mb-16" data-testid="section-featured">
                <motion.div
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6 }}
                >
                  <Link href={`/${featuredArticle.slug}`}>
                    <div className="group cursor-pointer relative" data-testid={`card-featured-${featuredArticle.id}`}>
                      {adminSession?.authenticated && (
                        <a
                          href={`/admin?studio=${featuredArticle.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute top-4 right-4 z-10 bg-[#1C1C1C]/80 text-white p-2 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity hover:bg-[#1C1C1C]"
                          data-testid={`button-edit-featured-${featuredArticle.id}`}
                          title="Rediger"
                        >
                          <Pencil size={14} />
                        </a>
                      )}
                      <div className="grid md:grid-cols-2 gap-0">
                        <div className="relative aspect-[4/3] md:aspect-auto overflow-hidden bg-stone-100">
                          {featuredArticle.featuredImageUrl ? (
                            <img
                              src={featuredArticle.featuredImageUrl}
                              alt={featuredArticle.featuredImageAlt || featuredArticle.title}
                              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-700"
                              loading="eager"
                            />
                          ) : (
                            <div className="w-full h-full min-h-[400px] bg-gradient-to-br from-stone-100 to-stone-200 flex items-center justify-center">
                              <span className="text-stone-300 text-7xl font-serif italic">RT</span>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col justify-center p-8 md:p-12 lg:p-16">
                          {getCategoryName(featuredArticle.categoryId) && (
                            <span className="text-[11px] uppercase tracking-[0.2em] text-[#B8965A] font-medium mb-4">
                              {getCategoryName(featuredArticle.categoryId)}
                            </span>
                          )}
                          <h2 className="text-2xl md:text-3xl lg:text-[2.5rem] font-serif text-stone-900 leading-[1.15] mb-5 group-hover:text-[#8B7340] transition-colors duration-300" data-testid="text-featured-title">
                            {featuredArticle.title}
                          </h2>
                          {featuredArticle.excerpt && (
                            <p className="text-stone-500 leading-relaxed mb-6 line-clamp-3 text-[15px]">
                              {featuredArticle.excerpt}
                            </p>
                          )}
                          <div className="flex items-center gap-4 text-xs text-stone-400 uppercase tracking-wider">
                            {featuredArticle.publishedAt && (
                              <span>{formatDate(featuredArticle.publishedAt)}</span>
                            )}
                            <span className="w-1 h-1 rounded-full bg-stone-300" />
                            <span>{readTime(featuredArticle.content)} min lesetid</span>
                          </div>
                          <div className="mt-8 inline-flex items-center gap-2 text-stone-900 text-sm font-medium group-hover:gap-3 transition-all duration-300">
                            Les artikkelen <ArrowRight size={15} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              </section>
            )}

            <section className="container mx-auto px-4 max-w-7xl" data-testid="section-articles-grid">
              {visibleArticles.length === 0 ? (
                <div className="text-center py-20 text-stone-400" data-testid="text-no-articles">
                  <p className="text-lg font-serif">Ingen artikler funnet i denne kategorien.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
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
                        <article
                          className="group cursor-pointer h-full flex flex-col relative"
                          data-testid={`card-article-${article.id}`}
                        >
                          {adminSession?.authenticated && (
                            <a
                              href={`/admin?studio=${article.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="absolute top-2 right-2 z-10 bg-[#1C1C1C]/80 text-white p-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity hover:bg-[#1C1C1C]"
                              data-testid={`button-edit-${article.id}`}
                              title="Rediger"
                            >
                              <Pencil size={12} />
                            </a>
                          )}
                          <div className="relative aspect-[3/2] overflow-hidden bg-stone-100 mb-4">
                            {article.featuredImageUrl ? (
                              <img
                                src={article.featuredImageUrl}
                                alt={article.featuredImageAlt || article.title}
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-700"
                                loading="lazy"
                              />
                            ) : (
                              <div className="w-full h-full bg-gradient-to-br from-stone-100 to-stone-200 flex items-center justify-center">
                                <span className="text-stone-300 text-3xl font-serif italic">
                                  RT
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="flex flex-col flex-1">
                            {getCategoryName(article.categoryId) && (
                              <span className="text-[11px] uppercase tracking-[0.2em] text-[#B8965A] font-medium mb-2">
                                {getCategoryName(article.categoryId)}
                              </span>
                            )}
                            <h3
                              className="text-stone-900 font-serif text-xl leading-snug mb-2 group-hover:text-[#8B7340] transition-colors duration-300 line-clamp-2"
                              data-testid={`text-title-${article.id}`}
                            >
                              {article.title}
                            </h3>
                            {article.excerpt && (
                              <p className="text-stone-500 text-sm leading-relaxed mb-4 line-clamp-2 flex-1">
                                {article.excerpt}
                              </p>
                            )}
                            <div className="flex items-center gap-3 text-xs text-stone-400 mt-auto pt-3 border-t border-stone-100">
                              {article.publishedAt && (
                                <span>{formatDate(article.publishedAt)}</span>
                              )}
                              <span className="w-1 h-1 rounded-full bg-stone-300" />
                              <span>{readTime(article.content)} min</span>
                            </div>
                          </div>
                        </article>
                      </Link>
                    </motion.div>
                  ))}
                </div>
              )}

              {hasMore && (
                <div className="flex justify-center mt-16">
                  <button
                    onClick={() => setVisibleCount((prev) => prev + 12)}
                    className="px-8 py-3 text-sm font-medium text-stone-900 border border-stone-900 hover:bg-stone-900 hover:text-white transition-all duration-300 tracking-wide uppercase"
                    data-testid="button-load-more"
                  >
                    Last inn flere artikler
                  </button>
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
