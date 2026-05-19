// MatrixCORE demo-app. Viser @matrixcore/mobile-sdk i bruk:
//   1. Registrerer device + push-token ved oppstart
//   2. Sjekker app-versjon-policy — viser tving-oppgrader hvis blokkert
//   3. Henter remote-config — bruker `home.banner_text`-flag
//   4. Lytter på deep-links og navigerer til riktig "skjerm"

import { useEffect, useState } from "react";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View, Button, Alert, Linking } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import * as ExpoLinking from "expo-linking";

import {
  createMobileClient,
  registerDevice,
  fetchRemoteConfig,
  checkAppVersion,
  parseDeepLink,
  track,
  type DeepLinkScreen,
} from "@matrixcore/mobile-sdk";

const extra = (Constants.expoConfig?.extra ?? {}) as {
  apiBaseUrl?: string;
  apiKey?: string;
  appBundleId?: string;
};

const client = createMobileClient({
  baseUrl: extra.apiBaseUrl ?? "https://demo.matrixcore.app",
  apiKey: extra.apiKey ?? "demo_key",
  appBundleId: extra.appBundleId ?? "com.matrixcore.demo",
  appVersion: Constants.expoConfig?.version ?? "1.0.0",
  os: Device.osName?.toLowerCase().includes("ios") ? "ios" : "android",
});

export default function App() {
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [versionStatus, setVersionStatus] = useState<string>("checking…");
  const [screen, setScreen] = useState<DeepLinkScreen | null>(null);

  // Boot-sekvens: device-registry → versjon-policy → remote-config.
  useEffect(() => {
    (async () => {
      try {
        // 1. Push-token (Expo wraps FCM+APNS for oss).
        let pushToken: string | null = null;
        if (Device.isDevice) {
          const perms = await Notifications.getPermissionsAsync();
          let granted = perms.granted;
          if (!granted) {
            const req = await Notifications.requestPermissionsAsync();
            granted = req.granted;
          }
          if (granted) {
            const token = await Notifications.getDevicePushTokenAsync();
            pushToken = typeof token.data === "string" ? token.data : null;
          }
        }

        // 2. Registrer device.
        const deviceId = await getOrCreateDeviceId();
        await registerDevice(client, {
          deviceId,
          pushToken,
          os: client.options.os ?? "ios",
          osVersion: Device.osVersion ?? undefined,
        });

        // 3. App-versjon-policy.
        const versionCheck = await checkAppVersion(client);
        setVersionStatus(`${versionCheck.action} (latest=${versionCheck.latest_version ?? "?"})`);
        if (versionCheck.action === "block" && versionCheck.upgrade_url) {
          Alert.alert(
            "Oppdatering kreves",
            versionCheck.message ?? "Du må oppdatere appen for å fortsette.",
            [{ text: "Åpne App Store", onPress: () => Linking.openURL(versionCheck.upgrade_url!) }],
            { cancelable: false },
          );
        }

        // 4. Remote-config.
        const cfg = await fetchRemoteConfig(client);
        setConfig(cfg.data);

        // 5. Tracking — boot-event.
        await track(client, { event: "app_opened", properties: { deviceId } });
      } catch (err) {
        Alert.alert("Boot failed", String(err));
      }
    })();
  }, []);

  // Deep-link-lytter.
  useEffect(() => {
    const sub = ExpoLinking.addEventListener("url", ({ url }) => {
      const match = parseDeepLink(url);
      if (match) setScreen(match.screen);
    });
    // Cold start deeplink.
    ExpoLinking.getInitialURL().then((url) => {
      if (!url) return;
      const match = parseDeepLink(url);
      if (match) setScreen(match.screen);
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={styles.container}>
      <StatusBar style="auto" />
      <Text style={styles.h1}>MatrixCORE demo</Text>
      <Text>Versjon: {versionStatus}</Text>
      <Text>Banner: {String(config["home.banner_text"] ?? "(ingen)")}</Text>
      <Text>Aktiv skjerm: {screen ? `${screen.name} ${JSON.stringify(screen.params)}` : "(start)"}</Text>
      <Button
        title="Test deep-link"
        onPress={() => Linking.openURL("matrixcore://order/test-123")}
      />
    </View>
  );
}

async function getOrCreateDeviceId(): Promise<string> {
  // I en faktisk app ville vi persistere via expo-secure-store. Demoen
  // bruker en in-memory id — godt nok for å vise SDK-flyten.
  const existing = (globalThis as { __deviceId?: string }).__deviceId;
  if (existing) return existing;
  const id = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  (globalThis as { __deviceId?: string }).__deviceId = id;
  return id;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, justifyContent: "center", gap: 12 },
  h1: { fontSize: 24, fontWeight: "bold" },
});
