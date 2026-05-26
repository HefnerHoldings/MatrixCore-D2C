// Innboks-liste med pull-to-refresh og sveip-handlinger (snooze/resolve).
import { useCallback, useEffect, useState } from "react";
import { View, Text, FlatList, RefreshControl, StyleSheet, Pressable, Alert } from "react-native";
import { Swipeable, GestureHandlerRootView } from "react-native-gesture-handler";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { api, type DriftItem } from "../lib/api";
import type { Session } from "../lib/session";
import type { InboxStackParamList } from "../navigation";

type Props = NativeStackScreenProps<InboxStackParamList, "InboxList"> & {
  session: Session;
  onUnreadChange: (n: number) => void;
};

function sevColor(s: DriftItem["severity"]): string {
  return s === "critical" ? "#b00020" : s === "warning" ? "#b86e00" : "#1c5fb6";
}

function fmtAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "nå";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} t`;
  return `${Math.floor(h / 24)} d`;
}

export default function InboxScreen({ navigation, session, onUnreadChange }: Props) {
  const [items, setItems] = useState<DriftItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.list(session, "unread");
      setItems(res.items);
      onUnreadChange(res.unread);
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setLoading(false);
    }
  }, [session, onUnreadChange]);

  useEffect(() => { load(); }, [load]);

  async function doSnooze(item: DriftItem) {
    try {
      await api.snooze(session, item.id, 1);
      setItems((cur) => cur.filter((i) => i.id !== item.id));
    } catch (err) {
      Alert.alert("Snooze feilet", String((err as Error).message ?? err));
    }
  }
  async function doResolve(item: DriftItem) {
    try {
      await api.resolve(session, item.id);
      setItems((cur) => cur.filter((i) => i.id !== item.id));
    } catch (err) {
      Alert.alert("Marker løst feilet", String((err as Error).message ?? err));
    }
  }

  function renderItem({ item }: { item: DriftItem }) {
    return (
      <Swipeable
        renderLeftActions={() => (
          <View style={[styles.swipeAction, { backgroundColor: "#1c5fb6" }]}>
            <Text style={styles.swipeText}>Snooze 1t</Text>
          </View>
        )}
        renderRightActions={() => (
          <View style={[styles.swipeAction, { backgroundColor: "#1f8a4c" }]}>
            <Text style={styles.swipeText}>Løst</Text>
          </View>
        )}
        onSwipeableOpen={(dir) => {
          if (dir === "left") doSnooze(item);
          else if (dir === "right") doResolve(item);
        }}
      >
        <Pressable
          style={styles.row}
          onPress={() => navigation.navigate("InboxDetail", { id: item.id })}
          testID={`row-drift-${item.id}`}
        >
          <View style={[styles.stripe, { backgroundColor: sevColor(item.severity) }]} />
          <View style={{ flex: 1, paddingVertical: 12, paddingHorizontal: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{item.title}</Text>
              {(item.groupCount ?? 1) > 1 && (
                <View
                  style={[styles.groupBadge, { backgroundColor: sevColor(item.severity) }]}
                  testID={`badge-group-${item.id}`}
                >
                  <Text style={styles.groupBadgeText}>{item.groupCount}×</Text>
                </View>
              )}
            </View>
            <Text style={styles.meta} numberOfLines={1}>
              {(item.category ?? "system")} · {fmtAgo(item.createdAt)}
              {(item.groupCount ?? 1) > 1 ? ` · ${item.groupCount} varsler gruppert` : ""}
            </Text>
            <Text style={styles.body} numberOfLines={2}>{item.body}</Text>
          </View>
        </Pressable>
      </Swipeable>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <FlatList
        data={items}
        keyExtractor={(it) => it.id}
        renderItem={renderItem}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{error ? "Kunne ikke hente innboks" : "Ingen uleste varsler"}</Text>
            <Text style={styles.emptyBody}>{error ?? "Du er à jour. Sveip ned for å oppdatere."}</Text>
          </View>
        }
        testID="list-inbox"
      />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#eee" },
  stripe: { width: 4 },
  title: { fontWeight: "600", fontSize: 15 },
  meta: { color: "#666", fontSize: 12, marginTop: 2 },
  body: { color: "#222", marginTop: 4 },
  empty: { padding: 32, alignItems: "center" },
  emptyTitle: { fontSize: 16, fontWeight: "600", marginBottom: 6 },
  emptyBody: { color: "#666", textAlign: "center" },
  swipeAction: { justifyContent: "center", alignItems: "center", width: 100 },
  swipeText: { color: "#fff", fontWeight: "600" },
  groupBadge: {
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginLeft: 6,
  },
  groupBadgeText: { color: "#fff", fontSize: 11, fontWeight: "700" },
});
