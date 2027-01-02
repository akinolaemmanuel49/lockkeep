import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import {
  Card,
  InputField,
  MobileAuthCard,
  PrimaryButton,
  useTheme,
} from "@lockkeep/mobile-ui";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../context/session";
import { useVault } from "../context/vault";

export function AuthScreen() {
  const { login, loginMfa, register, apiUrl, updateApiUrl } = useSession();
  const [serverInput, setServerInput] = useState(apiUrl);

  return (
    <MobileAuthCard
      title="LockKeep Personal"
      subtitle="Sign in to your vault"
      footerNote="Zero-knowledge by design"
      onLogin={login}
      onLoginMfa={loginMfa}
      onRegister={register}
      renderServerConfig={() => (
        <Card>
          <InputField
            label="Personal API URL"
            value={serverInput}
            onChangeText={setServerInput}
            keyboardType="url"
          />
          <PrimaryButton
            title="Save Server URL"
            onPress={() => {
              void updateApiUrl(serverInput).catch((err) =>
                Alert.alert("Invalid URL", errorMessage(err)),
              );
            }}
          />
        </Card>
      )}
    />
  );
}

export function OnboardingScreen() {
  const { setupNewVault, biometricReady, busyStage } = useVault();
  const { logout } = useSession();
  const { colors } = useTheme();
  const [master, setMaster] = useState("");
  const [confirm, setConfirm] = useState("");
  const [enableBio, setEnableBio] = useState(biometricReady);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (master.length < 10) {
      Alert.alert("Weak master password", "Use at least 10 characters.");
      return;
    }
    if (master !== confirm) {
      Alert.alert("Mismatch", "Master passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await setupNewVault(master, enableBio);
    } catch (err) {
      Alert.alert("Setup failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.title, { color: colors.text }]}>
        Create Master Password
      </Text>
      <Text style={[styles.sub, { color: colors.textMuted }]}>
        Your master password derives your AES-256-GCM key locally. It is never
        sent to the server.
      </Text>
      <Card>
        <InputField
          label="Master password"
          value={master}
          onChangeText={setMaster}
          secureTextEntry
        />
        <InputField
          label="Confirm master password"
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry
        />
        {biometricReady && (
          <View style={styles.row}>
            <Text style={{ color: colors.text, flex: 1 }}>
              Enable Face ID / Biometric unlock
            </Text>
            <Switch value={enableBio} onValueChange={setEnableBio} />
          </View>
        )}
        <PrimaryButton
          title="Initialize Vault"
          onPress={() => void submit()}
          loading={busy}
        />
        {busy && busyStage && (
          <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: "center" }}>
            {busyStage}
          </Text>
        )}
        <PrimaryButton
          title="Sign out"
          variant="secondary"
          onPress={() => void logout()}
        />
      </Card>
    </ScrollView>
  );
}

export function UnlockScreen() {
  const {
    unlockWithPassword,
    unlockWithBiometrics,
    biometricReady,
    biometricEnabled,
    busyStage,
  } = useVault();
  const { me, logout } = useSession();
  const { colors } = useTheme();
  const [master, setMaster] = useState("");
  const [enableBio, setEnableBio] = useState(biometricEnabled);
  const [busy, setBusy] = useState(false);

  const unlock = async () => {
    setBusy(true);
    try {
      await unlockWithPassword(master, enableBio);
    } catch (err) {
      Alert.alert("Unlock failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const tryBio = async () => {
    setBusy(true);
    try {
      const ok = await unlockWithBiometrics();
      if (!ok) {
        Alert.alert("Biometric unlock", "Could not unlock with biometrics.");
      }
    } catch (err) {
      Alert.alert("Unlock failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.title, { color: colors.text }]}>Unlock Vault</Text>
      <Text style={[styles.sub, { color: colors.textMuted }]}>
        Signed in as {me?.account.email}
      </Text>
      <Card>
        {biometricEnabled && (
          <PrimaryButton
            title="Unlock with Face ID / Biometrics"
            onPress={() => void tryBio()}
            loading={busy}
          />
        )}
        <InputField
          label="Master password"
          value={master}
          onChangeText={setMaster}
          secureTextEntry
        />
        {biometricReady && !biometricEnabled && (
          <View style={styles.row}>
            <Text style={{ color: colors.text, flex: 1 }}>
              Remember key with Biometrics
            </Text>
            <Switch value={enableBio} onValueChange={setEnableBio} />
          </View>
        )}
        <PrimaryButton
          title="Unlock"
          onPress={() => void unlock()}
          loading={busy}
        />
        {busy && busyStage && (
          <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: "center" }}>
            {busyStage}
          </Text>
        )}
        <PrimaryButton
          title="Sign out"
          variant="secondary"
          onPress={() => void logout()}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: "center", padding: 20, gap: 16 },
  title: { fontSize: 28, fontWeight: "700" },
  sub: { fontSize: 15, lineHeight: 21 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});
