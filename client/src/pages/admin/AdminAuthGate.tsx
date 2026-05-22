import { useEffect, useState, type ReactNode } from "react";
import AdminLogin from "./login";
import { MatrixCoreLoader } from "./MatrixCoreLoader";

type AuthState =
  | { status: "loading" }
  | { status: "anonymous" }
  | { status: "authenticated" };

export function AdminAuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/session")
      .then((res) => res.json())
      .then((data: { isAdmin?: boolean }) => {
        if (cancelled) return;
        setState({ status: data?.isAdmin ? "authenticated" : "anonymous" });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "anonymous" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Når session-statusen er "anonymous" rendrer vi AdminLogin direkte
  // (ikke lazy-loaded), så da kan splashen fjernes umiddelbart. For
  // "authenticated" venter vi i stedet til den lazy-loadede admin-
  // komponenten er ferdig montert (SplashDismiss inni Suspense-boundary
  // i Page.tsx kaller __mcAdminReady da). Hvis vi dismisser splash for
  // tidlig ser brukeren et kort blink av Suspense sin egen MatrixCore-
  // loader-fallback.
  useEffect(() => {
    if (state.status !== "anonymous") return;
    const ready = (window as unknown as { __mcAdminReady?: () => void }).__mcAdminReady;
    if (typeof ready === "function") ready();
  }, [state.status]);

  if (state.status === "loading") {
    return <MatrixCoreLoader />;
  }

  if (state.status === "anonymous") {
    return <AdminLogin onLogin={() => setState({ status: "authenticated" })} />;
  }

  return <>{children}</>;
}
