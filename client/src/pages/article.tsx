import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Calendar, Clock, Eye, ChevronRight, Home, Share2, Copy, Check,
  Facebook, Linkedin, ArrowRight, BookOpen, Quote, List, ExternalLink,
  Lightbulb, MessageSquare,
} from "lucide-react";
import { Link } from "wouter";
import { sanitizeHtml } from "@/lib/sanitize";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";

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
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  twitterTitle: string | null;
  twitterDescription: string | null;
  shortAnswer: string | null;
  definitions: { term: string; definition: string }[] | null;
  faqSchema: { question: string; answer: string }[] | null;
  citations: { title: string; url: string; publisher: string }[] | null;
  howToSteps: { name: string; text: string }[] | null;
  ctaHeadline: string | null;
  ctaSubheadline: string | null;
  ctaCallToAction: string | null;
  canonicalUrl: string | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
}

interface TOCItem {
  id: string;
  text: string;
  level: number;
}

function extractTOC(html: string): TOCItem[] {
  const regex = /<h([23])[^>]*(?:id="([^"]*)")?[^>]*>(.*?)<\/h[23]>/gi;
  const items: TOCItem[] = [];
  let match;
  while ((match = regex.exec(html)) !== null) {
    const level = parseInt(match[1]);
    const text = match[3].replace(/<[^>]+>/g, "").trim();
    const id = match[2] || text.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").replace(/(^-|-$)/g, "");
    items.push({ id, text, level });
  }
  return items;
}

function addIdsToHeadings(html: string): string {
  return html.replace(/<h([23])([^>]*)>(.*?)<\/h([23])>/gi, (full, lvl, attrs, content, lvl2) => {
    if (attrs.includes('id="')) return full;
    const text = content.replace(/<[^>]+>/g, "").trim();
    const id = text.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").replace(/(^-|-$)/g, "");
    return `<h${lvl}${attrs} id="${id}">${content}</h${lvl2}>`;
  });
}

