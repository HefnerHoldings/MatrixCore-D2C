// Detalj-skjerm. Åpnes både ved trykk i lista og via push-tap.
import { useEffect, useState } from "react";
import { View, Text, StyleSheet, Button, ScrollView, Linking, Alert, ActivityIndicator } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { api } from "../lib/api";
import type { Session } from "../lib/session";
import type { InboxStackParamList } from "../navigation";

type Props = NativeStackScreenProps<InboxStackParamList, "InboxDetail"> & { session: Session };

interface DetailRow {
  id: string;
  type: string;
  title: string;
  message: string;
  severity: "info" | "warning" | "critical";
  category: string | null;
  source_url: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export default function DetailScreen({ route, navigation, session }: Props) {
  const { id } = route.params;
  const [item, setItem] = useState<DetailRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await api.detail(session, id);
        setItem(r.item as unknown as DetailRow);
        api.read(session, id).catch(() => {});
      } catch (err) {
        setError(String((err as Error).message ?? err));
      } finally {
        setLoading(false);
      }
    })();
  }, [id, session]);

  async function doResolve() {
    try { await api.resolve(session, id); navigation.goBack(); }
    catch (err) { Alert.alert("Feilet", String((err as Error).message ?? err)); }
  }
  async function doSnooze() {
    try { await api.snooze(session, id, 1); navigation.goBack(); }
    catch (err) { Alert.alert("Feilet", String((err as Error).message ?? err)); }
  }

  if (loading) return <View style={styles.center}><ActivityIndicator /></View>;
  if (error || !item) {
    return (
      <View style={styles.center}>
        <Text style={{ color: "#a00" }}>{error ?? "Fant ikke varselet"}</Text>
        <Button title="Tilbake" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const adminUrl = item.source_url
    ? (item.source_url.startsWith("http") ? item.source_url : `${session.baseUrl.replace(/\/+$/, "")}${item.source_url}`)
    : `${session.baseUrl.replace(/\/+$/, "")}/admin/matrixcore/drift-innboks`;

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 16, gap: 12 }} testID="screen-detail">
      <Text style={[styles.h1, { color: item.severity === "critical" ? "#b00020" : item.severity === "warning" ? "#b86e00" : "#1c5fb6" }]}>
        {item.title}
      </Text>
      <Text style={styles.meta}>{item.category ?? "system"} · {new Date(item.created_at).toLocaleString("nb-NO")}</Text>
      <Text style={styles.body}>{item.message}</Text>
      {item.metadata && Object.keys(item.metadata).length > 0 && (
        <View style={styles.metaBox}>
          <Text style={styles.metaTitle}>Metadata</Text>
          <Text style={styles.metaJson}>{JSON.stringify(item.metadata, null, 2)}</Text>
        </View>
      )}
      <Button title="Åpne i admin" onPress={() => Linking.openURL(adminUrl)} testID="button-open-admin" />
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1 }}><Button title="Snooze 1t" onPress={doSnooze} /></View>
        <View style={{ flex: 1 }}><Button title="Marker løst" color="#1f8a4c" onPress={doResolve} testID="button-resolve" /></View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fafafa" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  h1: { fontSize: 22, fontWeight: "700" },
  meta: { color: "#666" },
  body: { fontSize: 16, lineHeight: 22, color: "#222" },
  metaBox: { backgroundColor: "#fff", borderRadius: 8, padding: 12, borderWidth: 1, borderColor: "#eee" },
  metaTitle: { fontWeight: "600", marginBottom: 6 },
  metaJson: { fontFamily: "Courier", fontSize: 12, color: "#333" },
});
