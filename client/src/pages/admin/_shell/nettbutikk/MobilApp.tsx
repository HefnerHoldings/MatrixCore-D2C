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

interface StoreMetadata {
  id: string;
  front_id: string;
  platform: "apple" | "google";
  locale: string;
  name: string;
  short_description: string | null;
  description: string | null;
  whats_new: string | null;
  sync_status: "pending" | "syncing" | "synced" | "failed";
  sync_error: string | null;
  last_synced_at: string | null;
  last_synced_version: string | null;
}

export default function MobilApp() {
  const { toast } = useToast();
  const [devices, setDevices] = useState<Device[]>([]);
  const [configs, setConfigs] = useState<Config[]>([]);
  const [metadata, setMetadata] = useState<StoreMetadata[]>([]);
  const [loading, setLoading] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [pushTarget, setPushTarget] = useState("");
  const [pushTitle, setPushTitle] = useState("");
  const [pushBody, setPushBody] = useState("");
  const [mdFrontId, setMdFrontId] = useState("");
  const [mdPlatform, setMdPlatform] = useState<"apple" | "google">("apple");
  const [mdLocale, setMdLocale] = useState("nb");
  const [mdName, setMdName] = useState("");
  const [mdShort, setMdShort] = useState("");
  const [mdLong, setMdLong] = useState("");
  const [mdWhatsNew, setMdWhatsNew] = useState("");
  const [syncBundleId, setSyncBundleId] = useState("");
  const [syncVersion, setSyncVersion] = useState("");

  async function load() {
    setLoading(true);
    try {
      const [d, c, m] = await Promise.all([
        fetch("/api/admin/mobile/devices", { credentials: "include" }).then((r) => r.json()),
        fetch("/api/admin/mobile/config", { credentials: "include" }).then((r) => r.json()),
        fetch("/api/admin/mobile/metadata", { credentials: "include" }).then((r) => r.json()),
      ]);
      setDevices(d.devices ?? []);
      setConfigs(c.configs ?? []);
      setMetadata(m.metadata ?? []);
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  async function addMetadata() {
    if (!mdFrontId.trim() || !mdName.trim()) {
      toast({ title: "Mangler felt", description: "Front-id og navn er påkrevd", variant: "destructive" });
      return;
    }
    try {
      const res = await fetch("/api/admin/mobile/metadata", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          frontId: mdFrontId.trim(),
          platform: mdPlatform,
          locale: mdLocale.trim(),
          name: mdName.trim(),
          shortDescription: mdShort.trim() || null,
          description: mdLong.trim() || null,
          whatsNew: mdWhatsNew.trim() || null,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      setMdName(""); setMdShort(""); setMdLong(""); setMdWhatsNew("");
      void load();
      toast({ title: "Lagret", description: `Metadata for ${mdPlatform}/${mdLocale} oppdatert` });
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    }
  }

  async function syncMetadata(id: string) {
    if (!syncBundleId.trim() || !syncVersion.trim()) {
      toast({ title: "Mangler felt", description: "Bundle-id og app-versjon må fylles ut", variant: "destructive" });
      return;
    }
    try {
      const res = await fetch(`/api/admin/mobile/metadata/${id}/sync`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          appBundleId: syncBundleId.trim(),
          appVersion: syncVersion.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          title: "Sync feilet",
          description: data?.reason ?? "ukjent feil",
          variant: "destructive",
        });
      } else {
        toast({ title: "Synket", description: `External ID: ${data?.externalId ?? "—"}` });
      }
      void load();
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
    }
  }

  async function deleteMetadata(id: string) {
    try {
      const res = await fetch(`/api/admin/mobile/metadata/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await res.text());
      void load();
    } catch (err) {
      toast({ title: "Feil", description: String(err), variant: "destructive" });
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

      <Card className="p-4 mt-4">
        <h2 className="font-semibold mb-1">App Store / Google Play metadata</h2>
        <p className="text-xs opacity-70 mb-3">
          Lokalisert metadata pr. front + plattform + locale. Sync sender til
          App Store Connect (Apple) eller Google Play (Android Publisher API).
          Krever credentials i Secrets: <code>ASC_AUTH_KEY</code>, <code>ASC_KEY_ID</code>, <code>ASC_ISSUER_ID</code>,
          <code>GOOGLE_PLAY_SERVICE_ACCOUNT_JSON</code>.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 mb-3">
          <input value={mdFrontId} onChange={(e) => setMdFrontId(e.target.value)} placeholder="front_id"
            className="bg-transparent border rounded px-2 py-1" data-testid="input-md-front" />
          <select value={mdPlatform} onChange={(e) => setMdPlatform(e.target.value as "apple" | "google")}
            className="bg-transparent border rounded px-2 py-1" data-testid="select-md-platform">
            <option value="apple">apple</option>
            <option value="google">google</option>
          </select>
          <input value={mdLocale} onChange={(e) => setMdLocale(e.target.value)} placeholder="locale (nb, en-US, sv)"
            className="bg-transparent border rounded px-2 py-1" data-testid="input-md-locale" />
          <input value={mdName} onChange={(e) => setMdName(e.target.value)} placeholder="App-navn"
            className="bg-transparent border rounded px-2 py-1" data-testid="input-md-name" />
          <input value={mdShort} onChange={(e) => setMdShort(e.target.value)} placeholder="Kortbeskrivelse"
            className="bg-transparent border rounded px-2 py-1 md:col-span-2" data-testid="input-md-short" />
          <input value={mdWhatsNew} onChange={(e) => setMdWhatsNew(e.target.value)} placeholder="What's new"
            className="bg-transparent border rounded px-2 py-1 md:col-span-2" data-testid="input-md-whatsnew" />
          <textarea value={mdLong} onChange={(e) => setMdLong(e.target.value)} placeholder="Lang beskrivelse"
            className="bg-transparent border rounded px-2 py-1 md:col-span-3 lg:col-span-4 min-h-16" data-testid="input-md-long" />
          <button onClick={addMetadata} className="px-3 py-1 border rounded" data-testid="button-add-metadata">
            Lagre metadata
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-end mb-3 border-t pt-3">
          <input value={syncBundleId} onChange={(e) => setSyncBundleId(e.target.value)} placeholder="Bundle / package name"
            className="bg-transparent border rounded px-2 py-1" data-testid="input-sync-bundle" />
          <input value={syncVersion} onChange={(e) => setSyncVersion(e.target.value)} placeholder="App-versjon (f.eks. 1.4.2)"
            className="bg-transparent border rounded px-2 py-1" data-testid="input-sync-version" />
          <span className="text-xs opacity-70">Trykk &laquo;Sync&raquo; pr. rad for å sende</span>
        </div>
        <table className="w-full text-sm">
          <thead className="opacity-70">
            <tr>
              <th className="text-left px-3 py-2">Front</th>
              <th className="text-left px-3 py-2">Plattform</th>
              <th className="text-left px-3 py-2">Locale</th>
              <th className="text-left px-3 py-2">Navn</th>
              <th className="text-left px-3 py-2">Status</th>
              <th className="text-left px-3 py-2">Sist synket</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {metadata.length === 0 && (
              <tr><td colSpan={7} className="text-center px-3 py-6 opacity-60">Ingen metadata-rader ennå</td></tr>
            )}
            {metadata.map((m) => (
              <tr key={m.id} className="border-t" data-testid={`row-metadata-${m.id}`}>
                <td className="px-3 py-2 font-mono text-xs">{m.front_id.slice(0, 16)}…</td>
                <td className="px-3 py-2">{m.platform}</td>
                <td className="px-3 py-2">{m.locale}</td>
                <td className="px-3 py-2">{m.name}</td>
                <td className="px-3 py-2">
                  <span className={
                    m.sync_status === "synced" ? "text-green-400" :
                    m.sync_status === "failed" ? "text-red-400" :
                    m.sync_status === "syncing" ? "text-yellow-400" : "opacity-70"
                  } data-testid={`status-metadata-${m.id}`}>
                    {m.sync_status}
                  </span>
                  {m.sync_error && (
                    <div className="text-xs text-red-400 opacity-80">{m.sync_error}</div>
                  )}
                </td>
                <td className="px-3 py-2 opacity-70 text-xs">
                  {m.last_synced_at ? new Date(m.last_synced_at).toLocaleString("nb-NO") : "—"}
                  {m.last_synced_version && <div>v{m.last_synced_version}</div>}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  <button onClick={() => syncMetadata(m.id)} className="px-2 py-1 border rounded text-xs mr-1"
                    data-testid={`button-sync-metadata-${m.id}`}>Sync</button>
                  <button onClick={() => deleteMetadata(m.id)} className="px-2 py-1 border rounded text-xs"
                    data-testid={`button-delete-metadata-${m.id}`}>Slett</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </NerveShell>
  );
}
