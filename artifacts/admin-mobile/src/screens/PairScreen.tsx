// QR-skanner. Bytter QR-payload (JSON med { token, baseUrl, tenantId }) mot
// session-token via /api/mobile/drift-inbox/pair/confirm.
import { useEffect, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator, Button, Alert, TextInput } from "react-native";
import { BarCodeScanner, type BarCodeScannerResult } from "expo-barcode-scanner";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { confirmPair } from "../lib/api";
import { getOrCreateDeviceId, saveSession, type Session } from "../lib/session";

interface PairPayload {
  v: number;
  kind: "matrixcore-mobile-pair";
  token: string;
  baseUrl: string;
  tenantId: string;
  userId: string;
  expiresAt: string;
}

function parsePayload(data: string): PairPayload | null {
  try {
    const j = JSON.parse(data) as Partial<PairPayload>;
    if (j.kind === "matrixcore-mobile-pair" && j.token && j.baseUrl && j.tenantId) {
      return j as PairPayload;
    }
  } catch {
    /* not JSON */
  }
  return null;
}

export default function PairScreen({ onPaired }: { onPaired: (s: Session) => void }) {
  const [permission, setPermission] = useState<"unknown" | "granted" | "denied">("unknown");
  const [scanning, setScanning] = useState(true);
  const [working, setWorking] = useState(false);
  const [manualUrl, setManualUrl] = useState("");
  const [manualToken, setManualToken] = useState("");

  useEffect(() => {
    (async () => {
      const r = await BarCodeScanner.requestPermissionsAsync();
      setPermission(r.granted ? "granted" : "denied");
    })();
  }, []);

  async function handlePair(payload: PairPayload) {
    setWorking(true);
    try {
      const deviceId = await getOrCreateDeviceId();
      let pushToken: string | null = null;
      if (Device.isDevice) {
        const perm = await Notifications.getPermissionsAsync();
        const granted = perm.granted || (await Notifications.requestPermissionsAsync()).granted;
        if (granted) {
          try {
            const t = await Notifications.getDevicePushTokenAsync();
            pushToken = typeof t.data === "string" ? t.data : null;
          } catch { /* push valgfri ved paring */ }
        }
      }
      const os: "ios" | "android" | "web" =
        Device.osName?.toLowerCase().includes("ios") ? "ios"
        : Device.osName?.toLowerCase().includes("android") ? "android"
        : "web";
      const res = await confirmPair({
        baseUrl: payload.baseUrl,
        token: payload.token,
        deviceId,
        os,
        osVersion: Device.osVersion ?? undefined,
        appVersion: Constants.expoConfig?.version ?? "0.1.0",
        appBundleId: "com.matrixcore.admin.drift",
        pushToken,
        deviceName: Device.deviceName ?? undefined,
      });
      const session: Session = {
        token: res.sessionToken,
        baseUrl: payload.baseUrl,
        deviceId: res.deviceId,
        tenantId: res.tenantId,
      };
      await saveSession(session);
      onPaired(session);
    } catch (err) {
      Alert.alert("Kobling feilet", String((err as Error).message ?? err));
      setScanning(true);
    } finally {
      setWorking(false);
    }
  }

  function onScan(ev: BarCodeScannerResult) {
    if (!scanning || working) return;
    const payload = parsePayload(ev.data);
    if (!payload) return; // ignorer ukjente QR-er
    setScanning(false);
    handlePair(payload);
  }

  async function pairManually() {
    if (!manualUrl || !manualToken) {
      Alert.alert("Mangler felter", "Fyll inn base-URL og token.");
      return;
    }
    await handlePair({
      v: 1, kind: "matrixcore-mobile-pair",
      token: manualToken.trim(), baseUrl: manualUrl.trim(),
      tenantId: "", userId: "", expiresAt: "",
    });
  }

  if (permission === "unknown") return <Centered><ActivityIndicator /></Centered>;

  return (
    <View style={styles.root} testID="screen-pair">
      <Text style={styles.h1}>Koble til admin</Text>
      <Text style={styles.p}>Generer en QR-kode i admin-web under Drift → Innstillinger → Mobile enheter, og skann den her.</Text>
      {permission === "granted" ? (
        <View style={styles.scannerBox}>
          {scanning && !working ? (
            <BarCodeScanner
              onBarCodeScanned={onScan}
              style={StyleSheet.absoluteFillObject}
            />
          ) : (
            <View style={styles.workingBox}>
              <ActivityIndicator />
              <Text>Kobler til…</Text>
            </View>
          )}
        </View>
      ) : (
        <Text style={styles.warn}>Kamera-tilgang er ikke gitt. Bruk manuell innlogging under.</Text>
      )}

      <Text style={styles.h2}>Eller koble manuelt</Text>
      <TextInput
        placeholder="https://admin.dittfirma.no"
        value={manualUrl}
        onChangeText={setManualUrl}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
        testID="input-base-url"
      />
      <TextInput
        placeholder="Engangs-token fra admin-web"
        value={manualToken}
        onChangeText={setManualToken}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
        testID="input-pair-token"
      />
      <Button title="Koble til" onPress={pairManually} disabled={working} />
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={[styles.root, { alignItems: "center", justifyContent: "center" }]}>{children}</View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 20, gap: 12, backgroundColor: "#fafafa" },
  h1: { fontSize: 22, fontWeight: "700" },
  h2: { fontSize: 16, fontWeight: "600", marginTop: 12 },
  p: { color: "#444" },
  warn: { color: "#a06600" },
  scannerBox: { height: 280, borderRadius: 16, overflow: "hidden", backgroundColor: "#000" },
  workingBox: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", backgroundColor: "#222", gap: 8 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 12, backgroundColor: "#fff" },
});
