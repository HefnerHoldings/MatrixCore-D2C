export interface Article {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  keywords?: string | null;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt?: string;
  views: number;
  categoryId: string | null;
  authorId?: string | null;
  ctaHeadline?: string | null;
  ctaSubheadline?: string | null;
  ctaCallToAction?: string | null;
  featuredImageUrl?: string | null;
  featuredImageAlt?: string | null;
  seoScore?: number | null;
  llmScore?: number | null;
  imageStatus?: string | null;
  readabilityScore?: number | null;
  planItemId?: string | null;
  contentCostTokens?: number | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
}

export interface ArticleStats {
  revenue: number;
  conversions: number;
  conversionRate: number;
}

export interface InnholdTabProps {
  articles: Article[] | undefined;
  selectedArticleIds: Set<string>;
  setSelectedArticleIds: (ids: Set<string>) => void;
  onEditArticle: (article: Article) => void;
  onNewArticle: () => void;
  onReviewArticle: (articleId: string) => void;
  onNavigateToPipeline?: () => void;
  initialSubTab?: SubTabKey;
  hideSubNav?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

export type SubTabKey = "artikler" | "kalender" | "sider";
export type SortKey = "title" | "seo" | "views" | "revenue" | "date";
export type SortDir = "asc" | "desc";

export type WarningType = "image" | "meta" | "keywords" | "seo";

export interface ArticleWarning {
  type: WarningType;
  label: string;
}
