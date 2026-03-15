import { useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { SEOHead } from "@/components/SEOHead";
import {
  Calendar, Clock, Eye, ChevronRight, Home, Share2, Copy, Check,
  Facebook, Linkedin, ArrowRight, BookOpen, Quote, List, ExternalLink,
  Lightbulb, MessageSquare, Pencil,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { sanitizeHtml } from "@/lib/sanitize";
import { processWidgets } from "@/lib/article-widgets";
import { ARTICLE_PROSE_CLASSES, ARTICLE_CONTENT_CSS } from "@/lib/article-styles";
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
  updatedAt: string | null;
  author: string | null;
  articleTemplate: string | null;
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
  const [, navigate] = useLocation();
  const [readingProgress, setReadingProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const articleRef = useRef<HTMLDivElement>(null);

  const { data: adminSession } = useQuery<{ authenticated: boolean }>({
    queryKey: ["/api/admin/session"],
    retry: false,
  });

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
    let html = addIdsToHeadings(article.content);
    html = processWidgets(html);
    return html;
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
      <div className="min-h-screen bg-white">
        <Header />
        <div className="pt-36 pb-20 text-center">
          <div className="animate-pulse space-y-4 max-w-2xl mx-auto px-4">
            <div className="h-4 bg-stone-100 w-1/4 mx-auto" />
            <div className="h-10 bg-stone-100 w-3/4 mx-auto" />
            <div className="h-4 bg-stone-100 w-2/3 mx-auto" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="min-h-screen bg-white">
        <Header />
        <div className="pt-36 pb-20 text-center">
          <h1 className="text-3xl font-serif text-stone-900 mb-4">Artikkel ikke funnet</h1>
          <p className="text-stone-500 mb-8">Beklager, vi kunne ikke finne artikkelen du leter etter.</p>
          <Link href="/" className="text-[#B8965A] hover:underline">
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

  const plainText = article.content.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const wordCount = plainText.split(/\s+/).length;
  const readTimeMin = Math.ceil(wordCount / 200);

  const getCategoryName = (catId: string | null) => categories?.find((c) => c.id === catId)?.name || null;

  const jsonLd: any[] = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: article.title,
      description: article.excerpt || article.metaDescription || "",
      image: article.featuredImageUrl || undefined,
      datePublished: article.publishedAt || undefined,
      dateModified: article.updatedAt || article.publishedAt || undefined,
      url: `https://betakaroten.plus/${article.slug}`,
      wordCount,
      author: {
        "@type": "Person",
        name: article.author || "Redaksjonen",
        url: "https://betakaroten.plus",
      },
      publisher: {
        "@type": "Organization",
        name: "Royal Tan by Vita Pura",
        url: "https://betakaroten.plus",
        logo: { "@type": "ImageObject", url: "https://betakaroten.plus/og-image.png" },
      },
      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": `https://betakaroten.plus/${article.slug}`,
      },
      inLanguage: "nb-NO",
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Hjem", item: "https://betakaroten.plus/" },
        { "@type": "ListItem", position: 2, name: "Magasin", item: "https://betakaroten.plus/blogg" },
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

  if (article.howToSteps && article.howToSteps.length > 0) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: article.title,
      description: article.excerpt || article.metaDescription || "",
      step: article.howToSteps.map((step, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        name: step.name,
        text: step.text,
      })),
    });
  }

  if (article.articleTemplate === "geo_hub" && article.definitions && article.definitions.length > 0) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "DefinedTermSet",
      name: `${article.title} — Nøkkelbegreper`,
      hasDefinedTerm: article.definitions.map((def: { term: string; definition: string }) => ({
        "@type": "DefinedTerm",
        name: def.term,
        description: def.definition,
        inDefinedTermSet: `https://betakaroten.plus/${article.slug}#definisjoner`,
      })),
    });

    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: `${article.title} — Sammenligningsdata`,
      description: article.excerpt || article.metaDescription || "",
      url: `https://betakaroten.plus/${article.slug}`,
      creator: {
        "@type": "Organization",
        name: "Royal Tan by Vita Pura",
        url: "https://betakaroten.plus",
      },
      inLanguage: "nb-NO",
      license: "https://creativecommons.org/licenses/by-nc/4.0/",
    });
  }

  return (
    <div className="min-h-screen bg-white font-sans">
      <SEOHead
        title={article.ogTitle || article.metaTitle || article.title}
        description={article.ogDescription || article.metaDescription || article.excerpt || ""}
        keywords={article.keywords || "betakaroten, Royal Tan"}
        canonicalPath={article.canonicalUrl || `/${article.slug}`}
        ogType="article"
        ogImage={article.ogImage || undefined}
        articlePublishedTime={article.publishedAt || undefined}
        articleModifiedTime={article.updatedAt || undefined}
        articleAuthor="Redaksjonen"
      />

      {jsonLd.map((schema, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
        />
      ))}

      <style dangerouslySetInnerHTML={{ __html: ARTICLE_CONTENT_CSS }} />

      <div
        className="fixed top-0 left-0 h-[2px] bg-[#B8965A] z-[100] transition-all duration-150"
        style={{ width: `${readingProgress}%` }}
        data-testid="progress-reading"
      />

      <Header />

      {adminSession?.authenticated && article.id && (
        <button
          onClick={() => navigate(`/admin?studio=${article.id}`)}
          className="fixed top-20 right-4 z-50 flex items-center gap-2 bg-[#1C1C1C] text-white px-3 py-2 rounded-lg shadow-lg hover:bg-[#2C2C2C] transition-all hover:scale-105 group"
          data-testid="button-inline-edit"
          title="Rediger artikkel"
        >
          <Pencil size={14} />
          <span className="text-xs font-medium opacity-0 group-hover:opacity-100 transition-opacity max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap">Rediger</span>
        </button>
      )}

      {article.featuredImageUrl && (
        <div className="w-full mt-[120px]">
          <div className="relative w-full max-w-[1400px] mx-auto aspect-[21/9] md:aspect-[2.5/1] overflow-hidden bg-stone-100">
            <img
              src={article.featuredImageUrl}
              alt={article.featuredImageAlt || article.title}
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      )}

      <main className={article.featuredImageUrl ? "pb-20" : "pt-36 pb-20"} ref={articleRef}>
        <div className="container mx-auto px-4 max-w-7xl">
          <div className="flex gap-16">
            {toc.length > 2 && (
              <aside className="hidden xl:block w-56 shrink-0">
                <div className="sticky top-32 pt-12">
                  <h4 className="text-[11px] font-semibold uppercase tracking-[0.15em] text-stone-400 mb-5">
                    Innhold
                  </h4>
                  <nav className="space-y-0.5" data-testid="nav-toc">
                    {toc.map((item) => (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth" });
                        }}
                        className={`block text-[13px] py-1.5 transition-all duration-200 border-l ${
                          item.level === 3 ? "pl-5" : "pl-3"
                        } ${
                          activeTocId === item.id
                            ? "border-[#B8965A] text-stone-900 font-medium"
                            : "border-stone-200 text-stone-400 hover:text-stone-700 hover:border-stone-400"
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

            <article className="flex-1 max-w-[720px] mx-auto">
              <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
                <div className="pt-10 mb-10">
                  <nav aria-label="Breadcrumb" className="mb-8" data-testid="nav-breadcrumb">
                    <ol className="flex items-center gap-1.5 text-[13px] text-stone-400 flex-wrap">
                      <li>
                        <Link
                          href="/"
                          className="hover:text-stone-700 transition-colors"
                          data-testid="link-breadcrumb-home"
                        >
                          Hjem
                        </Link>
                      </li>
                      <li className="flex items-center"><ChevronRight size={12} /></li>
                      <li>
                        <Link href="/blogg" className="hover:text-stone-700 transition-colors" data-testid="link-breadcrumb-blogg">
                          Magasin
                        </Link>
                      </li>
                      {category && (
                        <>
                          <li className="flex items-center"><ChevronRight size={12} /></li>
                          <li>
                            <Link
                              href={`/${category.slug}`}
                              className="hover:text-stone-700 transition-colors"
                              data-testid={`link-breadcrumb-category-${category.slug}`}
                            >
                              {category.name}
                            </Link>
                          </li>
                        </>
                      )}
                      <li className="flex items-center"><ChevronRight size={12} /></li>
                      <li className="text-stone-500 truncate max-w-[200px]" aria-current="page">
                        {article.title}
                      </li>
                    </ol>
                  </nav>

                  {category && (
                    <span className="inline-block text-[11px] uppercase tracking-[0.2em] text-[#B8965A] font-medium mb-4">
                      {category.name}
                    </span>
                  )}
                  <h1
                    className="text-[2rem] md:text-[2.5rem] lg:text-[3rem] font-serif text-stone-900 leading-[1.1] mb-6"
                    data-testid="text-article-title"
                  >
                    {article.title}
                  </h1>

                  <div className="flex items-center flex-wrap gap-4 text-[13px] text-stone-400 mb-6">
                    {publishedDate && (
                      <span data-testid="text-publish-date">{publishedDate}</span>
                    )}
                    <span className="w-1 h-1 rounded-full bg-stone-300" />
                    <span data-testid="text-read-time">{readTimeMin} min lesetid</span>
                    <span className="w-1 h-1 rounded-full bg-stone-300" />
                    <span data-testid="text-view-count">{article.views} visninger</span>
                  </div>

                  <div className="flex items-center gap-2 pb-8 border-b border-stone-200" data-testid="section-share">
                    <span className="text-[11px] text-stone-400 uppercase tracking-[0.15em] mr-2">Del</span>
                    <a
                      href={`https://www.facebook.com/sharer/sharer.php?u=${shareUrl}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-8 h-8 flex items-center justify-center text-stone-400 hover:text-stone-700 transition-colors"
                      data-testid="button-share-facebook"
                    >
                      <Facebook size={16} />
                    </a>
                    <a
                      href={`https://twitter.com/intent/tweet?url=${shareUrl}&text=${shareTitle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-8 h-8 flex items-center justify-center text-stone-400 hover:text-stone-700 transition-colors"
                      data-testid="button-share-twitter"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                    </a>
                    <a
                      href={`https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-8 h-8 flex items-center justify-center text-stone-400 hover:text-stone-700 transition-colors"
                      data-testid="button-share-linkedin"
                    >
                      <Linkedin size={16} />
                    </a>
                    <button
                      onClick={copyLink}
                      className="w-8 h-8 flex items-center justify-center text-stone-400 hover:text-stone-700 transition-colors"
                      data-testid="button-share-copy"
                    >
                      {copied ? <Check size={16} className="text-[#B8965A]" /> : <Copy size={16} />}
                    </button>
                  </div>
                </div>

                {article.shortAnswer && (
                  <div
                    className="bg-[#FAF8F5] border-l-2 border-[#B8965A] p-6 mb-10"
                    data-testid="section-short-answer"
                  >
                    <div className="flex items-start gap-3">
                      <Lightbulb size={18} className="text-[#B8965A] mt-0.5 shrink-0" />
                      <div>
                        <h3 className="text-[11px] font-semibold text-[#B8965A] uppercase tracking-[0.15em] mb-2">Kort svar</h3>
                        <p className="text-stone-700 leading-relaxed text-[15px]">{article.shortAnswer}</p>
                      </div>
                    </div>
                  </div>
                )}

                {article.excerpt && (
                  <p className="text-xl text-stone-600 leading-relaxed mb-10 font-serif italic">
                    {article.excerpt}
                  </p>
                )}

                <div
                  className={ARTICLE_PROSE_CLASSES}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(processedContent) }}
                  data-testid="content-article-body"
                />

                {article.definitions && article.definitions.length > 0 && (
                  <section className="mt-16 pt-10 border-t border-stone-200" data-testid="section-definitions">
                    <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3">
                      <BookOpen size={20} className="text-[#B8965A]" /> Definisjoner
                    </h2>
                    <div className="space-y-4">
                      {article.definitions.map((def, i) => (
                        <div key={i} className="border-b border-stone-100 pb-4 last:border-0">
                          <dt className="font-semibold text-stone-900 mb-1 text-[15px]">{def.term}</dt>
                          <dd className="text-stone-500 text-sm leading-relaxed">{def.definition}</dd>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {article.faqSchema && article.faqSchema.length > 0 && (
                  <section className="mt-16 pt-10 border-t border-stone-200" data-testid="section-faq">
                    <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3">
                      <MessageSquare size={20} className="text-[#B8965A]" /> Vanlige spørsmål
                    </h2>
                    <div className="space-y-0">
                      {article.faqSchema.map((faq, i) => (
                        <details key={i} className="group border-b border-stone-100 last:border-0">
                          <summary className="cursor-pointer py-5 text-stone-900 font-medium text-[15px] flex items-center justify-between hover:text-[#B8965A] transition-colors">
                            {faq.question}
                            <ChevronRight size={15} className="text-stone-400 transition-transform group-open:rotate-90 shrink-0 ml-4" />
                          </summary>
                          <div className="pb-5 text-stone-600 text-sm leading-relaxed">{faq.answer}</div>
                        </details>
                      ))}
                    </div>
                  </section>
                )}

                {article.citations && article.citations.length > 0 && (
                  <section className="mt-16 pt-10 border-t border-stone-200" data-testid="section-citations">
                    <h2 className="text-2xl font-serif text-stone-900 mb-6 flex items-center gap-3">
                      <Quote size={20} className="text-[#B8965A]" /> Kilder og referanser
                    </h2>
                    <ol className="space-y-3 list-decimal list-inside">
                      {article.citations.map((cite, i) => (
                        <li key={i} className="text-stone-500 text-sm leading-relaxed">
                          <a
                            href={cite.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#B8965A] hover:underline"
                          >
                            {cite.title}
                          </a>
                          {cite.publisher && (
                            <span className="text-stone-400"> — {cite.publisher}</span>
                          )}
                          <ExternalLink size={11} className="inline ml-1 text-stone-400" />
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
          <section className="container mx-auto px-4 max-w-7xl mt-24 pt-16 border-t border-stone-200" data-testid="section-related">
            <div className="text-center mb-10">
              <span className="text-[11px] uppercase tracking-[0.2em] text-[#B8965A] font-medium">Fortsett å lese</span>
              <h2 className="text-3xl font-serif text-stone-900 mt-2">Relaterte artikler</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-10">
              {relatedArticles.map((rel) => (
                <Link key={rel.id} href={`/${rel.slug}`}>
                  <article
                    className="group cursor-pointer h-full flex flex-col"
                    data-testid={`card-related-${rel.id}`}
                  >
                    <div className="relative aspect-[3/2] overflow-hidden bg-stone-100 mb-4">
                      {rel.featuredImageUrl ? (
                        <img
                          src={rel.featuredImageUrl}
                          alt={rel.featuredImageAlt || rel.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-700"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-stone-100 to-stone-200 flex items-center justify-center">
                          <span className="text-stone-300 text-3xl font-serif italic">RT</span>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col flex-1">
                      {getCategoryName(rel.categoryId) && (
                        <span className="text-[11px] uppercase tracking-[0.2em] text-[#B8965A] font-medium mb-2">
                          {getCategoryName(rel.categoryId)}
                        </span>
                      )}
                      <h3 className="text-stone-900 font-serif text-lg leading-snug mb-2 group-hover:text-[#8B7340] transition-colors line-clamp-2">
                        {rel.title}
                      </h3>
                      {rel.excerpt && (
                        <p className="text-stone-500 text-sm leading-relaxed line-clamp-2 flex-1">{rel.excerpt}</p>
                      )}
                      <div className="flex items-center gap-2 text-stone-900 text-sm font-medium mt-4 group-hover:gap-3 transition-all">
                        Les mer <ArrowRight size={14} />
                      </div>
                    </div>
                  </article>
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
