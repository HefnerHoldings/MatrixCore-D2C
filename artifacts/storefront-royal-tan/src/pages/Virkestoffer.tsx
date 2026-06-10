export default function Virkestoffer() {
  const ingredients = [
    {
      name: "DHA (Dihydroxyacetone)",
      description: "Sukkermolekyl som reagerer med aminosyrer i hudens ytterste lag og gir naturlig brunfarge. Vår DHA er COSMOS-sertifisert og utvunnet fra rødbeter.",
    },
    {
      name: "Erythrulose",
      description: "Sammen med DHA gir det en mer naturlig, jevn fargeutvikling og lengre holdbarhet.",
    },
    {
      name: "Hyaluronsyre",
      description: "Holder huden fuktig under hele utviklingsfasen — så fargen ikke tørker inn ujevnt.",
    },
    {
      name: "Aloe vera",
      description: "Beroliger og pleier huden, særlig viktig hvis du er sensitiv eller nylig har vokset/barbert.",
    },
    {
      name: "Vitamin E",
      description: "Antioksidant som beskytter huden under utviklingsfasen.",
    },
  ];

  return (
    <article className="rt-article-prose" data-testid="page-virkestoffer">
      <h1>Virkestoffene i Ditt Produkt</h1>
      <p>
        Vi tror på åpenhet. Hver ingrediens er valgt fordi den bidrar til
        sluttresultatet — ingen fyllstoffer, ingen parfymer som dekker over
        billige råvarer.
      </p>

      {ingredients.map((i) => (
        <section key={i.name} className="rt-card" data-testid={`card-virkestoff-${i.name.split(" ")[0].toLowerCase()}`}>
          <h2 style={{ marginTop: 0 }}>{i.name}</h2>
          <p>{i.description}</p>
        </section>
      ))}
    </article>
  );
}
