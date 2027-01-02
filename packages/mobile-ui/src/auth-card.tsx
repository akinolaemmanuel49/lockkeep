import { useState, type ReactNode } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { errorMessage } from "@lockkeep/core";
import { useTheme } from "./theme";
import { Card, InputField, PrimaryButton } from "./ui";

export function MobileAuthCard({
  title,
  subtitle,
  footerNote,
  onLogin,
  onLoginMfa,
  onRegister,
  serverToggleLabel = "Configure server URL",
  hideServerLabel = "Hide server URL",
  renderServerConfig,
}: {
  title: string;
  subtitle: string;
  footerNote?: string;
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
  const { colors, radiusSm } = useTheme();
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
        <Card>
          <View style={styles.brandRow}>
            <View
              style={[
                styles.brandMark,
                { backgroundColor: colors.accent, borderRadius: radiusSm },
              ]}
            >
              <Text style={[styles.brandGlyph, { color: colors.accentText }]}>
                LK
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.brandName, { color: colors.text }]}>
                {title}
              </Text>
              <Text style={[styles.brandSub, { color: colors.textMuted }]}>
                {subtitle}
              </Text>
            </View>
          </View>

          {!mfaToken && (
            <View
              style={[
                styles.tabs,
                {
                  backgroundColor: colors.surfaceAlt,
                  borderColor: colors.border,
                  borderRadius: radiusSm,
                },
              ]}
            >
              <Pressable
                onPress={() => setMode("login")}
                style={[
                  styles.tab,
                  {
                    backgroundColor:
                      mode === "login" ? colors.surface : "transparent",
                    borderRadius: radiusSm,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    { color: mode === "login" ? colors.text : colors.textMuted },
                  ]}
                >
                  Sign in
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setMode("register")}
                style={[
                  styles.tab,
                  {
                    backgroundColor:
                      mode === "register" ? colors.surface : "transparent",
                    borderRadius: radiusSm,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color:
                        mode === "register" ? colors.text : colors.textMuted,
                    },
                  ]}
                >
                  Create account
                </Text>
              </Pressable>
            </View>
          )}

          {mfaToken ? (
            <>
              <InputField
                label="Verification code"
                value={mfaCode}
                onChangeText={setMfaCode}
                placeholder="123456 or XXXXX-XXXXX"
              />
              <PrimaryButton
                title="Verify & sign in"
                onPress={() => void submit()}
                loading={busy}
              />
              <PrimaryButton
                title="Back to sign in"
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
                placeholder="At least 8 characters"
              />
              <PrimaryButton
                title={mode === "login" ? "Sign in" : "Create account"}
                onPress={() => void submit()}
                loading={busy}
              />
            </>
          )}

          {footerNote && (
            <Text style={[styles.footerNote, { color: colors.textSubtle }]}>
              {footerNote}
            </Text>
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
  container: { flexGrow: 1, justifyContent: "center", padding: 20, gap: 14 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  brandGlyph: { fontSize: 13, fontWeight: "800" },
  brandName: { fontSize: 17, fontWeight: "700" },
  brandSub: { fontSize: 12.5, lineHeight: 17 },
  tabs: {
    flexDirection: "row",
    borderWidth: 1,
    padding: 3,
    gap: 3,
  },
  tab: {
    flex: 1,
    paddingVertical: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  tabText: { fontSize: 13, fontWeight: "600" },
  footerNote: { fontSize: 11.5, textAlign: "center", paddingTop: 2 },
});
