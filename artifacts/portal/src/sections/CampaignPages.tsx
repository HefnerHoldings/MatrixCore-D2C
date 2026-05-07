import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FileText, Eye, Copy, Check } from "lucide-react";
import { useState } from "react";
import { portalFetch } from "../lib/queryClient";
import type { PartnerInfo } from "../PartnerPortal";
import type { CampaignPage } from "@shared/schema";

const typeLabels: Record<string, string> = {
  conversion_lp: "Conversion LP",
  native_advertorial: "Native Advertorial",
  editorial_review: "Editorial Review",
};

export function CampaignPages({ partner }: { partner: PartnerInfo }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { data: pages = [], isLoading } = useQuery<CampaignPage[]>({
    queryKey: ["partner-campaign-pages"],
    queryFn: async () => {
      const res = await portalFetch("/api/partner/campaign-pages");
      if (!res.ok) return [];
      return res.json();
    },
  });

  const copyUrl = (slug: string, id: string) => {
    const url = `${window.location.origin}/lp/${slug}`;
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-2 border-[var(--portal-accent)]/20 border-t-[var(--portal-accent)] rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div data-testid="panel-partner-campaign-pages">
      <div className="mb-6">
        <h2 className="text-lg font-bold text-[var(--portal-text)]" data-testid="heading-partner-campaign-pages">Kampanjesider</h2>
        <p className="text-sm text-[var(--portal-text-muted)]">Publiserte landingssider for dine kampanjer</p>
      </div>

      {pages.length === 0 ? (
        <div className="text-center py-16 bg-[var(--portal-card)] rounded-lg border border-[var(--portal-border)]">
          <FileText className="w-10 h-10 text-[var(--portal-text-muted)] mx-auto mb-3" />
          <p className="text-[var(--portal-text-muted)] mb-1">Ingen kampanjesider tilgjengelig</p>
          <p className="text-xs text-[var(--portal-text-muted)]">Kampanjesider som er knyttet til dine kampanjer vil vises her.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {pages.map((page) => (
            <div
              key={page.id}
              className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4 hover:border-[var(--portal-border)] transition-colors"
              data-testid={`card-partner-campaign-page-${page.id}`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-[var(--portal-text)] truncate mb-1">{page.title}</h3>
                  <div className="flex items-center gap-3 text-xs text-[var(--portal-text-muted)]">
                    <span className="bg-[var(--portal-border)]/50 px-2 py-0.5 rounded text-[var(--portal-text-muted)]">
                      {typeLabels[page.pageType] || page.pageType}
                    </span>
                    <span className="flex items-center gap-1">
                      <Eye className="w-3 h-3" />
                      {page.views || 0} visninger
                    </span>
                    {page.messageMatchScore != null && (
                      <span className={`font-medium ${
                        page.messageMatchScore >= 80 ? 'text-green-400' :
                        page.messageMatchScore >= 60 ? 'text-yellow-400' : 'text-red-400'
                      }`}>
                        Match: {page.messageMatchScore}%
                      </span>
                    )}
                  </div>
                  {page.seoMeta?.description && (
                    <p className="text-xs text-[var(--portal-text-muted)] mt-2 line-clamp-2">{page.seoMeta.description}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => copyUrl(page.slug, page.id)}
                    className="p-2 rounded-lg bg-[var(--portal-border)]/50 hover:bg-[var(--portal-border)] text-[var(--portal-text-muted)] hover:text-[var(--portal-text)] transition-colors"
                    title="Kopier URL"
                    data-testid={`button-copy-url-${page.id}`}
                  >
                    {copiedId === page.id ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <a
                    href={`/lp/${page.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-lg bg-[var(--portal-accent)]/10 hover:bg-[var(--portal-accent)]/20 text-[var(--portal-accent)] transition-colors"
                    data-testid={`link-view-page-${page.id}`}
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
