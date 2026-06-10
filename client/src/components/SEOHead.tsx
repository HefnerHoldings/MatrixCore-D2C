import { useEffect } from 'react';

interface SEOHeadProps {
  title: string;
  description: string;
  keywords?: string;
  canonicalPath?: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  articlePublishedTime?: string;
  articleModifiedTime?: string;
  articleAuthor?: string;
  articleSection?: string;
  articleTags?: string[];
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  noIndex?: boolean;
  noFollow?: boolean;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
}

export function SEOHead({
  title,
  description,
  keywords = 'betakaroten, beste betakaroten, betakaroten kosttilskudd, naturlig betakaroten, Ditt Produkt',
  canonicalPath = '/',
  ogImage = '/og-image.png',
  ogType = 'website',
  articlePublishedTime,
  articleModifiedTime,
  articleAuthor,
  articleSection,
  articleTags,
  twitterTitle,
  twitterDescription,
  twitterImage,
  noIndex,
  noFollow,
  jsonLd,
}: SEOHeadProps) {
  const baseUrl = 'https://betakaroten.plus';
  const fullUrl = `${baseUrl}${canonicalPath}`;
  const fullTitle = `${title} | Betakaroten.plus`;
  
  useEffect(() => {
    document.title = fullTitle;
    
    const updateMeta = (name: string, content: string, isProperty = false) => {
      const attr = isProperty ? 'property' : 'name';
      let meta = document.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement;
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute(attr, name);
        document.head.appendChild(meta);
      }
      meta.content = content;
    };
    
    const updateLink = (rel: string, href: string, hreflang?: string) => {
      const selector = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]`;
      let link = document.querySelector(selector) as HTMLLinkElement;
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        if (hreflang) link.setAttribute('hreflang', hreflang);
        document.head.appendChild(link);
      }
      link.href = href;
    };
    
    updateMeta('description', description);
    updateMeta('keywords', keywords);
    
    updateLink('canonical', fullUrl);
    updateLink('alternate', fullUrl, 'nb-NO');
    updateLink('alternate', fullUrl, 'x-default');
    
    updateMeta('og:title', fullTitle, true);
    updateMeta('og:description', description, true);
    updateMeta('og:url', fullUrl, true);
    updateMeta('og:type', ogType, true);
    updateMeta('og:image', ogImage.startsWith('http') ? ogImage : `${baseUrl}${ogImage}`, true);
    updateMeta('og:site_name', 'Betakaroten.plus', true);
    updateMeta('og:locale', 'nb_NO', true);
    
    updateMeta('twitter:card', 'summary_large_image');
    updateMeta('twitter:title', twitterTitle || fullTitle);
    updateMeta('twitter:description', twitterDescription || description);
    updateMeta('twitter:image', (twitterImage || ogImage).startsWith('http') ? (twitterImage || ogImage) : `${baseUrl}${twitterImage || ogImage}`);
    
    if (ogType === 'article') {
      if (articlePublishedTime) updateMeta('article:published_time', articlePublishedTime, true);
      if (articleModifiedTime) updateMeta('article:modified_time', articleModifiedTime, true);
      if (articleAuthor) updateMeta('article:author', articleAuthor, true);
      if (articleSection) updateMeta('article:section', articleSection, true);
      if (articleTags) {
        articleTags.forEach(tag => {
          const meta = document.createElement('meta');
          meta.setAttribute('property', 'article:tag');
          meta.content = tag;
          document.head.appendChild(meta);
        });
      }
    }

    if (noIndex || noFollow) {
      const robotsContent = [noIndex ? 'noindex' : 'index', noFollow ? 'nofollow' : 'follow'].join(', ');
      updateMeta('robots', robotsContent);
    }

    if (jsonLd) {
      const schemas = Array.isArray(jsonLd) ? jsonLd : [jsonLd];
      const existingScripts = document.querySelectorAll('script[data-seo-jsonld]');
      existingScripts.forEach(s => s.remove());
      
      schemas.forEach(schema => {
        const script = document.createElement('script');
        script.type = 'application/ld+json';
        script.setAttribute('data-seo-jsonld', 'true');
        script.textContent = JSON.stringify(schema);
        document.head.appendChild(script);
      });
    }

    return () => {
      const jsonLdScripts = document.querySelectorAll('script[data-seo-jsonld]');
      jsonLdScripts.forEach(s => s.remove());
      const articleTagMetas = document.querySelectorAll('meta[property="article:tag"]');
      articleTagMetas.forEach(m => m.remove());
    };
    
  }, [fullTitle, description, keywords, fullUrl, ogImage, ogType, articlePublishedTime, articleModifiedTime, articleAuthor, articleSection, twitterTitle, twitterDescription, twitterImage, noIndex, noFollow, jsonLd]);
  
  return null;
}
