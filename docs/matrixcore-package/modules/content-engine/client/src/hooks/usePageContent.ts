import { useQuery } from "@tanstack/react-query";

interface PageContent {
  content: string | null;
  title: string | null;
}

export function usePageContent(path: string) {
  const cleanPath = path === "/" ? "" : path.replace(/^\//, "");
  const url = cleanPath ? `/api/page-content/${cleanPath}` : "/api/page-content";
  
  return useQuery<PageContent>({
    queryKey: ["page-content", path],
    queryFn: async () => {
      const res = await fetch(url);
      if (!res.ok) return { content: null, title: null };
      return res.json();
    },
  });
}
