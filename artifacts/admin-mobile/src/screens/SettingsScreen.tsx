// Innstillinger: kategorier × kanaler, stilletid, test-push, enheter,
// logg ut. Skriver mot samme /api/.../preferences som admin-web.
import { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, Switch, ScrollView, Button, Alert, ActivityIndicator, TextInput } from "react-native";
import { api, type PrefRow, type MobileDeviceRow } from "../lib/api";
import { clearSession, type Session } from "../lib/session";

function key(p: { category: string; channel: string }) { return `${p.category}::${p.channel}`; }

export default function SettingsScreen({
  session,
  onLoggedOut,
}: {
  session: Session;
  onLoggedOut: () => void;
}) {
  const [prefs, setPrefs] = useState<PrefRow[]>([]);
  const [categories, setCategories] = useState<readonly string[]>([]);
  const [devices, setDevices] = useState<MobileDeviceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [quietStart, setQuietStart] = useState("");
  const [quietEnd, setQuietEnd] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, d] = await Promise.all([api.getPrefs(session), api.listDevices(session)]);
      setPrefs(p.preferences);
      setCategories(p.categories);
      setDevices(d.devices);
      const firstWithQuiet = p.preferences.find((r) => r.channel === "push" && r.quietHoursStart);
      if (firstWithQuiet) {
        setQuietStart(firstWithQuiet.quietHoursStart ?? "");
        setQuietEnd(firstWithQuiet.quietHoursEnd ?? "");
      }
    } catch (err) {
      Alert.alert("Kunne ikke laste innstillinger", String((err as Error).message ?? err));
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => { load(); }, [load]);

  function isEnabled(category: string, channel: "inbox" | "email" | "push"): boolean {
    const r = prefs.find((p) => p.category === category && p.channel === channel);
    if (!r) return channel !== "email";
    return r.enabled;
  }
  function toggle(category: string, channel: "inbox" | "email" | "push", enabled: boolean) {
    setPrefs((cur) => {
      const i = cur.findIndex((p) => p.category === category && p.channel === channel);
      const next = [...cur];
      const base: PrefRow = {
        category, channel, enabled,
        quietHoursStart: channel === "push" ? (quietStart || null) : null,
        quietHoursEnd: channel === "push" ? (quietEnd || null) : null,
        quietOverrideCritical: true,
      };
      if (i >= 0) next[i] = { ...next[i]!, enabled, quietHoursStart: base.quietHoursStart, quietHoursEnd: base.quietHoursEnd };
      else next.push(base);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      const withQuiet = prefs.map((p) =>
        p.channel === "push"
          ? { ...p, quietHoursStart: quietStart || null, quietHoursEnd: quietEnd || null }
          : p,
      );
      await api.savePrefs(session, withQuiet);
      Alert.alert("Lagret", "Varsel-preferanser oppdatert.");
    } catch (err) {
      Alert.alert("Lagring feilet", String((err as Error).message ?? err));
    } finally {
      setSaving(false);
    }
  }

  async function testPush() {
    try {
      const r = await api.testPush(session);
      Alert.alert(r.ok ? "Test sendt" : "Ingen levering", `Sendt: ${r.result.sent}/${r.result.total}`);
    } catch (err) {
      Alert.alert("Test-push feilet", String((err as Error).message ?? err));
    }
  }

  async function logout() {
    Alert.alert("Logg ut?", "Du må scanne ny QR for å koble til igjen.", [
      { text: "Avbryt", style: "cancel" },
      {
        text: "Logg ut",
        style: "destructive",
        onPress: async () => {
          try { await api.removeDevice(session, session.deviceId); } catch { /* best-effort */ }
          await clearSession();
          onLoggedOut();
        },
      },
    ]);
  }

  async function removeDevice(deviceId: string) {
    try {
      await api.removeDevice(session, deviceId);
      setDevices((cur) => cur.filter((d) => d.device_id !== deviceId));
      if (deviceId === session.deviceId) {
        await clearSession();
        onLoggedOut();
      }
    } catch (err) {
      Alert.alert("Fjerning feilet", String((err as Error).message ?? err));
    }
  }

  if (loading) return <View style={styles.center}><ActivityIndicator /></View>;

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16, gap: 14 }} testID="screen-settings">
      <Text style={styles.h2}>Varsel-kanaler</Text>
      <Text style={styles.help}>Innboks er alltid på. E-post er av som standard (kun critical går ut).</Text>
      <View style={styles.tableHeader}>
        <Text style={[styles.cell, { flex: 2 }]}>Kategori</Text>
        <Text style={styles.cellHeader}>Innboks</Text>
        <Text style={styles.cellHeader}>E-post</Text>
        <Text style={styles.cellHeader}>Push</Text>
      </View>
      {categories.map((cat) => (
        <View key={cat} style={styles.tableRow}>
          <Text style={[styles.cell, { flex: 2 }]}>{cat}</Text>
          {(["inbox", "email", "push"] as const).map((ch) => (
            <View key={key({ category: cat, channel: ch })} style={styles.cellSwitch}>
              <Switch
                value={isEnabled(cat, ch)}
                onValueChange={(v) => toggle(cat, ch, v)}
                testID={`switch-${cat}-${ch}`}
                disabled={ch === "inbox"}
              />
            </View>
          ))}
        </View>
      ))}

      <Text style={styles.h2}>Stilletid (push)</Text>
      <Text style={styles.help}>Format HH:MM. Critical-varsler kommer alltid igjennom.</Text>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Fra</Text>
          <TextInput value={quietStart} onChangeText={setQuietStart} placeholder="22:00" style={styles.input} testID="input-quiet-start" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Til</Text>
          <TextInput value={quietEnd} onChangeText={setQuietEnd} placeholder="07:00" style={styles.input} testID="input-quiet-end" />
        </View>
      </View>

      <Button title={saving ? "Lagrer…" : "Lagre innstillinger"} onPress={save} disabled={saving} testID="button-save-prefs" />
      <View style={{ height: 1, backgroundColor: "#ddd", marginVertical: 6 }} />

      <Text style={styles.h2}>Test push</Text>
      <Button title="Send test-varsel til denne enheten" onPress={testPush} testID="button-test-push" />

      <Text style={styles.h2}>Mine enheter</Text>
      {devices.map((d) => (
        <View key={d.id} style={styles.deviceRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.deviceTitle}>
              {d.os} {d.os_version ?? ""} {d.is_current ? "(denne)" : ""}
            </Text>
            <Text style={styles.deviceMeta}>v{d.app_version} · {new Date(d.last_seen_at).toLocaleString("nb-NO")}</Text>
          </View>
          <Button title="Fjern" color="#b00020" onPress={() => removeDevice(d.device_id)} />
        </View>
      ))}

      <View style={{ height: 1, backgroundColor: "#ddd", marginVertical: 6 }} />
      <Button title="Logg ut" color="#b00020" onPress={logout} testID="button-logout" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fafafa" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  h2: { fontSize: 16, fontWeight: "700", marginTop: 8 },
  help: { color: "#666", fontSize: 12 },
  label: { color: "#666", fontSize: 12, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10, backgroundColor: "#fff" },
  tableHeader: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#ddd", paddingBottom: 6 },
  tableRow: { flexDirection: "row", alignItems: "center", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#eee" },
  cell: { color: "#333" },
  cellHeader: { flex: 1, textAlign: "center", fontWeight: "600", color: "#444" },
  cellSwitch: { flex: 1, alignItems: "center" },
  deviceRow: { flexDirection: "row", alignItems: "center", backgroundColor: "#fff", padding: 10, borderRadius: 8, borderWidth: 1, borderColor: "#eee", gap: 8 },
  deviceTitle: { fontWeight: "600" },
  deviceMeta: { color: "#666", fontSize: 12 },
});
