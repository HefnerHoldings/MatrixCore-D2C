import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import type { Article } from "@matrixcore/storefront-sdk";

export default function Integritetspolicy() {
  const [article, setArticle] = useState<Article | null>(null);
  useEffect(() => {
    sdk.getArticle("integritetspolicy").then(setArticle).catch(() => { /* fallback */ });
  }, []);

  if (article) {
    return (
      <article className="rt-article-prose" data-testid="page-integritetspolicy">
        <h1>{article.title}</h1>
        <div dangerouslySetInnerHTML={{ __html: article.contentHtml }} />
      </article>
    );
  }

  return (
    <article className="rt-article-prose" data-testid="page-integritetspolicy-fallback">
      <h1>Personvernerklæring</h1>
      <p>
        Ditt Produkt er behandlingsansvarlig for personopplysningene som
        samles inn på dette nettstedet. Vi behandler dine data i tråd med
        GDPR og norsk personopplysningslov.
      </p>

      <h2>Hva vi samler inn</h2>
      <ul>
        <li>Kontaktinfo og leveringsadresse for å fullføre bestillingen din.</li>
        <li>Anonymiserte trafikkdata (IP, side, tid) for å forbedre nettstedet.</li>
        <li>Samtykke-baserte tracking-cookies (du kan trekke samtykket når som helst).</li>
      </ul>

      <h2>Dine rettigheter</h2>
      <p>
        Du har rett til innsyn, retting og sletting av dine
        personopplysninger. Send forespørsel til personvern@royaltan.no.
      </p>

      <h2>Kontakt</h2>
      <p>personvern@royaltan.no</p>
    </article>
  );
}
