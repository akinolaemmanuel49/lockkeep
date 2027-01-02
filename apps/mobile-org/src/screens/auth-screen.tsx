import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text } from "react-native";
import {
  Card,
  InputField,
  MobileAuthCard,
  PrimaryButton,
  useTheme,
} from "@lockkeep/mobile-ui";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";

export function AuthScreen() {
  const { login, loginMfa, register, personalUrl, orgUrl, updateUrls } =
    useSession();
  const [pUrlInput, setPUrlInput] = useState(personalUrl);
  const [oUrlInput, setOUrlInput] = useState(orgUrl);

  return (
    <MobileAuthCard
      title="LockKeep Organizations"
      subtitle="Sign in or create an account"
      footerNote="Server-sealed at rest · Role-gated · Audited"
      serverToggleLabel="Configure server URLs"
      hideServerLabel="Hide server URLs"
      onLogin={login}
      onLoginMfa={loginMfa}
      onRegister={register}
      renderServerConfig={() => (
        <Card>
          <InputField
            label="Personal Auth API URL"
            value={pUrlInput}
            onChangeText={setPUrlInput}
          />
          <InputField
            label="Organizations API URL"
            value={oUrlInput}
            onChangeText={setOUrlInput}
          />
          <PrimaryButton
            title="Save URLs"
            onPress={() => {
              void updateUrls(pUrlInput, oUrlInput).catch((err) =>
                Alert.alert("Invalid URL", errorMessage(err)),
              );
            }}
          />
        </Card>
      )}
    />
  );
}

export function BiometricGateScreen() {
  const { unlockBiometric, logout, me } = useSession();
  const { colors } = useTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={styles.container}
    >
      <Text style={[styles.title, { color: colors.text }]}>
        Verify Identity
      </Text>
      <Text style={[styles.sub, { color: colors.textMuted }]}>
        Signed in as {me?.account.email}
      </Text>
      <Card>
        <PrimaryButton
          title="Unlock with Face ID / Biometrics"
          onPress={() => void unlockBiometric()}
        />
        <PrimaryButton
          title="Sign out"
          variant="secondary"
          onPress={() => void logout()}
        />
      </Card>
    </ScrollView>
  );
}

export function NoOrgScreen() {
  const { createOrg, invites, acceptInvite, declineInvite } = useOrgs();
  const { logout } = useSession();
  const { colors } = useTheme();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await createOrg(name.trim());
    } catch (err) {
      Alert.alert("Create failed", errorMessage(err));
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
        Create or Join an Organization
      </Text>
      <Card>
        <InputField
          label="Organization name"
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          placeholder="Acme Engineering"
        />
        <PrimaryButton
          title="Create Organization"
          onPress={() => void create()}
          loading={busy}
        />
      </Card>
      {invites.map((inv) => (
        <Card key={inv.id}>
          <Text style={{ color: colors.text, fontWeight: "700" }}>
            Invite to {inv.orgName} ({inv.role})
          </Text>
          <PrimaryButton
            title="Accept"
            onPress={() => void acceptInvite(inv.id)}
          />
          <PrimaryButton
            title="Decline"
            variant="secondary"
            onPress={() => void declineInvite(inv.id)}
          />
        </Card>
      ))}
      <PrimaryButton
        title="Sign out"
        variant="secondary"
        onPress={() => void logout()}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: "center", padding: 20, gap: 16 },
  title: { fontSize: 26, fontWeight: "700" },
  sub: { fontSize: 15, lineHeight: 21 },
});
