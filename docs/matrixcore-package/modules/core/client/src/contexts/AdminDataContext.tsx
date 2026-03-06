import { createContext, useContext, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";

interface Category {
  id: string;
  slug: string;
  name: string;
  description?: string;
}

interface ArticleSummary {
  id: string;
  title: string;
  status: string;
  views: number;
  publishedAt: string | null;
  scheduledAt: string | null;
}

interface AdminDataContextValue {
  categories: Category[];
  categoriesLoading: boolean;
  articles: ArticleSummary[];
  articlesLoading: boolean;
}

const AdminDataContext = createContext<AdminDataContextValue>({
  categories: [],
  categoriesLoading: true,
  articles: [],
  articlesLoading: true,
});

const FIVE_MINUTES = 5 * 60 * 1000;

export function AdminDataProvider({ children }: { children: ReactNode }) {
  const { data: categories = [], isLoading: categoriesLoading } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => apiRequest<Category[]>("/api/categories"),
    staleTime: FIVE_MINUTES,
  });

  const { data: articles = [], isLoading: articlesLoading } = useQuery<ArticleSummary[]>({
    queryKey: ["articles"],
    queryFn: () => apiRequest<ArticleSummary[]>("/api/articles"),
    staleTime: FIVE_MINUTES,
  });

  return (
    <AdminDataContext.Provider value={{ categories, categoriesLoading, articles, articlesLoading }}>
      {children}
    </AdminDataContext.Provider>
  );
}

export function useCategories() {
  const { categories, categoriesLoading } = useContext(AdminDataContext);
  return { categories, isLoading: categoriesLoading };
}

export function useArticleSummary() {
  const { articles, articlesLoading } = useContext(AdminDataContext);
  return { articles, isLoading: articlesLoading };
}