export default function ArticlePage() {
  const [, params] = useRoute("/:slug");
  const slug = params?.slug;
  const [readingProgress, setReadingProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const articleRef = useRef<HTMLDivElement>(null);

  const { data: article, isLoading, error } = useQuery<Article>({
    queryKey: ["/api/articles/by-slug", slug],
    enabled: !!slug,
  });

  const { data: categories } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
  });

  const { data: allArticles = [] } = useQuery<Article[]>({
    queryKey: ["/api/articles", { status: "published", limit: 50 }],
    queryFn: async () => {
      const res = await fetch("/api/articles?status=published&limit=50");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!article,
  });

  const category = categories?.find((c) => c.id === article?.categoryId);

  const relatedArticles = useMemo(() => {
    if (!article) return [];
    return allArticles
      .filter((a) => a.id !== article.id && a.status === "published")
      .sort((a, b) => {
        if (a.categoryId === article.categoryId && b.categoryId !== article.categoryId) return -1;
        if (b.categoryId === article.categoryId && a.categoryId !== article.categoryId) return 1;
        return new Date(b.publishedAt || 0).getTime() - new Date(a.publishedAt || 0).getTime();
      })
      .slice(0, 3);
  }, [article, allArticles]);

  const toc = useMemo(() => {
    if (!article) return [];
    return extractTOC(article.content);
  }, [article]);

  const processedContent = useMemo(() => {
    if (!article) return "";
    return addIdsToHeadings(article.content);
  }, [article]);

  useEffect(() => {
    const handleScroll = () => {
      const el = articleRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = el.scrollHeight;
      const visible = window.innerHeight;
      const scrolled = Math.max(0, -rect.top);
      const progress = Math.min(100, (scrolled / (total - visible)) * 100);
      setReadingProgress(Math.max(0, progress));
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (toc.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveTocId(entry.target.id);
          }
        }
      },
      { rootMargin: "-80px 0px -60% 0px" }
    );
    toc.forEach((item) => {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [toc, processedContent]);

  const copyLink = useCallback(() => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, []);

  const shareUrl = typeof window !== "undefined" ? encodeURIComponent(window.location.href) : "";
  const shareTitle = encodeURIComponent(article?.title || "");

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#0a0a0a]">
        <Header />
        <div className="pt-32 pb-20 text-center">
          <div className="animate-pulse space-y-4">
            <div className="h-8 bg-white/5 w-1/3 mx-auto rounded" />
            <div className="h-4 bg-white/5 w-2/3 mx-auto rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="min-h-screen bg-[#0a0a0a]">
        <Header />
        <div className="pt-32 pb-20 text-center">
          <h1 className="text-3xl font-serif text-white mb-4">Artikkel ikke funnet</h1>
          <p className="text-gray-400 mb-8">Beklager, vi kunne ikke finne artikkelen du leter etter.</p>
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
        day: "numeric",
      })
    : null;

  const readTimeMin = Math.ceil(article.content.split(/\s+/).length / 200);

  const getCategoryName = (catId: string | null) => categories?.find((c) => c.id === catId)?.name || null;

  const jsonLd: any[] = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: article.title,
      description: article.excerpt || article.metaDescription || "",
      image: article.featuredImageUrl || undefined,
      datePublished: article.publishedAt || undefined,
      url: `https://betakaroten.plus/${article.slug}`,
      publisher: {
        "@type": "Organization",
        name: "Royal Tan by Vita Pura",
        url: "https://betakaroten.plus",
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Hjem", item: "https://betakaroten.plus/" },
        { "@type": "ListItem", position: 2, name: "Blogg", item: "https://betakaroten.plus/blogg" },
        ...(category
          ? [{ "@type": "ListItem", position: 3, name: category.name, item: `https://betakaroten.plus/${category.slug}` }]
          : []),
        { "@type": "ListItem", position: category ? 4 : 3, name: article.title, item: `https://betakaroten.plus/${article.slug}` },
      ],
    },
  ];

  if (article.faqSchema && article.faqSchema.length > 0) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: article.faqSchema.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: faq.answer,
        },
      })),
    });
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] font-sans">
      <SEOHead
        title={article.ogTitle || article.metaTitle || article.title}
        description={article.ogDescription || article.metaDescription || article.excerpt || ""}
        keywords={article.keywords || "betakaroten, Royal Tan"}
        canonicalPath={article.canonicalUrl || `/${article.slug}`}
        ogType="article"
        ogImage={article.ogImage || undefined}
        articlePublishedTime={article.publishedAt || undefined}
      />

      {jsonLd.map((schema, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
        />
      ))}

      <div
        className="fixed top-0 left-0 h-[3px] bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] z-[100] transition-all duration-150"
        style={{ width: `${readingProgress}%` }}
        data-testid="progress-reading"
      />

      <Header />

      {article.featuredImageUrl && (
        <div className="relative w-full h-[50vh] md:h-[60vh] overflow-hidden mt-[104px]">
          <img
            src={article.featuredImageUrl}
            alt={article.featuredImageAlt || article.title}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0a] via-[#0a0a0a]/60 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-6 md:p-12">
            <div className="container mx-auto max-w-4xl">
              {category && (
                <Badge className="mb-4 bg-[#D4AF37]/10 text-[#D4AF37] border-[#D4AF37]/20 uppercase tracking-widest text-[10px]">
                  {category.name}
                </Badge>
              )}
              <h1
                className="text-3xl md:text-4xl lg:text-5xl font-serif text-white leading-tight"
                data-testid="text-article-title"
              >
                {article.title}
              </h1>
            </div>
          </div>
        </div>
      )}

      <main className={article.featuredImageUrl ? "pb-20" : "pt-32 pb-20"} ref={articleRef}>
        <div className="container mx-auto px-4 max-w-7xl">
          <div className="flex gap-12">
            {toc.length > 2 && (
              <aside className="hidden xl:block w-64 shrink-0">
                <div className="sticky top-32">
                  <h4 className="text-xs font-bold uppercase tracking-widest text-gray-500 mb-4 flex items-center gap-2">
                    <List size={14} /> Innhold
                  </h4>
                  <nav className="space-y-1" data-testid="nav-toc">
                    {toc.map((item) => (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth" });
                        }}
                        className={`block text-sm py-1.5 transition-all duration-200 border-l-2 ${
                          item.level === 3 ? "pl-6" : "pl-3"
                        } ${
                          activeTocId === item.id
                            ? "border-[#D4AF37] text-[#D4AF37]"
                            : "border-transparent text-gray-500 hover:text-gray-300 hover:border-gray-600"
                        }`}
                        data-testid={`link-toc-${item.id}`}
                      >
                        {item.text}
                      </a>
                    ))}
                  </nav>
                </div>
              </aside>
            )}

            <article className="flex-1 max-w-3xl mx-auto">
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
                <nav aria-label="Breadcrumb" className="mb-8" data-testid="nav-breadcrumb">
                  <ol className="flex items-center gap-1.5 text-sm text-gray-500 flex-wrap">
                    <li>
                      <Link
                        href="/"
                        className="inline-flex items-center gap-1 hover:text-[#D4AF37] transition-colors"
                        data-testid="link-breadcrumb-home"
                      >
                        <Home size={13} /> Hjem
                      </Link>
                    </li>
                    <li className="flex items-center"><ChevronRight size={13} /></li>
                    <li>
                      <Link href="/blogg" className="hover:text-[#D4AF37] transition-colors" data-testid="link-breadcrumb-blogg">
                        Blogg
                      </Link>
                    </li>
                    {category && (
                      <>
                        <li className="flex items-center"><ChevronRight size={13} /></li>
                        <li>
                          <Link
                            href={`/${category.slug}`}
                            className="hover:text-[#D4AF37] transition-colors"
                            data-testid={`link-breadcrumb-category-${category.slug}`}
                          >
                            {category.name}
                          </Link>
                        </li>
                      </>
                    )}
                    <li className="flex items-center"><ChevronRight size={13} /></li>
                    <li className="text-gray-400 truncate max-w-[200px]" aria-current="page">
                      {article.title}
                    </li>
                  </ol>
                </nav>

                {!article.featuredImageUrl && (
                  <>
                    {category && (
                      <Badge className="mb-4 bg-[#D4AF37]/10 text-[#D4AF37] border-[#D4AF37]/20 uppercase tracking-widest text-[10px]">
                        {category.name}
                      </Badge>
                    )}
                    <h1
                      className="text-3xl md:text-4xl lg:text-5xl font-serif text-white leading-tight mb-6"
                      data-testid="text-article-title"
                    >
                      {article.title}
                    </h1>
                  </>
                )}

                <div className="flex items-center flex-wrap gap-5 text-sm text-gray-500 mb-8">
                  {publishedDate && (
                    <span className="flex items-center gap-1.5" data-testid="text-publish-date">
                      <Calendar size={14} className="text-[#D4AF37]" /> {publishedDate}
                    </span>
                  )}
                  <span className="flex items-center gap-1.5" data-testid="text-read-time">
                    <Clock size={14} className="text-[#D4AF37]" /> {readTimeMin} min lesetid
                  </span>
                  <span className="flex items-center gap-1.5" data-testid="text-view-count">
                    <Eye size={14} className="text-[#D4AF37]" /> {article.views} visninger
                  </span>
                </div>

                <div className="flex items-center gap-2 mb-8" data-testid="section-share">
                  <span className="text-xs text-gray-500 uppercase tracking-wider mr-2">Del:</span>
                  <a
                    href={`https://www.facebook.com/sharer/sharer.php?u=${shareUrl}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#D4AF37]/20 flex items-center justify-center transition-colors"
                    data-testid="button-share-facebook"
                  >
                    <Facebook size={15} className="text-gray-400" />
                  </a>
                  <a
                    href={`https://twitter.com/intent/tweet?url=${shareUrl}&text=${shareTitle}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#D4AF37]/20 flex items-center justify-center transition-colors"
                    data-testid="button-share-twitter"
                  >
                    <svg className="w-4 h-4 text-gray-400" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                  </a>
                  <a
                    href={`https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#D4AF37]/20 flex items-center justify-center transition-colors"
                    data-testid="button-share-linkedin"
                  >
                    <Linkedin size={15} className="text-gray-400" />
                  </a>
                  <button
                    onClick={copyLink}
                    className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#D4AF37]/20 flex items-center justify-center transition-colors"
                    data-testid="button-share-copy"
                  >
                    {copied ? <Check size={15} className="text-[#D4AF37]" /> : <Copy size={15} className="text-gray-400" />}
                  </button>
                </div>

                {article.shortAnswer && (
                  <div
                    className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 rounded-xl p-6 mb-10"
                    data-testid="section-short-answer"
                  >
                    <div className="flex items-start gap-3">
                      <Lightbulb size={20} className="text-[#D4AF37] mt-0.5 shrink-0" />
                      <div>
                        <h3 className="text-sm font-bold text-[#D4AF37] uppercase tracking-wider mb-2">Kort svar</h3>
                        <p className="text-gray-300 leading-relaxed">{article.shortAnswer}</p>
                      </div>
                    </div>
                  </div>
                )}

                {article.excerpt && (
                  <p className="text-lg text-gray-400 leading-relaxed mb-10 border-l-2 border-[#D4AF37] pl-5 italic">
                    {article.excerpt}
                  </p>
                )}

                <div
                  className="article-body prose prose-invert prose-lg max-w-none
                    prose-headings:font-serif prose-headings:text-white prose-headings:scroll-mt-24
                    prose-p:text-gray-300 prose-p:leading-relaxed
                    prose-a:text-[#D4AF37] prose-a:no-underline hover:prose-a:underline
                    prose-strong:text-white prose-em:text-gray-300
                    prose-blockquote:border-[#D4AF37] prose-blockquote:text-gray-400 prose-blockquote:not-italic
                    prose-li:text-gray-300 prose-img:rounded-xl
                    prose-hr:border-white/10"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(processedContent) }}
                  data-testid="content-article-body"
                />

                {article.definitions && article.definitions.length > 0 && (
                  <section className="mt-16 pt-10 border-t border-white/10" data-testid="section-definitions">
                    <h2 className="text-2xl font-serif text-white mb-6 flex items-center gap-3">
                      <BookOpen size={22} className="text-[#D4AF37]" /> Definisjoner
                    </h2>
                    <div className="space-y-4">
                      {article.definitions.map((def, i) => (
                        <div key={i} className="bg-white/5 rounded-lg p-5 border border-white/5">
                          <dt className="font-semibold text-[#D4AF37] mb-1">{def.term}</dt>
                          <dd className="text-gray-400 text-sm leading-relaxed">{def.definition}</dd>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {article.faqSchema && article.faqSchema.length > 0 && (
                  <section className="mt-16 pt-10 border-t border-white/10" data-testid="section-faq">
                    <h2 className="text-2xl font-serif text-white mb-6 flex items-center gap-3">
                      <MessageSquare size={22} className="text-[#D4AF37]" /> Vanlige spørsmål
                    </h2>
                    <div className="space-y-4">
                      {article.faqSchema.map((faq, i) => (
                        <details key={i} className="group bg-white/5 rounded-lg border border-white/5 overflow-hidden">
                          <summary className="cursor-pointer p-5 text-white font-medium flex items-center justify-between hover:text-[#D4AF37] transition-colors">
                            {faq.question}
                            <ChevronRight size={16} className="transition-transform group-open:rotate-90" />
                          </summary>
                          <div className="px-5 pb-5 text-gray-400 text-sm leading-relaxed">{faq.answer}</div>
                        </details>
                      ))}
                    </div>
                  </section>
                )}

                {article.citations && article.citations.length > 0 && (
                  <section className="mt-16 pt-10 border-t border-white/10" data-testid="section-citations">
                    <h2 className="text-2xl font-serif text-white mb-6 flex items-center gap-3">
                      <Quote size={22} className="text-[#D4AF37]" /> Kilder og referanser
                    </h2>
                    <ol className="space-y-3 list-decimal list-inside">
                      {article.citations.map((cite, i) => (
                        <li key={i} className="text-gray-400 text-sm">
                          <a
                            href={cite.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#D4AF37] hover:underline"
                          >
                            {cite.title}
                          </a>
                          {cite.publisher && (
                            <span className="text-gray-600"> — {cite.publisher}</span>
                          )}
                          <ExternalLink size={12} className="inline ml-1 text-gray-600" />
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
              </motion.div>
            </article>
          </div>
        </div>

        {relatedArticles.length > 0 && (
          <section className="container mx-auto px-4 max-w-7xl mt-20 pt-16 border-t border-white/10" data-testid="section-related">
            <h2 className="text-2xl font-serif text-white mb-8 text-center">Relaterte artikler</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {relatedArticles.map((rel) => (
                <Link key={rel.id} href={`/${rel.slug}`}>
                  <motion.div
                    whileHover={{ y: -4 }}
                    className="group bg-[#141414] rounded-xl overflow-hidden border border-white/5 hover:border-[#D4AF37]/20 transition-all duration-500 cursor-pointer h-full flex flex-col"
                    data-testid={`card-related-${rel.id}`}
                  >
                    <div className="relative aspect-[16/10] overflow-hidden">
                      {rel.featuredImageUrl ? (
                        <img
                          src={rel.featuredImageUrl}
                          alt={rel.featuredImageAlt || rel.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-[#D4AF37]/10 to-[#0a0a0a] flex items-center justify-center">
                          <span className="text-[#D4AF37]/20 text-4xl font-serif">RT</span>
                        </div>
                      )}
                      {getCategoryName(rel.categoryId) && (
                        <Badge className="absolute top-3 left-3 bg-black/70 backdrop-blur-sm text-[#D4AF37] border-0 text-[10px] uppercase tracking-wider">
                          {getCategoryName(rel.categoryId)}
                        </Badge>
                      )}
                    </div>
                    <div className="p-5 flex flex-col flex-1">
                      <h3 className="text-white font-serif text-lg leading-snug mb-2 group-hover:text-[#D4AF37] transition-colors line-clamp-2">
                        {rel.title}
                      </h3>
                      {rel.excerpt && (
                        <p className="text-gray-500 text-sm leading-relaxed line-clamp-2 flex-1">{rel.excerpt}</p>
                      )}
                      <div className="flex items-center gap-2 text-[#D4AF37] text-sm font-medium mt-4 group-hover:gap-3 transition-all">
                        Les mer <ArrowRight size={14} />
                      </div>
                    </div>
                  </motion.div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
