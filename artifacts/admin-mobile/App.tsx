// MatrixCORE Drift-app. Eier:
//  - boot: hent session fra secure-store, ellers vis PairScreen
//  - to faner: Innboks (stack med detalj) + Innstillinger
//  - push: registrerer handler, ruter til detalj-skjerm ved tap
//  - badge: viser uleste-teller på Innboks-fanen

import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { NavigationContainer, type NavigationContainerRef } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Notifications from "expo-notifications";
import { loadSession, type Session } from "./src/lib/session";
import PairScreen from "./src/screens/PairScreen";
import InboxScreen from "./src/screens/InboxScreen";
import DetailScreen from "./src/screens/DetailScreen";
import SettingsScreen from "./src/screens/SettingsScreen";
import type { InboxStackParamList } from "./src/navigation";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

const Tab = createBottomTabNavigator();
const InboxStack = createNativeStackNavigator<InboxStackParamList>();

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [unread, setUnread] = useState(0);
  const navRef = useRef<NavigationContainerRef<Record<string, object | undefined>>>(null);

  useEffect(() => {
    (async () => {
      const s = await loadSession();
      setSession(s);
      setBooting(false);
    })();
  }, []);

  // Ruter push-tap til detalj-skjerm hvis data.driftInboxId er satt.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((res) => {
      const data = res.notification.request.content.data as Record<string, unknown>;
      const id = typeof data.driftInboxId === "string" ? data.driftInboxId
        : typeof data.id === "string" ? data.id : null;
      if (id && navRef.current) {
        navRef.current.navigate("Innboks" as never, {
          screen: "InboxDetail",
          params: { id },
        } as never);
      }
    });
    return () => sub.remove();
  }, []);

  const sessionInstance = session;
  const InboxNav = useMemo(() => {
    return function InboxNav() {
      if (!sessionInstance) return null;
      return (
        <InboxStack.Navigator>
          <InboxStack.Screen name="InboxList" options={{ title: "Drift-innboks" }}>
            {(p) => (
              <InboxScreen
                {...p}
                session={sessionInstance}
                onUnreadChange={setUnread}
              />
            )}
          </InboxStack.Screen>
          <InboxStack.Screen name="InboxDetail" options={{ title: "Varsel" }}>
            {(p) => <DetailScreen {...p} session={sessionInstance} />}
          </InboxStack.Screen>
        </InboxStack.Navigator>
      );
    };
  }, [sessionInstance]);

  if (booting) {
    return (
      <View style={styles.center}>
        <StatusBar style="auto" />
        <ActivityIndicator />
      </View>
    );
  }

  if (!session) {
    return (
      <View style={styles.root}>
        <StatusBar style="auto" />
        <PairScreen onPaired={setSession} />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navRef}>
      <StatusBar style="auto" />
      <Tab.Navigator>
        <Tab.Screen
          name="Innboks"
          component={InboxNav}
          options={{
            headerShown: false,
            tabBarBadge: unread > 0 ? unread : undefined,
          }}
        />
        <Tab.Screen name="Innstillinger">
          {() => (
            <SettingsScreen
              session={session}
              onLoggedOut={() => setSession(null)}
            />
          )}
        </Tab.Screen>
      </Tab.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fafafa" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
