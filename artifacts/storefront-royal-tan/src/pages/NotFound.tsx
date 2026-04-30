import { Link } from "wouter";

export default function NotFound() {
  return (
    <section data-testid="page-not-found" style={{ textAlign: "center", padding: "60px 20px" }}>
      <h1>Side ikke funnet</h1>
      <p className="rt-muted">Vi finner ikke siden du leter etter.</p>
      <Link href="/" className="rt-button">Tilbake til forsiden</Link>
    </section>
  );
}
