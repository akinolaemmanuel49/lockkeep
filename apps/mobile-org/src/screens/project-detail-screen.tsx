import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import {
  canWriteSecrets,
  errorMessage,
  type SecretPath,
  type SecretVersionInfo,
} from "@lockkeep/core";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { useTheme } from "../theme";
import { Card, InputField, PrimaryButton } from "../components/ui";

const ENVS = ["all", "development", "staging", "production"];

export function ProjectDetailScreen({ projectSlug }: { projectSlug: string }) {
  const { clients } = useSession();
  const { current } = useOrgs();
  const { colors, radius } = useTheme();
  const orgSlug = current?.organization.slug;
  const canEdit = current ? canWriteSecrets(current.role) : false;

  const [env, setEnv] = useState("all");
  const [secrets, setSecrets] = useState<SecretPath[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<SecretPath | null>(null);
  const [revealedJson, setRevealedJson] = useState<string>("");
  const [versions, setVersions] = useState<SecretVersionInfo[]>([]);
  const [creating, setCreating] = useState(false);
  const [pathInput, setPathInput] = useState("");
  const [valueInput, setValueInput] = useState("");

  const load = useCallback(async () => {
    if (!orgSlug) return;
    setLoading(true);
    try {
      setSecrets(await clients.org.listSecrets(orgSlug, projectSlug));
    } finally {
      setLoading(false);
    }
  }, [clients, orgSlug, projectSlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredSecrets = useMemo(() => {
    if (env === "all") return secrets;
    return secrets.filter(
      (s) => s.path.startsWith(`${env}/`) || s.path.startsWith(`/${env}/`),
    );
  }, [secrets, env]);

  const openSecret = async (sec: SecretPath) => {
    if (!orgSlug) return;
    setSelected(sec);
    setRevealedJson("");
    setVersions([]);
    try {
      const [full, vers] = await Promise.all([
        clients.org.getSecret(orgSlug, projectSlug, sec.id),
        clients.org.listVersions(orgSlug, projectSlug, sec.id),
      ]);
      const formatted = JSON.stringify(full.data, null, 2);
      setRevealedJson(formatted);
      setValueInput(
        typeof full.data.value === "string" ? full.data.value : formatted,
      );
      setVersions(vers);
    } catch (err) {
      Alert.alert("Load secret failed", errorMessage(err));
    }
  };

  const copySecret = async (val: string) => {
    if (!val) return;
    await Clipboard.setStringAsync(val);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("Copied", "Secret value copied to clipboard.");
  };

  const createSecret = async () => {
    if (!orgSlug || !pathInput.trim()) return;
    const rawPath = pathInput.trim();
    const fullPath =
      env !== "all" && !rawPath.includes("/") ? `${env}/${rawPath}` : rawPath;
    let data: Record<string, unknown> = { value: valueInput };
    if (valueInput.trim().startsWith("{")) {
      try {
        data = JSON.parse(valueInput) as Record<string, unknown>;
      } catch {
        data = { value: valueInput };
      }
    }
    try {
      await clients.org.createSecret(orgSlug, projectSlug, {
        path: fullPath,
        data,
      });
      setCreating(false);
      setPathInput("");
      setValueInput("");
      await load();
    } catch (err) {
      Alert.alert("Create failed", errorMessage(err));
    }
  };

  const updateSecret = async () => {
    if (!orgSlug || !selected) return;
    let data: Record<string, unknown> = { value: valueInput };
    if (valueInput.trim().startsWith("{")) {
      try {
        data = JSON.parse(valueInput) as Record<string, unknown>;
      } catch {
        data = { value: valueInput };
      }
    }
    try {
      await clients.org.updateSecret(orgSlug, projectSlug, selected.id, {
        data,
      });
      setSelected(null);
      await load();
    } catch (err) {
      Alert.alert("Update failed", errorMessage(err));
    }
  };

  const deleteSecret = async (id: string) => {
    if (!orgSlug) return;
    try {
      await clients.org.deleteSecret(orgSlug, projectSlug, id);
      setSelected(null);
      await load();
    } catch (err) {
      Alert.alert("Delete failed", errorMessage(err));
    }
  };

  const rollback = async (version: number) => {
    if (!orgSlug || !selected) return;
    try {
      await clients.org.rollbackSecret(orgSlug, projectSlug, selected.id, version);
      setSelected(null);
      await load();
    } catch (err) {
      Alert.alert("Rollback failed", errorMessage(err));
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.envRow}
      >
        {ENVS.map((e) => (
          <Pressable
            key={e}
            onPress={() => setEnv(e)}
            style={[
              styles.chip,
              {
                backgroundColor: env === e ? colors.accent : colors.surface,
                borderColor: env === e ? colors.accent : colors.border,
                borderRadius: radius,
              },
            ]}
          >
            <Text style={{ color: env === e ? colors.accentText : colors.text, fontWeight: "600" }}>
              {e}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {canEdit && (
        <PrimaryButton
          title={`+ New Secret${env === "all" ? "" : ` (${env})`}`}
          onPress={() => {
            setPathInput("");
            setValueInput("");
            setCreating(true);
          }}
        />
      )}

      <FlatList
        data={filteredSecrets}
        keyExtractor={(s) => s.id}
        refreshing={loading}
        onRefresh={() => void load()}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        ListEmptyComponent={
          <Card>
            <Text style={{ color: colors.textMuted, textAlign: "center" }}>
              No secrets found.
            </Text>
          </Card>
        }
        renderItem={({ item }) => (
          <Card onPress={() => void openSecret(item)}>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
              {item.path}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              v{item.currentVersion} (latest v{item.latestVersion})
            </Text>
          </Card>
        )}
      />

      <Modal visible={creating} animationType="slide" onRequestClose={() => setCreating(false)}>
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.bg }}
          contentContainerStyle={{ padding: 20, gap: 14 }}
        >
          <Text style={[styles.modalTitle, { color: colors.text }]}>
            New Secret
          </Text>
          <InputField label="Path" value={pathInput} onChangeText={setPathInput} placeholder="DATABASE_URL" />
          <InputField label="Value (or JSON object)" value={valueInput} onChangeText={setValueInput} multiline />
          <PrimaryButton title="Save Secret" onPress={() => void createSecret()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setCreating(false)} />
        </ScrollView>
      </Modal>

      <Modal visible={selected !== null} animationType="slide" onRequestClose={() => setSelected(null)}>
        {selected && (
          <ScrollView
            style={{ flex: 1, backgroundColor: colors.bg }}
            contentContainerStyle={{ padding: 20, gap: 14 }}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              {selected.path}
            </Text>
            <Card>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                Current Value (v{selected.currentVersion})
              </Text>
              <Text selectable style={{ color: colors.text, fontSize: 14 }}>
                {revealedJson || "Loading..."}
              </Text>
              <PrimaryButton
                title="Copy Value"
                variant="secondary"
                onPress={() => void copySecret(revealedJson)}
              />
            </Card>
            {canEdit && (
              <>
                <InputField label="New value (or JSON)" value={valueInput} onChangeText={setValueInput} multiline />
                <PrimaryButton title="Save New Version" onPress={() => void updateSecret()} />
                <PrimaryButton
                  title="Delete Secret"
                  variant="danger"
                  onPress={() => void deleteSecret(selected.id)}
                />
              </>
            )}
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>
              Version History
            </Text>
            {versions.map((v) => (
              <Card key={v.version}>
                <Text style={{ color: colors.text, fontWeight: "600" }}>
                  Version {v.version} {v.destroyed ? "(destroyed)" : ""}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {new Date(v.createdAt).toLocaleString()}
                </Text>
                {canEdit && !v.destroyed && v.version !== selected.currentVersion && (
                  <PrimaryButton
                    title={`Rollback to v${v.version}`}
                    variant="secondary"
                    onPress={() => void rollback(v.version)}
                  />
                )}
              </Card>
            ))}
            <PrimaryButton title="Close" variant="secondary" onPress={() => setSelected(null)} />
          </ScrollView>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  envRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 },
  modalTitle: { fontSize: 22, fontWeight: "700" },
});
