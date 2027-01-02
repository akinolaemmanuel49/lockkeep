import { Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useSession } from "../context/session";
import { useVault } from "../context/vault";
import { useTheme } from "../theme";
import { Card, PrimaryButton } from "../components/ui";

export function SettingsScreen() {
  const { me, apiUrl, logout } = useSession();
  const { lock, biometricEnabled, disableBiometrics } = useVault();
  const { colors, dark, toggleDark, corners, setCorners } = useTheme();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={styles.container}
    >
      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>Account</Text>
        <Text style={{ color: colors.text }}>{me?.profile.displayName}</Text>
        <Text style={{ color: colors.textMuted }}>{me?.account.email}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Server: {apiUrl}
        </Text>
      </Card>

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>Appearance</Text>
        <View style={styles.row}>
          <Text style={{ color: colors.text, flex: 1 }}>Dark mode</Text>
          <Switch value={dark} onValueChange={toggleDark} />
        </View>
        <View style={styles.row}>
          <Text style={{ color: colors.text, flex: 1 }}>Sharp corners</Text>
          <Switch
            value={corners === "sharp"}
            onValueChange={(v) => setCorners(v ? "sharp" : "rounded")}
          />
        </View>
      </Card>

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>Security</Text>
        {biometricEnabled && (
          <PrimaryButton
            title="Disable Biometric Unlock"
            variant="secondary"
            onPress={() => {
              void disableBiometrics().then(() =>
                Alert.alert("Disabled", "Biometric key removed from SecureStore."),
              );
            }}
          />
        )}
        <PrimaryButton title="Lock Vault Now" variant="secondary" onPress={lock} />
        <PrimaryButton title="Sign Out" variant="danger" onPress={() => void logout()} />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  heading: { fontSize: 17, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});
