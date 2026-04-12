export interface ArticleInput {
  id?: string;
  title: string;
  slug: string;
  excerpt?: string | null;
  content: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  keywords?: string | null;
  status?: string;
  categoryId?: string | null;
  featuredImageUrl?: string | null;
  featuredImageAlt?: string | null;
  scheduledAt?: string | null;
  unpublishAt?: string | null;
  version?: number;
  canonicalUrl?: string | null;
  noIndex?: boolean | null;
  noFollow?: boolean | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImage?: string | null;
  twitterTitle?: string | null;
  twitterDescription?: string | null;
  twitterImage?: string | null;
}

export interface ArticleStudioProps {
  article: ArticleInput | null;
  onClose: () => void;
  onSave: () => void;
}

export type RightTab = "seo" | "metadata" | "settings" | "scores" | "ai";
