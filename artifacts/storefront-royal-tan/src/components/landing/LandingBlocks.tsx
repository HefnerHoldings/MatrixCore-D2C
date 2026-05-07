// Task #623 — Renderer for landings-side-blokker. Hver blokk-type
// mappes til en liten React-komponent. Ukjente typer hopper vi over
// stille slik at admin trygt kan legge til nye blokk-typer uten å
// måtte deploye fronten samtidig.

import { Link } from "wouter";
import type { LandingPage } from "@matrixcore/storefront-sdk";
import { MarkdownContent } from "./RichtextMarkdown";

type Block = LandingPage["blocks"][number];

interface BlocksProps {
  blocks: Block[];
}

export function LandingBlocks({ blocks }: BlocksProps) {
  return (
    <>
      {blocks.map((block, idx) => (
        <BlockRenderer key={idx} block={block} index={idx} />
      ))}
    </>
  );
}

function BlockRenderer({ block, index }: { block: Block; index: number }) {
  switch (block.kind) {
    case "hero":       return <HeroBlock props={block.props} index={index} />;
    case "features":   return <FeaturesBlock props={block.props} index={index} />;
    case "testimonials": return <TestimonialsBlock props={block.props} index={index} />;
    case "faq":        return <FaqBlock props={block.props} index={index} />;
    case "cta":        return <CtaBlock props={block.props} index={index} />;
    case "richtext":   return <RichtextBlock props={block.props} index={index} />;
    case "image":      return <ImageBlock props={block.props} index={index} />;
    case "video":      return <VideoBlock props={block.props} index={index} />;
    default:           return null;
  }
}

// --- Type-helpers --------------------------------------------------------
//
// `props` er kontraktuelt `Record<string, unknown>` (fri-form), så vi
// trekker ut felter via små lese-helpers i stedet for å caste blindt.
// Dette gjør at en defekt prop-shape i DB-en bare gjør at feltet
// rendres tomt — fronten krasjer ikke.

function str(p: Record<string, unknown>, k: string): string | null {
  const v = p[k];
  return typeof v === "string" && v.length > 0 ? v : null;
}
function strArr(p: Record<string, unknown>, k: string): string[] {
  const v = p[k];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
function objArr<T extends object>(p: Record<string, unknown>, k: string): T[] {
  const v = p[k];
  return Array.isArray(v) ? v.filter((x): x is T => typeof x === "object" && x !== null) : [];
}

// --- Blokk-komponenter --------------------------------------------------

function HeroBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const title = str(props, "title") ?? "";
  const subtitle = str(props, "subtitle");
  const ctaLabel = str(props, "ctaLabel");
  const ctaHref = str(props, "ctaHref") ?? "/bestill";
  const priceText = str(props, "priceText");
  const cycleText = str(props, "cycleText");
  const terms = str(props, "terms");
  return (
    <section className="rt-hero" data-testid={`block-hero-${index}`}>
      <h1 data-testid={`text-hero-title-${index}`}>{title}</h1>
      {subtitle && <p data-testid={`text-hero-subtitle-${index}`}>{subtitle}</p>}
      {(priceText || cycleText) && (
        <p className="rt-muted" data-testid={`text-hero-price-${index}`}>
          {priceText}{priceText && cycleText ? " · " : ""}{cycleText}
        </p>
      )}
      {ctaLabel && (
        <Link href={ctaHref} className="rt-button" data-testid={`link-hero-cta-${index}`}>
          {ctaLabel}
        </Link>
      )}
      {terms && <p className="rt-muted" style={{ marginTop: 12, fontSize: "0.8rem" }} data-testid={`text-hero-terms-${index}`}>{terms}</p>}
    </section>
  );
}

