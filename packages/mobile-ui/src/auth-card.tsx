import { useState, type ReactNode } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
} from "react-native";
import { errorMessage } from "@lockkeep/core";
import { useTheme } from "./theme";
import { Card, InputField, PrimaryButton } from "./ui";

export function MobileAuthCard({
  title,
  subtitle,
  onLogin,
  onLoginMfa,
  onRegister,
  serverToggleLabel = "Configure server URL",
  hideServerLabel = "Hide server URL",
  renderServerConfig,
}: {
  title: string;
  subtitle: string;
  onLogin: (
    email: string,
    password: string,
  ) => Promise<{ mfaRequired: boolean; mfaToken?: string }>;
  onLoginMfa: (mfaToken: string, code: string) => Promise<void>;
  onRegister: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  serverToggleLabel?: string;
  hideServerLabel?: string;
  renderServerConfig?: () => ReactNode;
}) {
  const { colors } = useTheme();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      if (mfaToken) {
        await onLoginMfa(mfaToken, mfaCode.trim());
      } else if (mode === "login") {
        const res = await onLogin(email.trim(), password);
        if (res.mfaRequired && res.mfaToken) setMfaToken(res.mfaToken);
      } else {
        await onRegister(email.trim(), password, displayName.trim());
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
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.sub, { color: colors.textMuted }]}>{subtitle}</Text>

        <Card>
          {mfaToken ? (
            <>
              <InputField
                label="Verification code"
                value={mfaCode}
                onChangeText={setMfaCode}
                placeholder="123456 or recovery code"
              />
              <PrimaryButton
                title="Verify & Sign in"
                onPress={() => void submit()}
                loading={busy}
              />
              <PrimaryButton
                title="Back"
                variant="secondary"
                onPress={() => {
                  setMfaToken(null);
                  setMfaCode("");
                }}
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
                  placeholder="Ada Lovelace"
                />
              )}
              <InputField
                label="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                placeholder="you@example.com"
              />
              <InputField
                label="Account password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Minimum 8 characters"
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

        {renderServerConfig && (
          <>
            <PrimaryButton
              title={showServer ? hideServerLabel : serverToggleLabel}
              variant="secondary"
              onPress={() => setShowServer((s) => !s)}
            />
            {showServer && renderServerConfig()}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: "center", padding: 20, gap: 16 },
  title: { fontSize: 27, fontWeight: "700" },
  sub: { fontSize: 15, lineHeight: 21 },
});
