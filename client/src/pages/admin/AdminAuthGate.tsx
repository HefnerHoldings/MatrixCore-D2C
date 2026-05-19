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

  if (state.status === "loading") {
    return <MatrixCoreLoader />;
  }

  if (state.status === "anonymous") {
    return <AdminLogin onLogin={() => setState({ status: "authenticated" })} />;
  }

  return <>{children}</>;
}
