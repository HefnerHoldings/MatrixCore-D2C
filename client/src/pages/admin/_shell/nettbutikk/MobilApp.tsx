// Task #2491 — Mobil-app-fanen.
// Viser registrerte enheter, lar admin sende push og redigere remote-config.

import { useEffect, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("mobil-app");

interface Device {
  id: string;
  device_id: string;
  has_push: boolean;
  os: string;
  os_version: string | null;
  app_version: string;
  app_bundle_id: string | null;
  locale: string | null;
  user_id: string | null;
  last_seen_at: string;
  unregistered_at: string | null;
}

interface Config {
  id: string;
  app_bundle_id: string | null;
  key: string;
  value: unknown;
  app_version_min: string | null;
  app_version_max: string | null;
  os_filter: string | null;
  ttl_seconds: number;
  is_active: boolean;
}

export default function MobilApp() {
  const { toast } = useToast();
  const [devices, setDevices] = useState<Device[]>([]);
  const [configs, setConfigs] = useState<Config[]>([]);
  const [loading, setLoading] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [pushTarget, setPushTarget] = useState("");
  const [pushTitle, setPushTitle] = useState("");
  const [pushBody, setPushBody] = useState("");

  async function load() {
    setLoading(true);
    try {
      const [d, c] = await Promise.all([
        fetch("/api/admin/mobile/devices", { credentials: "include" }).then((r) => r.json()),
        fetch("/api/admin/mobile/config", { credentials: "include" }).then((r) => r.json()),
      ]);
      setDevices(d.devices ?? []);
      setConfigs(c.configs ?? []);
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function addConfig() {
    if (!newKey.trim()) return;
    let parsedValue: unknown = newValue;
    try { parsedValue = JSON.parse(newValue); } catch { /* string ok */ }
    try {
      const res = await fetch("/api/admin/mobile/config", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: newKey.trim(), value: parsedValue }),
      });
      if (!res.ok) throw new Error(await res.text());
      setNewKey("");
      setNewValue("");
      void load();
      toast({ title: "Lagret", description: `Konfig-key '${newKey}' opprettet` });
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    }
  }

  async function deactivateConfig(id: string) {
    try {
      const res = await fetch(`/api/admin/mobile/config/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await res.text());
      void load();
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    }
  }

  async function sendPush() {
    if (!pushTarget || !pushTitle || !pushBody) return;
    try {
      const res = await fetch("/api/admin/mobile/push", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target: { kind: "device", deviceId: pushTarget },
          payload: { title: pushTitle, body: pushBody },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(JSON.stringify(data));
      toast({ title: "Push sendt", description: `${data.result?.sent ?? 0} levert, ${data.result?.failed ?? 0} feilet, ${data.result?.skipped ?? 0} hoppet over` });
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    }
  }

  const activeDevices = devices.filter((d) => !d.unregistered_at);
  const iosCount = activeDevices.filter((d) => d.os === "ios").length;
  const androidCount = activeDevices.filter((d) => d.os === "android").length;
  const webCount = activeDevices.filter((d) => d.os === "web").length;

  return (
    <NerveShell activeHub="nettbutikk" activeNavId="mobil-app" pageTitle="Mobil-app" nav={nav} accent={accent}>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
        <KpiCard label="Aktive enheter" value={String(activeDevices.length)} />
        <KpiCard label="iOS" value={String(iosCount)} />
        <KpiCard label="Android" value={String(androidCount)} />
        <KpiCard label="Web" value={String(webCount)} />
      </div>

      <Card className="p-4 mb-4">
        <h2 className="font-semibold mb-3">Send push til enhet</h2>
        <div className="flex flex-wrap gap-2 items-end">
          <input value={pushTarget} onChange={(e) => setPushTarget(e.target.value)} placeholder="device_id" className="bg-transparent border rounded px-2 py-1" data-testid="input-push-device" />
          <input value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} placeholder="Tittel" className="bg-transparent border rounded px-2 py-1" data-testid="input-push-title" />
          <input value={pushBody} onChange={(e) => setPushBody(e.target.value)} placeholder="Innhold" className="bg-transparent border rounded px-2 py-1 flex-1" data-testid="input-push-body" />
          <button onClick={sendPush} className="px-3 py-1 border rounded" data-testid="button-send-push">Send</button>
        </div>
      </Card>

      <Card className="p-0 mb-4 overflow-x-auto">
        <div className="px-4 py-2 flex items-center justify-between">
          <h2 className="font-semibold">Registrerte enheter</h2>
          <button onClick={load} disabled={loading} className="px-2 py-1 border rounded text-xs" data-testid="button-refresh-devices">{loading ? "Laster…" : "Oppdater"}</button>
        </div>
        <table className="w-full text-sm">
          <thead className="opacity-70">
            <tr>
              <th className="text-left px-3 py-2">Device</th>
              <th className="text-left px-3 py-2">OS</th>
              <th className="text-left px-3 py-2">App-versjon</th>
              <th className="text-left px-3 py-2">Push?</th>
              <th className="text-left px-3 py-2">Bruker</th>
              <th className="text-left px-3 py-2">Sist sett</th>
            </tr>
          </thead>
          <tbody>
            {devices.length === 0 && (
              <tr><td colSpan={6} className="text-center px-3 py-6 opacity-60">Ingen enheter registrert ennå</td></tr>
            )}
            {devices.map((d) => (
              <tr key={d.id} className="border-t" data-testid={`row-device-${d.id}`}>
                <td className="px-3 py-2 font-mono text-xs">{d.device_id.slice(0, 16)}…</td>
                <td className="px-3 py-2">{d.os} {d.os_version ?? ""}</td>
                <td className="px-3 py-2">{d.app_version}</td>
                <td className="px-3 py-2">{d.has_push ? "✓" : "—"}</td>
                <td className="px-3 py-2">{d.user_id ?? "—"}</td>
                <td className="px-3 py-2 opacity-70">{new Date(d.last_seen_at).toLocaleString("nb-NO")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="p-4">
        <h2 className="font-semibold mb-3">Remote-konfig</h2>
        <div className="flex flex-wrap gap-2 items-end mb-3">
          <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="key (f.eks. feature.live_shopping)" className="bg-transparent border rounded px-2 py-1 flex-1" data-testid="input-config-key" />
          <input value={newValue} onChange={(e) => setNewValue(e.target.value)} placeholder='value (true / "tekst" / { ... })' className="bg-transparent border rounded px-2 py-1 flex-1" data-testid="input-config-value" />
          <button onClick={addConfig} className="px-3 py-1 border rounded" data-testid="button-add-config">Legg til</button>
        </div>
        <table className="w-full text-sm">
          <thead className="opacity-70">
            <tr>
              <th className="text-left px-3 py-2">Key</th>
              <th className="text-left px-3 py-2">Verdi</th>
              <th className="text-left px-3 py-2">OS</th>
              <th className="text-left px-3 py-2">App-versjon</th>
              <th className="text-left px-3 py-2">TTL</th>
              <th className="text-left px-3 py-2">Aktiv</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {configs.length === 0 && (
              <tr><td colSpan={7} className="text-center px-3 py-6 opacity-60">Ingen konfig-keys</td></tr>
            )}
            {configs.map((c) => (
              <tr key={c.id} className="border-t" data-testid={`row-config-${c.id}`}>
                <td className="px-3 py-2 font-mono text-xs">{c.key}</td>
                <td className="px-3 py-2 font-mono text-xs">{JSON.stringify(c.value)}</td>
                <td className="px-3 py-2">{c.os_filter ?? "alle"}</td>
                <td className="px-3 py-2">{c.app_version_min ?? "*"} – {c.app_version_max ?? "*"}</td>
                <td className="px-3 py-2">{c.ttl_seconds}s</td>
                <td className="px-3 py-2">{c.is_active ? "✓" : "—"}</td>
                <td className="px-3 py-2 text-right">
                  {c.is_active && (
                    <button onClick={() => deactivateConfig(c.id)} className="px-2 py-1 border rounded text-xs" data-testid={`button-deactivate-${c.id}`}>Deaktiver</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </NerveShell>
  );
}
