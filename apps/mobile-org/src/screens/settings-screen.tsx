import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { canDeleteOrg, canManageOrg, errorMessage } from "@lockkeep/core";
import {
  AccountSecuritySection,
  Card,
  InputField,
  PrimaryButton,
  useTheme,
} from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";

export function SettingsScreen() {
  const {
    me,
    clients,
    account,
    profile,
    personalUrl,
    orgUrl,
    biometricReady,
    biometricLock,
    toggleBiometricLock,
    refreshMe,
    logout,
  } = useSession();
  const { current, invites, acceptInvite, declineInvite, reload } = useOrgs();
  const { colors } = useTheme();

  const slug = current?.organization.slug;
  const canManage = current ? canManageOrg(current.role) : false;
  const isOwner = current ? canDeleteOrg(current.role) : false;

  const [orgName, setOrgName] = useState(current?.organization.name ?? "");
  const [savingOrg, setSavingOrg] = useState(false);
  const [rewrapping, setRewrapping] = useState(false);

  useEffect(() => {
    setOrgName(current?.organization.name ?? "");
  }, [current?.organization.name]);

  const copy = async (label: string, val: string) => {
    await Clipboard.setStringAsync(val);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("Copied", `${label} copied to clipboard.`);
  };

  const renameOrg = async () => {
    if (!slug || !orgName.trim()) return;
    setSavingOrg(true);
    try {
      await clients.org.updateOrg(slug, { name: orgName.trim() });
      await reload();
      Alert.alert("Saved", "Organization renamed.");
    } catch (err) {
      Alert.alert("Rename failed", errorMessage(err));
    } finally {
      setSavingOrg(false);
    }
  };

  const rewrapSecrets = async () => {
    if (!slug) return;
    setRewrapping(true);
    try {
      const res = await clients.org.rewrapOrgSecrets(slug);
      Alert.alert(
        "Rewrap Complete",
        `Rewrapped ${res.versionsRewrapped} secret versions and ${res.syncTargetsRewrapped} sync targets (key v${res.currentKeyVersion}).`,
      );
    } catch (err) {
      Alert.alert("Rewrap failed", errorMessage(err));
    } finally {
      setRewrapping(false);
    }
  };

  const deleteOrg = () => {
    if (!slug || !current) return;
    Alert.alert(
      "Delete Organization?",
      `Permanently delete ${current.organization.name} and all projects/secrets?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void clients.org
              .deleteOrg(slug)
              .then(reload)
              .catch((e) => Alert.alert("Delete failed", errorMessage(e)));
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={styles.container}
    >
      {current && canManage && (
        <Card>
          <Text style={[styles.heading, { color: colors.text }]}>
            Organization Settings
          </Text>
          <Text style={{ color: colors.accent, fontWeight: "600" }}>
            {current.organization.name} ({current.role})
          </Text>
          <InputField
            label="Organization name"
            value={orgName}
            onChangeText={setOrgName}
            autoCapitalize="words"
          />
          <PrimaryButton
            title="Rename organization"
            onPress={() => void renameOrg()}
            loading={savingOrg}
          />
          <PrimaryButton
            title="Rewrap org secrets"
            variant="secondary"
            onPress={() => void rewrapSecrets()}
            loading={rewrapping}
          />
          {isOwner && (
            <PrimaryButton
              title="Delete Organization"
              variant="danger"
              onPress={deleteOrg}
            />
          )}
        </Card>
      )}

      {invites.length > 0 && (
        <Card>
          <Text style={[styles.heading, { color: colors.text }]}>
            Pending Invites ({invites.length})
          </Text>
          {invites.map((inv) => (
            <View key={inv.id} style={{ gap: 6 }}>
              <Text style={{ color: colors.text, fontWeight: "600" }}>
                {inv.orgName} ({inv.role})
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <PrimaryButton title="Accept" onPress={() => void acceptInvite(inv.id)} />
                </View>
                <View style={{ flex: 1 }}>
                  <PrimaryButton title="Decline" variant="secondary" onPress={() => void declineInvite(inv.id)} />
                </View>
              </View>
            </View>
          ))}
        </Card>
      )}

      <AccountSecuritySection
        client={clients.personal}
        account={account}
        profile={profile}
        onProfileUpdated={refreshMe}
        onCopy={(label, val) => void copy(label, val)}
      />

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>App Security</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Signed in as {me?.account.email}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
          Auth: {personalUrl}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
          Org: {orgUrl}
        </Text>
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
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  heading: { fontSize: 16, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});
