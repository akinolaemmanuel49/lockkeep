import { useEffect, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import {
  errorMessage,
  type Account,
  type MFASetupResult,
  type PersonalClient,
  type Profile,
} from "@lockkeep/core";
import { useTheme } from "./theme";
import { Card, InputField, PrimaryButton } from "./ui";

export function AccountSecuritySection({
  client,
  account,
  profile,
  onProfileUpdated,
  onCopy,
}: {
  client: PersonalClient;
  account: Account | null;
  profile: Profile | null;
  onProfileUpdated: () => Promise<unknown>;
  onCopy?: (label: string, value: string) => void;
}) {
  const { colors, radiusSm } = useTheme();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPw, setChangingPw] = useState(false);

  const [mfaSetup, setMfaSetup] = useState<MFASetupResult | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePw, setDisablePw] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.displayName ?? "");
    setAvatarUrl(profile?.avatarUrl ?? "");
  }, [profile?.displayName, profile?.avatarUrl]);

  const saveProfile = async () => {
    if (!displayName.trim()) {
      Alert.alert("Name required", "Display name cannot be empty.");
      return;
    }
    setSavingProfile(true);
    try {
      await client.updateMe({
        displayName: displayName.trim(),
        avatarUrl: avatarUrl.trim(),
      });
      await onProfileUpdated();
      Alert.alert("Saved", "Profile updated.");
    } catch (err) {
      Alert.alert("Profile update failed", errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    if (newPassword.length < 8) {
      Alert.alert("Too short", "New password must be at least 8 characters.");
      return;
    }
    setChangingPw(true);
    try {
      await client.changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      Alert.alert("Updated", "Account password changed.");
    } catch (err) {
      Alert.alert("Password change failed", errorMessage(err));
    } finally {
      setChangingPw(false);
    }
  };

  const startMfa = async () => {
    setMfaBusy(true);
    try {
      const res = await client.setupMfa();
      setMfaSetup(res);
      setRecoveryCodes(null);
    } catch (err) {
      Alert.alert("2FA setup failed", errorMessage(err));
    } finally {
      setMfaBusy(false);
    }
  };

  const enableMfa = async () => {
    setMfaBusy(true);
    try {
      const res = await client.enableMfa(mfaCode.trim());
      setRecoveryCodes(res.recoveryCodes);
      setMfaSetup(null);
      setMfaCode("");
      await onProfileUpdated();
    } catch (err) {
      Alert.alert("Verification failed", errorMessage(err));
    } finally {
      setMfaBusy(false);
    }
  };

  const disableMfa = async () => {
    setMfaBusy(true);
    try {
      await client.disableMfa({
        password: disablePw,
        code: disableCode.trim(),
      });
      setDisablePw("");
      setDisableCode("");
      setRecoveryCodes(null);
      await onProfileUpdated();
      Alert.alert("Disabled", "Two-factor authentication has been disabled.");
    } catch (err) {
      Alert.alert("Disable 2FA failed", errorMessage(err));
    } finally {
      setMfaBusy(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>Profile</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
          {account?.email}
        </Text>
        <InputField
          label="Display name"
          value={displayName}
          onChangeText={setDisplayName}
          autoCapitalize="words"
        />
        <InputField
          label="Avatar URL (optional)"
          value={avatarUrl}
          onChangeText={setAvatarUrl}
          placeholder="https://..."
          keyboardType="url"
        />
        <PrimaryButton
          title="Save profile"
          onPress={() => void saveProfile()}
          loading={savingProfile}
        />
      </Card>

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>
          Account Password
        </Text>
        <InputField
          label="Current password"
          value={currentPassword}
          onChangeText={setCurrentPassword}
          secureTextEntry
        />
        <InputField
          label="New password"
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          placeholder="At least 8 characters"
        />
        <PrimaryButton
          title="Update account password"
          onPress={() => void changePassword()}
          loading={changingPw}
        />
      </Card>

      <Card>
        <View style={styles.rowBetween}>
          <Text style={[styles.heading, { color: colors.text }]}>
            Two-Factor Authentication
          </Text>
          <View
            style={[
              styles.badge,
              {
                backgroundColor: account?.totpEnabled
                  ? colors.successWeak
                  : colors.surfaceAlt,
                borderColor: account?.totpEnabled
                  ? colors.success
                  : colors.border,
                borderRadius: radiusSm,
              },
            ]}
          >
            <Text
              style={{
                color: account?.totpEnabled ? colors.success : colors.textMuted,
                fontSize: 11,
                fontWeight: "700",
              }}
            >
              {account?.totpEnabled ? "ENABLED" : "OFF"}
            </Text>
          </View>
        </View>

        {recoveryCodes && (
          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.warning, fontWeight: "600", fontSize: 13 }}>
              Save these recovery codes somewhere safe:
            </Text>
            <Text
              selectable
              style={{
                color: colors.text,
                fontFamily: "monospace",
                fontSize: 13,
                backgroundColor: colors.surfaceAlt,
                padding: 10,
                borderRadius: radiusSm,
              }}
            >
              {recoveryCodes.join("\n")}
            </Text>
            {onCopy && (
              <PrimaryButton
                title="Copy recovery codes"
                variant="secondary"
                onPress={() => onCopy("Recovery codes", recoveryCodes.join("\n"))}
              />
            )}
          </View>
        )}

        {!account?.totpEnabled ? (
          mfaSetup ? (
            <View style={{ gap: 10 }}>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                Add this secret key to your authenticator app:
              </Text>
              <Text
                selectable
                style={{
                  color: colors.text,
                  fontFamily: "monospace",
                  fontSize: 13,
                  backgroundColor: colors.surfaceAlt,
                  padding: 10,
                  borderRadius: radiusSm,
                }}
              >
                {mfaSetup.secret}
              </Text>
              {onCopy && (
                <PrimaryButton
                  title="Copy 2FA secret"
                  variant="secondary"
                  onPress={() => onCopy("2FA secret", mfaSetup.secret)}
                />
              )}
              <InputField
                label="6-digit verification code"
                value={mfaCode}
                onChangeText={setMfaCode}
                keyboardType="number-pad"
                placeholder="123456"
              />
              <PrimaryButton
                title="Verify & enable 2FA"
                onPress={() => void enableMfa()}
                loading={mfaBusy}
              />
              <PrimaryButton
                title="Cancel"
                variant="secondary"
                onPress={() => setMfaSetup(null)}
              />
            </View>
          ) : (
            <PrimaryButton
              title="Set up 2FA"
              onPress={() => void startMfa()}
              loading={mfaBusy}
            />
          )
        ) : (
          <View style={{ gap: 10 }}>
            <InputField
              label="Account password"
              value={disablePw}
              onChangeText={setDisablePw}
              secureTextEntry
            />
            <InputField
              label="Authenticator or recovery code"
              value={disableCode}
              onChangeText={setDisableCode}
            />
            <PrimaryButton
              title="Disable 2FA"
              variant="danger"
              onPress={() => void disableMfa()}
              loading={mfaBusy}
            />
          </View>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: "700" },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  badge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
});
