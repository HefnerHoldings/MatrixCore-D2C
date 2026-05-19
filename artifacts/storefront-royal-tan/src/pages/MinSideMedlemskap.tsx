// Task #2450 — Medlems-innholds-oversikt på /min-side/medlemskap.
//
// Viser alt gated content kunden har tilgang til (via aktivt
// medlemskap), med progress-tracker og direkte-lenke til artikkelen
// eller nedlasting. Server-routen `/api/storefront/v1/membership/me/content`
// filtrerer allerede til items kunden faktisk har entitlement på, så
// klienten trenger ikke gjøre access-sjekk.

import { useEffect, useState } from "react";
import { Link } from "wouter";
import { portalFetch } from "@/lib/portalFetch";

interface ContentItem {
  id: string;
  slug: string;
  title: string;
  type: "article" | "video" | "audio" | "course_module" | "download" | string;
  publishedAt: string | null;
  totalUnits: number;
  issuesCertificate: boolean;
  certificationThresholdPct: number;
  downloadUrl: string | null;
  progress: {
    progressPct: number;
    unitsCompleted: number;
    completedAt: string | null;
    lastSeenAt: string | null;
  } | null;
}

const TYPE_LABEL: Record<string, string> = {
  article: "Artikkel",
  video: "Video",
  audio: "Lyd",
  course_module: "Kursmodul",
  download: "Nedlasting",
};

function typeLabel(t: string): string {
  return TYPE_LABEL[t] ?? t;
}

export default function MinSideMedlemskap() {
  const [items, setItems] = useState<ContentItem[] | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await portalFetch<{ items: ContentItem[] }>(
          "/api/storefront/v1/membership/me/content",
        );
        if (cancelled) return;
        if (res === null) {
          setAuthed(false);
        } else {
          setAuthed(true);
          setItems(res.items ?? []);
        }
      } catch (e) {
        if (!cancelled) setErr(String(e));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (err) {
    return (
      <section data-testid="page-min-side-medlemskap">
        <h1>Mitt medlems-innhold</h1>
        <div className="rt-error" data-testid="text-medlemskap-innhold-error">{err}</div>
      </section>
    );
  }

  if (authed === false) {
    return (
      <section data-testid="page-min-side-medlemskap">
        <h1>Mitt medlems-innhold</h1>
        <p data-testid="text-not-authed">
          Du må være innlogget for å se medlems-innholdet ditt.{" "}
          <Link href="/min-side" data-testid="link-go-login"><a className="rt-button">Logg inn</a></Link>
        </p>
      </section>
    );
  }

  if (items === null) {
    return (
      <section data-testid="page-min-side-medlemskap">
        <h1>Mitt medlems-innhold</h1>
        <div className="rt-card">Laster …</div>
      </section>
    );
  }

  return (
    <section data-testid="page-min-side-medlemskap">
      <h1>Mitt medlems-innhold</h1>
      <p className="rt-muted">
        Her er artiklene, kursene og nedlastingene som er inkludert i medlemskapet ditt.{" "}
        <Link href="/min-side" data-testid="link-back-min-side">Tilbake til Min side</Link>.
      </p>

      {items.length === 0 ? (
        <div className="rt-card" data-testid="text-no-content" style={{ marginTop: 16 }}>
          Det er ikke noe medlems-innhold tilgjengelig for deg ennå.{" "}
          <Link href="/medlemskap" data-testid="link-see-tiers">Se pakker</Link>.
        </div>
      ) : (
        <ul className="rt-card-list" style={{ listStyle: "none", padding: 0, marginTop: 16 }}>
          {items.map((item) => {
            const pct = item.progress?.progressPct ?? 0;
            const completed = Boolean(item.progress?.completedAt);
            const href = item.type === "article" ? `/artikkel/${item.slug}` : null;
            return (
              <li key={item.id} style={{ marginBottom: 12 }}>
                <div className="rt-card" data-testid={`card-content-${item.slug}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                    <strong data-testid={`text-content-title-${item.slug}`}>{item.title}</strong>
                    <span
                      data-testid={`badge-content-type-${item.slug}`}
                      style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: 1, color: "#666" }}
                    >
                      {typeLabel(item.type)}
                    </span>
                  </div>

                  <div style={{ marginTop: 10 }} data-testid={`progress-${item.slug}`}>
                    <div style={{
                      height: 8,
                      background: "#eee",
                      borderRadius: 4,
                      overflow: "hidden",
                    }}>
                      <div
                        data-testid={`progress-bar-${item.slug}`}
                        style={{
                          width: `${pct}%`,
                          height: "100%",
                          background: completed ? "#2f7a3d" : "#b48a4a",
                          transition: "width 200ms ease",
                        }}
                      />
                    </div>
                    <div className="rt-muted" style={{ fontSize: "0.8rem", marginTop: 4 }} data-testid={`text-progress-${item.slug}`}>
                      {completed
                        ? `Fullført ${item.progress?.completedAt ? new Date(item.progress.completedAt).toLocaleDateString("nb-NO") : ""}`
                        : `${pct}% gjennomført`}
                      {item.issuesCertificate && (
                        <> — sertifikat ved {item.certificationThresholdPct}%</>
                      )}
                    </div>
                  </div>

                  <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {href && (
                      <Link href={href} data-testid={`link-open-${item.slug}`}>
                        <a className="rt-button">Åpne</a>
                      </Link>
                    )}
                    {item.downloadUrl && (
                      <a
                        href={item.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rt-button"
                        data-testid={`link-download-${item.slug}`}
                      >
                        Last ned
                      </a>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
