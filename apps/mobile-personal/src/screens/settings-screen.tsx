import { Alert, ScrollView, StyleSheet, Text } from "react-native";
import { AppearanceCard, Card, PrimaryButton, useTheme } from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";
import { useVault } from "../context/vault";

export function SettingsScreen() {
  const { me, apiUrl, logout } = useSession();
  const { lock, biometricEnabled, disableBiometrics } = useVault();
  const { colors } = useTheme();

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

      <AppearanceCard />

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
});
