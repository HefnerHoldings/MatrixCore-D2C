// Task #2492 — Vendor-portal login. Bruker /api/vendor/auth/login
// (egen sesjons-cookie, isolert fra admin/customer).

import { useState } from "react";
import { useLocation } from "wouter";
import { apiRequest } from "@/lib/queryClient";

export default function VendorLogin() {
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest("POST", "/api/vendor/auth/login", { email, password });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Innlogging feilet");
      }
      setLocation("/vendor");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm bg-zinc-900 border border-white/10 rounded-lg p-6 flex flex-col gap-4" data-testid="form-vendor-login">
        <h1 className="text-xl font-semibold text-white">Vendor-portal</h1>
        <p className="text-sm text-white/60">Logg inn for å se salg, ordrer og payouts.</p>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-white/70">E-post</span>
          <input
            data-testid="input-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="bg-black/40 border border-white/10 rounded px-3 py-2 text-white"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-white/70">Passord</span>
          <input
            data-testid="input-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="bg-black/40 border border-white/10 rounded px-3 py-2 text-white"
          />
        </label>
        {error && <div className="text-sm text-rose-400" data-testid="text-error">{error}</div>}
        <button
          type="submit"
          data-testid="button-login"
          disabled={loading}
          className="rounded bg-blue-500 hover:bg-blue-400 text-white py-2 disabled:opacity-50"
        >
          {loading ? "Logger inn…" : "Logg inn"}
        </button>
      </form>
    </div>
  );
}
