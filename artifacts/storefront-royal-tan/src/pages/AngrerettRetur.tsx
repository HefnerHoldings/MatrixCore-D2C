import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import type { Article } from "@matrixcore/storefront-sdk";

export default function AngrerettRetur() {
  const [article, setArticle] = useState<Article | null>(null);
  useEffect(() => {
    sdk.getArticle("angrerett-retur").then(setArticle).catch(() => { /* fallback */ });
  }, []);

  if (article) {
    return (
      <article className="rt-article-prose" data-testid="page-angrerett">
        <h1>{article.title}</h1>
        <div dangerouslySetInnerHTML={{ __html: article.contentHtml }} />
      </article>
    );
  }

  return (
    <article className="rt-article-prose" data-testid="page-angrerett-fallback">
      <h1>Angrerett &amp; retur</h1>
      <p>
        Du har 14 dagers angrerett fra du mottar varen. Det betyr at du
        kan returnere produktet uten å oppgi grunn, og få pengene tilbake.
      </p>

      <h2>Slik returnerer du</h2>
      <ol>
        <li>Send oss en e-post på retur@royaltan.no med ordrenummer.</li>
        <li>Vi sender deg en frankert returetikett.</li>
        <li>Pakk produktet i originalemballasjen og lever på posten.</li>
        <li>Vi refunderer beløpet innen 14 dager etter mottatt retur.</li>
      </ol>

      <h2>Skadet ved mottak?</h2>
      <p>
        Ta bilde av emballasjen og send til reklamasjon@royaltan.no. Vi
        ordner ny vare uten kostnad.
      </p>
    </article>
  );
}
