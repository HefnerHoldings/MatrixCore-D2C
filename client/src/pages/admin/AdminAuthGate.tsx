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

  // Når session-statusen er bestemt har vi noe ekte å vise (login eller
  // admin-shell). Si fra til HTML-splashen at den kan fjerne seg.
  useEffect(() => {
    if (state.status === "loading") return;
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
