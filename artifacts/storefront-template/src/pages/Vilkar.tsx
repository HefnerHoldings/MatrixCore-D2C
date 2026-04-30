export default function Vilkar() {
  return (
    <section>
      <h1>Vilkår</h1>
      <p>
        Denne malen henter ikke vilkårene fra admin enda — i en ekte front
        vil <code>/api/storefront/v1/articles/vilkar</code> brukes (eller
        en dedikert <code>/api/storefront/v1/legal/:kind</code> i v2).
      </p>
    </section>
  );
}
