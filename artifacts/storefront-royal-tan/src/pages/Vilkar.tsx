import { useEffect, useState } from "react";
import { sdk } from "@/lib/sdk";
import type { Article } from "@matrixcore/storefront-sdk";

export default function Vilkar() {
  const [article, setArticle] = useState<Article | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Vilkår er en publisert artikkel i admin med slug "vilkar".
  // Faller tilbake til en statisk tekst hvis admin ikke har den ennå.
  useEffect(() => {
    sdk.getArticle("vilkar")
      .then(setArticle)
      .catch((e) => setError(String(e)));
  }, []);

  if (article) {
    return (
      <article className="rt-article-prose" data-testid="page-vilkar">
        <h1>{article.title}</h1>
        <div dangerouslySetInnerHTML={{ __html: article.contentHtml }} />
      </article>
    );
  }

  return (
    <article className="rt-article-prose" data-testid="page-vilkar-fallback">
      <h1>Vilkår for kjøp</h1>
      {error && (
        <p className="rt-muted">
          (Kunne ikke laste vilkårene fra admin. Viser standard-tekst.)
        </p>
      )}

      <h2>1. Selgers identitet</h2>
      <p>
        Ditt Produkt er selgers handelsnavn. Alle salg er underlagt norsk
        forbrukerkjøpslov og angrerettloven.
      </p>

      <h2>2. Pris og betaling</h2>
      <p>
        Alle priser er oppgitt inkludert mva. Betaling skjer via vår
        betalingsleverandør, og ditt kort belastes ved bestilling.
      </p>

      <h2>3. Levering</h2>
      <p>
        Levering skjer normalt innen 2–5 virkedager via Posten. Du mottar
        sporingsnummer på e-post.
      </p>

      <h2>4. Angrerett</h2>
      <p>
        Du har 14 dagers angrerett fra mottatt vare. Se egen side for
        retur-instruksjoner.
      </p>

      <h2>5. Reklamasjon</h2>
      <p>
        Reklamasjoner sendes til kontakt@royaltan.no. Vi svarer innen 2
        virkedager.
      </p>
    </article>
  );
}
