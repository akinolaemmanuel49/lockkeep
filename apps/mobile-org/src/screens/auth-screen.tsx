import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
} from "react-native";
import { errorMessage } from "@lockkeep/core";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { useTheme } from "../theme";
import { Card, InputField, PrimaryButton } from "../components/ui";

export function AuthScreen() {
  const { login, loginMfa, register, personalUrl, orgUrl, updateUrls } =
    useSession();
  const { colors } = useTheme();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [pUrlInput, setPUrlInput] = useState(personalUrl);
  const [oUrlInput, setOUrlInput] = useState(orgUrl);
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      if (mfaToken) {
        await loginMfa(mfaToken, mfaCode.trim());
      } else if (mode === "login") {
        const res = await login(email.trim(), password);
        if (res.mfaRequired && res.mfaToken) setMfaToken(res.mfaToken);
      } else {
        await register(email.trim(), password, displayName.trim());
      }
    } catch (err) {
      Alert.alert("Authentication failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={[styles.title, { color: colors.text }]}>
          LockKeep Organizations
        </Text>
        <Text style={[styles.sub, { color: colors.textMuted }]}>
          Shared team secrets, role-gated access, and versioned audit history.
        </Text>
        <Card>
          {mfaToken ? (
            <>
              <InputField
                label="Verification code"
                value={mfaCode}
                onChangeText={setMfaCode}
              />
              <PrimaryButton
                title="Verify & Sign in"
                onPress={() => void submit()}
                loading={busy}
              />
              <PrimaryButton
                title="Back"
                variant="secondary"
                onPress={() => setMfaToken(null)}
              />
            </>
          ) : (
            <>
              {mode === "register" && (
                <InputField
                  label="Display name"
                  value={displayName}
                  onChangeText={setDisplayName}
                  autoCapitalize="words"
                />
              )}
              <InputField
                label="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
              />
              <InputField
                label="Account password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />
              <PrimaryButton
                title={mode === "login" ? "Sign in" : "Create account"}
                onPress={() => void submit()}
                loading={busy}
              />
              <PrimaryButton
                title={
                  mode === "login"
                    ? "Need an account? Register"
                    : "Already have an account? Sign in"
                }
                variant="secondary"
                onPress={() =>
                  setMode((m) => (m === "login" ? "register" : "login"))
                }
              />
            </>
          )}
        </Card>
        <PrimaryButton
          title={showServer ? "Hide server URLs" : "Configure server URLs"}
          variant="secondary"
          onPress={() => setShowServer((s) => !s)}
        />
        {showServer && (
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
      </ScrollView>
    </KeyboardAvoidingView>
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