interface FeatureItem { title?: unknown; body?: unknown; icon?: unknown }
function FeaturesBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const heading = str(props, "heading");
  const items = objArr<FeatureItem>(props, "items");
  if (items.length === 0) return null;
  return (
    <section data-testid={`block-features-${index}`}>
      {heading && <h2 data-testid={`text-features-heading-${index}`}>{heading}</h2>}
      <div className="rt-grid">
        {items.map((it, i) => {
          const title = typeof it.title === "string" ? it.title : "";
          const body = typeof it.body === "string" ? it.body : "";
          return (
            <article key={i} className="rt-card" data-testid={`card-feature-${index}-${i}`}>
              <h3>{title}</h3>
              {body && <p className="rt-muted">{body}</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

interface TestimonialItem { quote?: unknown; author?: unknown; rating?: unknown }
function TestimonialsBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const heading = str(props, "heading");
  const items = objArr<TestimonialItem>(props, "items");
  if (items.length === 0) return null;
  return (
    <section data-testid={`block-testimonials-${index}`}>
      {heading && <h2 data-testid={`text-testimonials-heading-${index}`}>{heading}</h2>}
      <div className="rt-grid">
        {items.map((it, i) => {
          const quote = typeof it.quote === "string" ? it.quote : "";
          const author = typeof it.author === "string" ? it.author : "";
          return (
            <blockquote key={i} className="rt-card" data-testid={`card-testimonial-${index}-${i}`}>
              <p>"{quote}"</p>
              {author && <footer className="rt-muted">— {author}</footer>}
            </blockquote>
          );
        })}
      </div>
    </section>
  );
}

interface FaqItem { question?: unknown; answer?: unknown }
function FaqBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const heading = str(props, "heading");
  const items = objArr<FaqItem>(props, "items");
  if (items.length === 0) return null;
  return (
    <section data-testid={`block-faq-${index}`}>
      {heading && <h2 data-testid={`text-faq-heading-${index}`}>{heading}</h2>}
      <div>
        {items.map((it, i) => {
          const question = typeof it.question === "string" ? it.question : "";
          const answer = typeof it.answer === "string" ? it.answer : "";
          return (
            <details key={i} className="rt-card" style={{ marginBottom: 8 }} data-testid={`details-faq-${index}-${i}`}>
              <summary><strong>{question}</strong></summary>
              <p className="rt-muted" style={{ marginTop: 8 }}>{answer}</p>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function CtaBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const heading = str(props, "heading");
  const body = str(props, "body");
  const ctaLabel = str(props, "ctaLabel") ?? "Bestill nå";
  const ctaHref = str(props, "ctaHref") ?? "/bestill";
  return (
    <section className="rt-card" style={{ textAlign: "center" }} data-testid={`block-cta-${index}`}>
      {heading && <h2 data-testid={`text-cta-heading-${index}`}>{heading}</h2>}
      {body && <p className="rt-muted" data-testid={`text-cta-body-${index}`}>{body}</p>}
      <Link href={ctaHref} className="rt-button" data-testid={`link-cta-${index}`}>{ctaLabel}</Link>
    </section>
  );
}

function RichtextBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const heading = str(props, "heading");
  // Task #1054 — `markdown`/`body` rendres via en streng Markdown-subsett
  // (overskrifter, lenker, lister, fet/kursiv, kode). AST-en parses i
  // SDK-en og rendres som React-elementer her — vi bruker aldri
  // dangerouslySetInnerHTML, og lenke-URLer går gjennom en allowlist,
  // så `<script>`-injection eller `javascript:`-lenker er umulig.
  // `paragraphs` (string-array) er bevart som trygg, ren-tekst-fallback
  // for eksisterende blokker som ikke bruker markdown.
  const markdown = str(props, "markdown") ?? str(props, "body");
  const paragraphs = strArr(props, "paragraphs");
  const hasContent = !!markdown || paragraphs.length > 0 || !!heading;
  if (!hasContent) return null;
  return (
    <section data-testid={`block-richtext-${index}`}>
      {heading && <h2 data-testid={`text-richtext-heading-${index}`}>{heading}</h2>}
      {markdown && (
        <div data-testid={`text-richtext-markdown-${index}`}>
          <MarkdownContent source={markdown} testIdPrefix={`text-richtext-md-${index}`} />
        </div>
      )}
      {!markdown && paragraphs.map((p, i) => (
        <p key={i} data-testid={`text-richtext-paragraph-${index}-${i}`}>{p}</p>
      ))}
    </section>
  );
}

function ImageBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const url = str(props, "url");
  const alt = str(props, "alt") ?? "";
  const caption = str(props, "caption");
  if (!url) return null;
  return (
    <figure data-testid={`block-image-${index}`}>
      <img src={url} alt={alt} style={{ width: "100%", borderRadius: 4 }} />
      {caption && <figcaption className="rt-muted">{caption}</figcaption>}
    </figure>
  );
}

function VideoBlock({ props, index }: { props: Record<string, unknown>; index: number }) {
  const url = str(props, "url");
  const caption = str(props, "caption");
  if (!url) return null;
  return (
    <figure data-testid={`block-video-${index}`}>
      <video src={url} controls style={{ width: "100%", borderRadius: 4 }} />
      {caption && <figcaption className="rt-muted">{caption}</figcaption>}
    </figure>
  );
}
