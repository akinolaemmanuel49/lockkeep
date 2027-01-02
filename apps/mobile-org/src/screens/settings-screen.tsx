import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { useTheme } from "../theme";
import { Card, PrimaryButton } from "../components/ui";

export function SettingsScreen() {
  const {
    me,
    personalUrl,
    orgUrl,
    biometricReady,
    biometricLock,
    toggleBiometricLock,
    logout,
  } = useSession();
  const { current } = useOrgs();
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
        {current && (
          <Text style={{ color: colors.accent, fontWeight: "600" }}>
            Current Org: {current.organization.name} ({current.role})
          </Text>
        )}
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Auth API: {personalUrl}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Org API: {orgUrl}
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
        {biometricReady && (
          <View style={styles.row}>
            <Text style={{ color: colors.text, flex: 1 }}>
              Require Face ID / Biometrics on launch
            </Text>
            <Switch
              value={biometricLock}
              onValueChange={(v) => void toggleBiometricLock(v)}
            />
          </View>
        )}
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
