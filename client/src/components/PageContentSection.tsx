import { usePageContent } from "@/hooks/usePageContent";
import { sanitizeHtml } from "@/lib/sanitize";

interface PageContentSectionProps {
  path: string;
}

export function PageContentSection({ path }: PageContentSectionProps) {
  const { data } = usePageContent(path);

  if (!data?.content) return null;

  return (
    <section className="bg-white py-16">
      <div className="container mx-auto px-4 max-w-2xl">
        <div
          className="article-body"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(data.content) }}
          data-testid="content-page-body"
        />
      </div>
    </section>
  );
}
