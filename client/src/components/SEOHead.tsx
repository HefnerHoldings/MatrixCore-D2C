import { useEffect } from 'react';

interface SEOHeadProps {
  title: string;
  description: string;
  keywords?: string;
  canonicalPath?: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  articlePublishedTime?: string;
  articleAuthor?: string;
}

export function SEOHead({
  title,
  description,
  keywords = 'betakaroten, beste betakaroten, betakaroten kosttilskudd, naturlig betakaroten, Royal Tan',
  canonicalPath = '/',
  ogImage = '/og-image.png',
  ogType = 'website',
  articlePublishedTime,
  articleAuthor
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
    
    const updateLink = (rel: string, href: string) => {
      let link = document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement;
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.href = href;
    };
    
    updateMeta('description', description);
    updateMeta('keywords', keywords);
    
    updateLink('canonical', fullUrl);
    
    updateMeta('og:title', fullTitle, true);
    updateMeta('og:description', description, true);
    updateMeta('og:url', fullUrl, true);
    updateMeta('og:type', ogType, true);
    updateMeta('og:image', `${baseUrl}${ogImage}`, true);
    
    updateMeta('twitter:title', fullTitle);
    updateMeta('twitter:description', description);
    updateMeta('twitter:image', `${baseUrl}${ogImage}`);
    
    if (ogType === 'article' && articlePublishedTime) {
      updateMeta('article:published_time', articlePublishedTime, true);
      if (articleAuthor) {
        updateMeta('article:author', articleAuthor, true);
      }
    }
    
  }, [fullTitle, description, keywords, fullUrl, ogImage, ogType, articlePublishedTime, articleAuthor]);
  
  return null;
}
