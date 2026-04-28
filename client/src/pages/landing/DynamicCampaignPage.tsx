import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { SEOHead } from "@/components/SEOHead";
import { useUtmCapture } from "@/hooks/useUtmCapture";
import { useSubscriptionOffer } from "@/hooks/useSubscriptionOffer";
import { trackCTA } from "@/hooks/useEnhancedTracking";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { Star, Check, ChevronDown, Quote, FlaskConical, Shield, Clock, Zap, Award, ArrowRight, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CampaignPage, CampaignPageSection } from "@shared/schema";

function safeUrl(url: unknown): string {
  const s = typeof url === "string" ? url.trim() : "/bestill";
  if (s.startsWith("/") || s.startsWith("https://") || s.startsWith("http://")) return s;
  return "/bestill";
}

function HeroSection({ content }: { content: Record<string, unknown> }) {
  return (
    <section className="relative py-20 md:py-32 overflow-hidden bg-gradient-to-b from-[#1C1C1C] to-[#2a2a2a]" data-testid="section-hero">
      {content.backgroundImage && (
        <div className="absolute inset-0 z-0">
          <img src={content.backgroundImage as string} alt="" className="w-full h-full object-cover opacity-40" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/70 to-[#1C1C1C]/90" />
        </div>
      )}
      <div className="container mx-auto px-4 max-w-4xl relative z-10 text-center">
        {content.badge && (
          <span className="inline-block bg-[#D4AF37]/20 text-[#D4AF37] text-xs font-bold uppercase tracking-widest px-4 py-1.5 rounded-full mb-6 border border-[#D4AF37]/30" data-testid="badge-hero">
            {content.badge as string}
          </span>
        )}
        <h1 className="text-3xl md:text-5xl font-serif text-white mb-5 leading-tight" data-testid="heading-hero">
          {content.heading as string}
        </h1>
        {content.subheading && (
          <p className="text-lg md:text-xl text-stone-300 max-w-2xl mx-auto mb-8">{content.subheading as string}</p>
        )}
        {content.ctaText && (
          <Button
            size="lg"
            onClick={() => { trackCTA("campaign_hero_cta"); document.getElementById("order-section")?.scrollIntoView({ behavior: "smooth" }); }}
            className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg rounded-full shadow-lg"
            data-testid="button-hero-cta"
          >
            {content.ctaText as string}
          </Button>
        )}
      </div>
    </section>
  );
}

function UspGridSection({ content }: { content: Record<string, unknown> }) {
  const items = (content.items as Array<{ icon?: string; title: string; description: string }>) || [];
  const iconMap: Record<string, typeof Check> = { check: Check, flask: FlaskConical, shield: Shield, clock: Clock, zap: Zap, award: Award, sun: Sun };
  return (
    <section className="py-16 bg-white" data-testid="section-usp-grid">
      <div className="container mx-auto px-4 max-w-5xl">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
          {items.map((item, i) => {
            const Icon = iconMap[item.icon || ''] || Check;
            return (
              <div key={i} className="text-center p-4 rounded-xl bg-stone-50 border border-stone-200" data-testid={`usp-item-${i}`}>
                <div className="w-10 h-10 rounded-full bg-[#D4AF37]/10 flex items-center justify-center mx-auto mb-3">
                  <Icon className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <h3 className="font-bold text-sm text-[#1C1C1C] mb-1">{item.title}</h3>
                <p className="text-xs text-stone-600">{item.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function TestimonialsSection({ content }: { content: Record<string, unknown> }) {
  const items = (content.items as Array<{ name: string; location?: string; text: string; rating: number }>) || [];
  return (
    <section className="py-16 bg-[#FDFCF8]" data-testid="section-testimonials">
      <div className="container mx-auto px-4 max-w-5xl">
        <h2 className="text-3xl font-serif text-[#1C1C1C] text-center mb-10">Ekte resultater</h2>
        <div className="grid md:grid-cols-3 gap-6">
          {items.map((t, i) => (
            <div key={i} className="bg-white rounded-2xl p-6 border border-stone-200 shadow-sm" data-testid={`testimonial-${i}`}>
              <div className="flex gap-0.5 mb-3">
                {Array.from({ length: t.rating || 5 }).map((_, j) => (
                  <Star key={j} className="w-4 h-4 fill-[#D4AF37] text-[#D4AF37]" />
                ))}
              </div>
              <p className="text-stone-700 italic mb-3 text-sm leading-relaxed">"{t.text}"</p>
              <p className="text-xs font-bold text-[#1C1C1C]">{t.name}</p>
              {t.location && <p className="text-xs text-stone-500">{t.location}</p>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ProductHighlightSection({ content }: { content: Record<string, unknown> }) {
  const features = (content.features as string[]) || [];
  return (
    <section className="py-16 bg-[#1C1C1C]" data-testid="section-product-highlight">
      <div className="container mx-auto px-4 max-w-5xl">
        <div className="grid md:grid-cols-2 gap-12 items-center">
          {content.image && (
            <div><img src={content.image as string} alt={content.heading as string} className="max-w-[350px] mx-auto" loading="lazy" /></div>
          )}
          <div>
            <h2 className="text-3xl font-serif text-white mb-6">{content.heading as string}</h2>
            {content.description && <p className="text-stone-300 mb-6">{content.description as string}</p>}
            <ul className="space-y-3">
              {features.map((f, i) => (
                <li key={i} className="flex items-start gap-3 text-stone-300" data-testid={`feature-${i}`}>
                  <Check className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            {content.price && <p className="text-[#D4AF37] font-bold text-lg mt-6">{content.price as string}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

function CtaBlockSection({ content }: { content: Record<string, unknown> }) {
  return (
    <section className="py-16 bg-gradient-to-b from-[#D4AF37]/5 to-white" data-testid="section-cta-block" id="order-section">
      <div className="container mx-auto px-4 max-w-2xl text-center">
        <h2 className="text-2xl md:text-3xl font-serif text-[#1C1C1C] mb-4">{content.heading as string}</h2>
        {content.description && <p className="text-stone-600 mb-6">{content.description as string}</p>}
        {content.price && (
          <div className="mb-6">
            {content.discount && <p className="text-sm text-red-500 line-through mb-1">{content.discount as string}</p>}
            <p className="text-3xl font-bold text-[#1C1C1C]">{content.price as string}</p>
          </div>
        )}
        <Button
          size="lg"
          onClick={() => { trackCTA("campaign_cta_block"); window.open(safeUrl(content.ctaUrl), "_self"); }}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg rounded-full"
          data-testid="button-cta-block"
        >
          {content.ctaText as string || "Bestill nå"}
          <ArrowRight className="ml-2 w-5 h-5" />
        </Button>
      </div>
    </section>
  );
}

function UrgencyBannerSection({ content }: { content: Record<string, unknown> }) {
  return (
    <section className="py-4 bg-red-600 text-white text-center" data-testid="section-urgency">
      <p className="font-bold text-sm">{content.text as string}</p>
    </section>
  );
}

function FaqSection({ content }: { content: Record<string, unknown> }) {
  const items = (content.items as Array<{ question: string; answer: string }>) || [];
  return (
    <section className="py-16 bg-white" data-testid="section-faq">
      <div className="container mx-auto px-4 max-w-3xl">
        <h2 className="text-2xl font-serif text-[#1C1C1C] text-center mb-10">Ofte stilte spørsmål</h2>
        <div className="space-y-4">
          {items.map((item, i) => (
            <details key={i} className="border border-stone-200 rounded-lg" data-testid={`faq-${i}`}>
              <summary className="px-5 py-4 cursor-pointer font-medium text-[#1C1C1C] flex items-center justify-between">
                {item.question}
                <ChevronDown className="w-4 h-4 text-stone-400 shrink-0" />
              </summary>
              <div className="px-5 pb-4 text-stone-600 text-sm leading-relaxed">{item.answer}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function MagazineHeaderSection({ content }: { content: Record<string, unknown> }) {
  return (
    <header className="sticky top-0 z-50 bg-white border-b border-stone-200" data-testid="section-magazine-header">
      <div className="bg-stone-100 text-center py-1">
        <span className="text-[10px] text-stone-400 uppercase tracking-widest">{content.sponsorLabel as string || "Annonsørinnhold"}</span>
      </div>
      <div className="max-w-3xl mx-auto px-4 py-3 text-center">
        <h2 className="text-lg font-bold tracking-[0.3em] uppercase text-[#1C1C1C] font-serif" data-testid="text-publication-name">
          {content.publication as string}
        </h2>
        <p className="text-[10px] text-stone-400 tracking-[0.2em] uppercase mt-0.5">{content.category as string}</p>
      </div>
      <div className="h-px bg-[#D4AF37] opacity-40" />
    </header>
  );
}

function BylineSection({ content }: { content: Record<string, unknown> }) {
  return (
    <div className="flex items-center gap-3 py-4 border-b border-stone-200" data-testid="section-byline">
      <div>
        <p className="text-sm font-bold text-[#1C1C1C]">{content.author as string}</p>
        <p className="text-xs text-stone-500">{content.source as string} {content.date ? `· ${content.date}` : ''}</p>
      </div>
    </div>
  );
}

function IngressSection({ content }: { content: Record<string, unknown> }) {
  return (
    <p className="text-lg text-stone-600 leading-relaxed my-6 font-light" data-testid="section-ingress">
      {content.text as string}
    </p>
  );
}

function ArticleBodySection({ content }: { content: Record<string, unknown> }) {
  const paragraphs = (content.paragraphs as Array<{ heading?: string; text: string; image?: string }>) || [];
  return (
    <div className="space-y-6 mb-10" data-testid="section-article-body">
      {paragraphs.map((p, i) => (
        <div key={i}>
          {p.heading && <h3 className="text-xl font-serif font-bold text-[#1C1C1C] mb-3">{p.heading}</h3>}
          <p className="text-stone-700 leading-relaxed">{p.text}</p>
          {p.image && <img src={p.image} alt="" className="w-full rounded my-4" loading="lazy" />}
        </div>
      ))}
    </div>
  );
}

function FaktaboksSection({ content }: { content: Record<string, unknown> }) {
  const items = (content.items as string[]) || [];
  return (
    <aside className="bg-stone-50 border-l-4 border-[#D4AF37] p-5 my-8" data-testid="section-faktaboks">
      <p className="text-xs font-bold uppercase tracking-widest text-[#D4AF37] mb-3">{content.title as string}</p>
      <div className="text-sm text-stone-700 leading-relaxed space-y-2">
        {items.map((item, i) => <p key={i}>{item}</p>)}
      </div>
    </aside>
  );
}

function QuoteBlockSection({ content }: { content: Record<string, unknown> }) {
  return (
    <div className="border-l-4 border-[#D4AF37] pl-4 py-2 bg-[#D4AF37]/5 my-8" data-testid="section-quote">
      <Quote className="text-[#D4AF37] mb-2 opacity-40 w-5 h-5" />
      <p className="text-base font-serif text-[#1C1C1C] italic leading-relaxed">"{content.quote as string}"</p>
      <p className="text-xs text-stone-500 mt-2 font-medium">— {content.author as string}{content.role ? `, ${content.role}` : ''}</p>
    </div>
  );
}

function IngredientDeepDiveSection({ content }: { content: Record<string, unknown> }) {
  const ingredients = (content.ingredients as Array<{ name: string; amount?: string; description: string }>) || [];
  return (
    <section className="mb-10 bg-stone-50 p-6 rounded-lg" data-testid="section-ingredients">
      <h2 className="text-xl font-serif font-bold text-[#1C1C1C] mb-5">{content.heading as string}</h2>
      <div className="space-y-5">
        {ingredients.map((ing, i) => (
          <div key={i} data-testid={`ingredient-${i}`}>
            <p className="font-bold text-sm text-[#1C1C1C] mb-1">{ing.name}{ing.amount ? ` — ${ing.amount}` : ''}</p>
            <p className="text-sm text-stone-600 leading-relaxed">{ing.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function SubtleCtaSection({ content }: { content: Record<string, unknown> }) {
  return (
    <div className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 rounded-xl p-6 my-8 text-center" data-testid="section-subtle-cta">
      <h3 className="text-lg font-serif font-bold text-[#1C1C1C] mb-2">{content.heading as string}</h3>
      {content.price && <p className="text-2xl font-bold text-[#D4AF37] mb-3">{content.price as string}</p>}
      <Button
        onClick={() => { trackCTA("campaign_subtle_cta"); window.open(safeUrl(content.ctaUrl), "_self"); }}
        className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-8 py-3 rounded-full"
        data-testid="button-subtle-cta"
      >
        {content.ctaText as string || "Les mer"}
      </Button>
    </div>
  );
}

function ArticleCtaSection({ content }: { content: Record<string, unknown> }) {
  const features = (content.features as string[]) || [];
  return (
    <div className="bg-[#1C1C1C] text-white rounded-xl p-8 my-10" data-testid="section-article-cta" id="order-section">
      <h3 className="text-xl font-serif font-bold mb-3">{content.heading as string}</h3>
      {content.description && <p className="text-stone-300 mb-4 text-sm">{content.description as string}</p>}
      {features.length > 0 && (
        <ul className="space-y-2 mb-6">
          {features.map((f, i) => (
            <li key={i} className="flex items-center gap-2 text-sm text-stone-300">
              <Check className="w-4 h-4 text-[#D4AF37]" />{f}
            </li>
          ))}
        </ul>
      )}
      <Button
        onClick={() => { trackCTA("campaign_article_cta"); window.open(safeUrl(content.ctaUrl), "_self"); }}
        className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-8 py-3 rounded-full w-full"
        data-testid="button-article-cta"
      >
        {content.ctaText as string || "Bestill nå"}
      </Button>
    </div>
  );
}

function ReviewHeaderSection({ content }: { content: Record<string, unknown> }) {
  return (
    <section className="py-16 bg-gradient-to-b from-stone-100 to-white" data-testid="section-review-header">
      <div className="container mx-auto px-4 max-w-3xl text-center">
        <span className="text-xs text-[#D4AF37] font-bold uppercase tracking-widest">{content.category as string}</span>
        <h1 className="text-3xl md:text-4xl font-serif text-[#1C1C1C] mt-3 mb-4">{content.productName as string}</h1>
        <p className="text-stone-500 text-sm mb-6">{content.reviewDate as string}</p>
        <div className="inline-flex items-center gap-2 bg-[#D4AF37]/10 px-6 py-3 rounded-full">
          <span className="text-3xl font-bold text-[#D4AF37]">{String(content.overallScore || 0)}</span>
          <span className="text-sm text-stone-600">/10</span>
        </div>
      </div>
    </section>
  );
}

function TestJournalSection({ content }: { content: Record<string, unknown> }) {
  const entries = (content.entries as Array<{ day: string; title: string; observation: string }>) || [];
  return (
    <section className="py-12 bg-white" data-testid="section-test-journal">
      <div className="container mx-auto px-4 max-w-3xl">
        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-8">Testjournal</h2>
        <div className="space-y-6">
          {entries.map((e, i) => (
            <div key={i} className="flex gap-4" data-testid={`journal-entry-${i}`}>
              <div className="w-16 shrink-0 text-center">
                <span className="inline-block bg-[#D4AF37]/10 text-[#D4AF37] font-bold text-xs px-3 py-1 rounded-full">{e.day}</span>
              </div>
              <div className="border-l-2 border-stone-200 pl-4 pb-4">
                <h3 className="font-bold text-[#1C1C1C] mb-1">{e.title}</h3>
                <p className="text-sm text-stone-600 leading-relaxed">{e.observation}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ScorePanelSection({ content }: { content: Record<string, unknown> }) {
  const categories = (content.categories as Array<{ name: string; score: number; maxScore: number }>) || [];
  return (
    <section className="py-12 bg-stone-50" data-testid="section-score-panel">
      <div className="container mx-auto px-4 max-w-3xl">
        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-6">Delkarakterer</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {categories.map((c, i) => (
            <div key={i} className="bg-white rounded-lg p-4 border border-stone-200 text-center" data-testid={`score-${i}`}>
              <p className="text-xs text-stone-500 mb-2">{c.name}</p>
              <p className="text-2xl font-bold text-[#1C1C1C]">{c.score}<span className="text-sm text-stone-400">/{c.maxScore}</span></p>
              <div className="w-full bg-stone-200 rounded-full h-1.5 mt-2">
                <div className="bg-[#D4AF37] h-1.5 rounded-full" style={{ width: `${(c.score / c.maxScore) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ComparisonTableSection({ content }: { content: Record<string, unknown> }) {
  const products = (content.products as Array<{ name: string; scores: Record<string, number>; isHighlighted?: boolean }>) || [];
  if (products.length === 0) return null;
  const scoreKeys = Object.keys(products[0]?.scores || {});
  return (
    <section className="py-12 bg-white" data-testid="section-comparison">
      <div className="container mx-auto px-4 max-w-4xl overflow-x-auto">
        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-6">Sammenligning</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200">
              <th className="text-left py-3 px-2 font-medium text-stone-500">Produkt</th>
              {scoreKeys.map(k => <th key={k} className="text-center py-3 px-2 font-medium text-stone-500">{k}</th>)}
            </tr>
          </thead>
          <tbody>
            {products.map((p, i) => (
              <tr key={i} className={`border-b border-stone-100 ${p.isHighlighted ? 'bg-[#D4AF37]/5' : ''}`} data-testid={`comparison-row-${i}`}>
                <td className={`py-3 px-2 ${p.isHighlighted ? 'font-bold text-[#1C1C1C]' : 'text-stone-700'}`}>{p.name}</td>
                {scoreKeys.map(k => (
                  <td key={k} className="text-center py-3 px-2">
                    <span className={p.isHighlighted ? 'font-bold text-[#D4AF37]' : 'text-stone-600'}>{p.scores[k]}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ProsConsSection({ content }: { content: Record<string, unknown> }) {
  const pros = (content.pros as string[]) || [];
  const cons = (content.cons as string[]) || [];
  return (
    <section className="py-12 bg-white" data-testid="section-pros-cons">
      <div className="container mx-auto px-4 max-w-3xl">
        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-green-50 rounded-lg p-6">
            <h3 className="font-bold text-green-800 mb-3">Fordeler</h3>
            <ul className="space-y-2">
              {pros.map((p, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-green-800">
                  <Check className="w-4 h-4 shrink-0 mt-0.5" />{p}
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-red-50 rounded-lg p-6">
            <h3 className="font-bold text-red-800 mb-3">Ulemper</h3>
            <ul className="space-y-2">
              {cons.map((c, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-red-800">
                  <span className="text-red-400 shrink-0 mt-0.5">—</span>{c}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

function ConclusionSection({ content }: { content: Record<string, unknown> }) {
  return (
    <section className="py-12 bg-stone-50" data-testid="section-conclusion">
      <div className="container mx-auto px-4 max-w-3xl">
        <h2 className="text-2xl font-serif text-[#1C1C1C] mb-4">{content.heading as string || "Konklusjon"}</h2>
        <p className="text-stone-700 leading-relaxed mb-4">{content.text as string}</p>
        {content.verdict && (
          <div className="bg-[#D4AF37]/10 rounded-lg p-4 border border-[#D4AF37]/20">
            <p className="font-bold text-[#1C1C1C]">Vår dom: {content.verdict as string}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function ReviewCtaSection({ content }: { content: Record<string, unknown> }) {
  return (
    <section className="py-16 bg-[#1C1C1C]" data-testid="section-review-cta" id="order-section">
      <div className="container mx-auto px-4 max-w-2xl text-center">
        <h2 className="text-2xl font-serif text-white mb-4">{content.heading as string}</h2>
        {content.verdict && <p className="text-[#D4AF37] font-medium mb-4">{content.verdict as string}</p>}
        {content.price && <p className="text-3xl font-bold text-white mb-6">{content.price as string}</p>}
        <Button
          onClick={() => { trackCTA("campaign_review_cta"); window.open(safeUrl(content.ctaUrl), "_self"); }}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold px-10 py-4 text-lg rounded-full"
          data-testid="button-review-cta"
        >
          {content.ctaText as string || "Bestill nå"}
        </Button>
      </div>
    </section>
  );
}

const SECTION_RENDERERS: Record<string, React.ComponentType<{ content: Record<string, unknown> }>> = {
  hero: HeroSection,
  usp_grid: UspGridSection,
  testimonials: TestimonialsSection,
  product_highlight: ProductHighlightSection,
  cta_block: CtaBlockSection,
  urgency_banner: UrgencyBannerSection,
  faq: FaqSection,
  magazine_header: MagazineHeaderSection,
  byline: BylineSection,
  ingress: IngressSection,
  article_body: ArticleBodySection,
  faktaboks: FaktaboksSection,
  quote_block: QuoteBlockSection,
  ingredient_deep_dive: IngredientDeepDiveSection,
  subtle_cta: SubtleCtaSection,
  article_cta: ArticleCtaSection,
  review_header: ReviewHeaderSection,
  test_journal: TestJournalSection,
  score_panel: ScorePanelSection,
  comparison_table: ComparisonTableSection,
  pros_cons: ProsConsSection,
  conclusion: ConclusionSection,
  review_cta: ReviewCtaSection,
};

function renderSection(section: CampaignPageSection) {
  const Renderer = SECTION_RENDERERS[section.type];
  if (!Renderer) return null;
  return <Renderer key={section.id} content={section.content} />;
}

function ConversionLpLayout({ page }: { page: CampaignPage }) {
  return (
    <div className="min-h-screen bg-white" data-testid="page-conversion-lp">
      {(page.sections || []).sort((a, b) => a.order - b.order).map(renderSection)}
    </div>
  );
}

function NativeAdvertorialLayout({ page }: { page: CampaignPage }) {
  const sections = (page.sections || []).sort((a, b) => a.order - b.order);
  const magazineHeader = sections.find(s => s.type === 'magazine_header');
  const otherSections = sections.filter(s => s.type !== 'magazine_header');

  return (
    <div className="min-h-screen bg-white font-sans" data-testid="page-native-advertorial">
      {magazineHeader && renderSection(magazineHeader)}
      <main className="max-w-3xl mx-auto px-4 pb-16">
        {otherSections.map(renderSection)}
      </main>
    </div>
  );
}

function EditorialReviewLayout({ page }: { page: CampaignPage }) {
  return (
    <div className="min-h-screen bg-white" data-testid="page-editorial-review">
      {(page.sections || []).sort((a, b) => a.order - b.order).map(renderSection)}
    </div>
  );
}

const LAYOUT_MAP: Record<string, React.ComponentType<{ page: CampaignPage }>> = {
  conversion_lp: ConversionLpLayout,
  native_advertorial: NativeAdvertorialLayout,
  editorial_review: EditorialReviewLayout,
};

export function CampaignPagePreview({ page }: { page: CampaignPage }) {
  const Layout = LAYOUT_MAP[page.pageType] || ConversionLpLayout;
  return <Layout page={page} />;
}

export default function DynamicCampaignPage() {
  useUtmCapture();
  const [, params] = useRoute("/lp/:slug");
  const slug = params?.slug;
  // Pre-resolve any subscription offer matching this landing page so the
  // shared OrderSection (used in most LP layouts) and react-query consumers
  // hit a warm cache. Result is intentionally unused here — it's wired into
  // OrderSection / bestill via the same hook key.
  useSubscriptionOffer();

  const { data: page, isLoading, error } = useQuery<CampaignPage>({
    queryKey: ["campaign-page", slug],
    queryFn: async () => {
      const res = await fetch(`/api/lp/${slug}`);
      if (!res.ok) throw new Error("Page not found");
      return res.json();
    },
    enabled: !!slug,
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-stone-400 text-sm">Laster side...</p>
        </div>
      </div>
    );
  }

  if (error || !page) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center p-8">
          <h1 className="text-2xl font-serif text-[#1C1C1C] mb-2">Siden ble ikke funnet</h1>
          <p className="text-stone-500">Kampanjesiden du leter etter eksisterer ikke eller er ikke publisert.</p>
        </div>
      </div>
    );
  }

  const Layout = LAYOUT_MAP[page.pageType] || ConversionLpLayout;

  return (
    <>
      {page.seoMeta && (
        <SEOHead
          title={page.seoMeta.title}
          description={page.seoMeta.description}
          canonicalPath={`/lp/${page.slug}`}
          noIndex={page.seoMeta.noIndex}
        />
      )}
      <Layout page={page} />
    </>
  );
}
