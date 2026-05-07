import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import AdminLogin from "./login";

type AuthState =
  | { status: "loading" }
  | { status: "anonymous" }
  | { status: "authenticated" };

export function AdminAuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const { t } = useTranslation();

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
    return (
      <div
        className="flex h-screen w-screen items-center justify-center bg-[#0B1220] text-sm text-slate-400"
        data-testid="admin-auth-loading"
      >
        <span className="animate-pulse">{t("auth.gate.checkingAccess")}</span>
      </div>
    );
  }

  if (state.status === "anonymous") {
    return <AdminLogin onLogin={() => setState({ status: "authenticated" })} />;
  }

  return <>{children}</>;
}
