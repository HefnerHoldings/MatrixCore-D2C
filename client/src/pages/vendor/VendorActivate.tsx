// Task #2492 — Aktivering av vendor-bruker via invitasjons-token.

import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { apiRequest } from "@/lib/queryClient";

export default function VendorActivate() {
  const params = useParams<{ token: string }>();
  const [, setLocation] = useLocation();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Passord må være minst 8 tegn");
    if (password !== confirm) return setError("Passordene matcher ikke");
    setLoading(true);
    try {
      const res = await apiRequest("POST", "/api/vendor/auth/activate", { token: params.token, password });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Aktivering feilet");
      }
      setDone(true);
      setTimeout(() => setLocation("/vendor/login"), 1200);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm bg-zinc-900 border border-white/10 rounded-lg p-6 flex flex-col gap-4" data-testid="form-vendor-activate">
        <h1 className="text-xl font-semibold text-white">Aktiver vendor-konto</h1>
        <p className="text-sm text-white/60">Sett et passord for å fullføre invitasjonen.</p>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-white/70">Nytt passord</span>
          <input data-testid="input-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required className="bg-black/40 border border-white/10 rounded px-3 py-2 text-white" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-white/70">Bekreft passord</span>
          <input data-testid="input-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required className="bg-black/40 border border-white/10 rounded px-3 py-2 text-white" />
        </label>
        {error && <div className="text-sm text-rose-400" data-testid="text-error">{error}</div>}
        {done && <div className="text-sm text-emerald-400" data-testid="text-success">Aktivert! Sender deg til innlogging…</div>}
        <button type="submit" data-testid="button-activate" disabled={loading || done} className="rounded bg-blue-500 hover:bg-blue-400 text-white py-2 disabled:opacity-50">
          {loading ? "Aktiverer…" : "Aktiver konto"}
        </button>
      </form>
    </div>
  );
}
