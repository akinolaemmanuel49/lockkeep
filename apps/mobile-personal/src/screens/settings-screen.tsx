import { useState } from "react";
import { Alert, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { errorMessage } from "@lockkeep/core";
import {
  AccountSecuritySection,
  Card,
  InputField,
  PrimaryButton,
  useTheme,
} from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";
import { useVault } from "../context/vault";

export function SettingsScreen() {
  const { me, client, account, profile, apiUrl, refreshMe, logout } =
    useSession();
  const {
    lock,
    biometricEnabled,
    disableBiometrics,
    rotateMasterPassword,
    resetVault,
    exportBackup,
    importBackup,
    busyStage,
  } = useVault();
  const { colors } = useTheme();

  const [curMaster, setCurMaster] = useState("");
  const [nextMaster, setNextMaster] = useState("");
  const [rotating, setRotating] = useState(false);

  const [backupPass, setBackupPass] = useState("");
  const [exporting, setExporting] = useState(false);

  const [importFormat, setImportFormat] = useState<"encrypted" | "json" | "csv">(
    "encrypted",
  );
  const [importText, setImportText] = useState("");
  const [importPass, setImportPass] = useState("");
  const [importing, setImporting] = useState(false);

  const [resetMaster, setResetMaster] = useState("");
  const [resetting, setResetting] = useState(false);

  const handleCopy = async (label: string, val: string) => {
    await Clipboard.setStringAsync(val);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("Copied", `${label} copied to clipboard.`);
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      await rotateMasterPassword(curMaster, nextMaster);
      setCurMaster("");
      setNextMaster("");
      Alert.alert("Rotated", "Master password rotated and vault re-encrypted.");
    } catch (err) {
      Alert.alert("Rotation failed", errorMessage(err));
    } finally {
      setRotating(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const json = await exportBackup(backupPass);
      setBackupPass("");
      await Share.share({
        title: "LockKeep Encrypted Vault Backup",
        message: json,
      });
    } catch (err) {
      Alert.alert("Export failed", errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    setImporting(true);
    try {
      const count = await importBackup(importText, importFormat, importPass);
      setImportText("");
      setImportPass("");
      Alert.alert("Imported", `Imported ${count} item(s) into your vault.`);
    } catch (err) {
      Alert.alert("Import failed", errorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const handleReset = () => {
    Alert.alert(
      "Reset Vault?",
      "This permanently erases all existing vault items and sets a new master password.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset Vault",
          style: "destructive",
          onPress: () => {
            setResetting(true);
            void resetVault(resetMaster)
              .then(() => {
                setResetMaster("");
                Alert.alert("Vault reset", "New empty vault initialized.");
              })
              .catch((err) => Alert.alert("Reset failed", errorMessage(err)))
              .finally(() => setResetting(false));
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
      <AccountSecuritySection
        client={client}
        account={account}
        profile={profile}
        onProfileUpdated={refreshMe}
        onCopy={(label, val) => void handleCopy(label, val)}
      />

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>
          Rotate Master Password
        </Text>
        <InputField
          label="Current master password"
          value={curMaster}
          onChangeText={setCurMaster}
          secureTextEntry
        />
        <InputField
          label="New master password"
          value={nextMaster}
          onChangeText={setNextMaster}
          secureTextEntry
          placeholder="At least 10 characters"
        />
        <PrimaryButton
          title="Rotate master password"
          onPress={() => void handleRotate()}
          loading={rotating}
        />
        {rotating && busyStage && (
          <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
            {busyStage}
          </Text>
        )}
      </Card>

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>
          Export Encrypted Backup
        </Text>
        <InputField
          label="Backup passphrase"
          value={backupPass}
          onChangeText={setBackupPass}
          secureTextEntry
          placeholder="At least 8 characters"
        />
        <PrimaryButton
          title="Export & Share Backup"
          variant="secondary"
          onPress={() => void handleExport()}
          loading={exporting}
        />
      </Card>

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>
          Import Vault Items
        </Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {(["encrypted", "json", "csv"] as const).map((fmt) => (
            <View key={fmt} style={{ flex: 1 }}>
              <PrimaryButton
                title={fmt.toUpperCase()}
                variant={importFormat === fmt ? "primary" : "secondary"}
                onPress={() => setImportFormat(fmt)}
              />
            </View>
          ))}
        </View>
        <InputField
          label="Paste backup JSON or CSV"
          value={importText}
          onChangeText={setImportText}
          multiline
        />
        {importFormat === "encrypted" && (
          <InputField
            label="Backup passphrase"
            value={importPass}
            onChangeText={setImportPass}
            secureTextEntry
          />
        )}
        <PrimaryButton
          title="Import items"
          variant="secondary"
          onPress={() => void handleImport()}
          loading={importing}
        />
      </Card>

      <Card>
        <Text style={[styles.heading, { color: colors.text }]}>Security</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Signed in as {me?.account.email} · {apiUrl}
        </Text>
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

      <Card>
        <Text style={[styles.heading, { color: colors.danger }]}>
          Danger Zone — Reset Vault
        </Text>
        <InputField
          label="New master password (erases existing items)"
          value={resetMaster}
          onChangeText={setResetMaster}
          secureTextEntry
        />
        <PrimaryButton
          title="Reset Vault"
          variant="danger"
          onPress={handleReset}
          loading={resetting}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  heading: { fontSize: 16, fontWeight: "700" },
});
