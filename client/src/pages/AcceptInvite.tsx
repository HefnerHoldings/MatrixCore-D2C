import { useEffect, useState } from "react";
import { useLocation, useRoute } from "wouter";

interface InviteInfo {
  email: string;
  role: string;
  displayName: string | null;
  expiresAt: string;
}

export default function AcceptInvite() {
  const [, params] = useRoute("/accept-invite/:token");
  const [, setLocation] = useLocation();
  const token = params?.token ?? "";

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoadError("Mangler token.");
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/auth/invites/${encodeURIComponent(token)}`, {
          credentials: "include",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (!cancelled) setLoadError(data?.error || "Invitasjonen er ikke gyldig.");
        } else if (!cancelled) {
          setInfo(data as InviteInfo);
          setDisplayName((data as InviteInfo).displayName || "");
        }
      } catch (err) {
        if (!cancelled) setLoadError("Kunne ikke hente invitasjon.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (password.length < 8) {
      setSubmitError("Passord må være minst 8 tegn.");
      return;
    }
    if (password !== confirm) {
      setSubmitError("Passord og bekreftelse matcher ikke.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/auth/invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, displayName: displayName.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitError(data?.error || "Kunne ikke fullføre registreringen.");
      } else {
        setDone(true);
        setTimeout(() => setLocation("/admin"), 1200);
      }
    } catch (err) {
      setSubmitError("Kunne ikke fullføre registreringen.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 grid place-items-center px-4 py-12" data-testid="page-accept-invite">
      <div className="w-full max-w-md bg-white rounded-lg shadow border border-slate-200 p-8">
        <div className="text-center mb-6">
          <div className="text-[10px] tracking-widest text-slate-400 uppercase">Ditt Produkt</div>
          <h1 className="text-xl font-semibold text-slate-900 mt-1">Aksepter invitasjon</h1>
          <p className="text-sm text-slate-500 mt-1">
            Sett passord for å fullføre admin-kontoen din.
          </p>
        </div>

        {loading && (
          <div className="text-sm text-slate-500 text-center py-8" data-testid="text-loading-invite">
            Laster invitasjon …
          </div>
        )}

        {!loading && loadError && (
          <div className="rounded-md border border-rose-200 bg-rose-50 text-rose-700 text-sm p-4" data-testid="text-invite-error">
            {loadError}
          </div>
        )}

        {!loading && info && !done && (
          <form onSubmit={onSubmit} className="space-y-4" data-testid="form-accept-invite">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-[12px] text-slate-700">
              <div>
                E-post: <span className="font-mono text-slate-900" data-testid="text-invite-email">{info.email}</span>
              </div>
              <div className="mt-0.5">
                Rolle: <span className="font-semibold" data-testid="text-invite-role">{info.role}</span>
              </div>
              <div className="mt-0.5 text-slate-500">
                Utløper {new Date(info.expiresAt).toLocaleString("nb-NO")}
              </div>
            </div>

            <label className="block">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Visningsnavn</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                placeholder="Ditt navn"
                data-testid="input-display-name"
              />
            </label>

            <label className="block">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Nytt passord</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                placeholder="Minst 8 tegn"
                required
                minLength={8}
                data-testid="input-password"
              />
            </label>

            <label className="block">
              <span className="text-[11px] tracking-wider text-slate-500 uppercase">Bekreft passord</span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                required
                minLength={8}
                data-testid="input-confirm"
              />
            </label>

            {submitError && (
              <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-2" data-testid="text-submit-error">
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-slate-900 text-white text-sm font-semibold rounded-md py-2.5 hover:bg-slate-800 disabled:opacity-50"
              data-testid="btn-submit-invite"
            >
              {submitting ? "Oppretter konto …" : "Opprett konto og logg inn"}
            </button>
          </form>
        )}

        {done && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-sm p-4 text-center" data-testid="text-invite-done">
            Konto opprettet — sender deg til admin-panelet …
          </div>
        )}
      </div>
    </div>
  );
}
