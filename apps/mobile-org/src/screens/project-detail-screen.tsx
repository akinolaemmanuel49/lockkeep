import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import {
  canManageOrg,
  canWriteSecrets,
  errorMessage,
  type KeyKind,
  type SecretDiff,
  type SecretPath,
  type SecretVersionInfo,
  type SecretView,
} from "@lockkeep/core";
import { Card, InputField, PrimaryButton, truncateText, useTheme } from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { ProjectCISection } from "./project-ci-section";

const ENVS = ["all", "development", "staging", "production"];

interface KV {
  key: string;
  value: string;
  kind: KeyKind;
}

function toRows(
  data: Record<string, unknown>,
  keyTypes?: Record<string, KeyKind>,
): KV[] {
  const rows = Object.entries(data).map(([key, value]) => ({
    key,
    value: typeof value === "string" ? value : JSON.stringify(value, null, 2),
    kind: (keyTypes?.[key] === "env" ? "env" : "secret") as KeyKind,
  }));
  return rows.length ? rows : [{ key: "", value: "", kind: "secret" }];
}

function fromRows(rows: KV[]): {
  data: Record<string, unknown>;
  keyTypes: Record<string, KeyKind>;
} {
  const data: Record<string, unknown> = {};
  const keyTypes: Record<string, KeyKind> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (key) {
      data[key] = row.value;
      keyTypes[key] = row.kind;
    }
  }
  return { data, keyTypes };
}

function parseDotenvLines(raw: string): KV[] {
  const rows: KV[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    rows.push({ key, value, kind: "secret" });
  }
  return rows;
}

function KVEditor({
  rows,
  onChange,
}: {
  rows: KV[];
  onChange: (next: KV[]) => void;
}) {
  const { colors, radiusSm } = useTheme();
  const updateRow = (idx: number, patch: Partial<KV>) => {
    onChange(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  return (
    <View style={{ gap: 10 }}>
      {rows.map((row, idx) => (
        <Card key={idx}>
          <View style={styles.rowBetween}>
            <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "600" }}>
              KEY #{idx + 1}
            </Text>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {(["secret", "env"] as KeyKind[]).map((k) => {
                const active = row.kind === k;
                return (
                  <Pressable
                    key={k}
                    onPress={() => updateRow(idx, { kind: k })}
                    style={[
                      styles.badgeBtn,
                      {
                        backgroundColor: active ? colors.accentWeak : colors.surfaceAlt,
                        borderColor: active ? colors.accent : colors.border,
                        borderRadius: radiusSm,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? colors.accent : colors.textMuted,
                        fontSize: 11,
                        fontWeight: "700",
                      }}
                    >
                      {k.toUpperCase()}
                    </Text>
                  </Pressable>
                );
              })}
              {rows.length > 1 && (
                <Pressable
                  onPress={() => onChange(rows.filter((_, i) => i !== idx))}
                  style={[
                    styles.badgeBtn,
                    {
                      backgroundColor: colors.dangerWeak,
                      borderColor: colors.danger,
                      borderRadius: radiusSm,
                    },
                  ]}
                >
                  <Text style={{ color: colors.danger, fontSize: 11, fontWeight: "700" }}>
                    ×
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
          <TextInput
            value={row.key}
            onChangeText={(key) => updateRow(idx, { key })}
            placeholder="DATABASE_URL"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="characters"
            style={[
              styles.monoInput,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
                color: colors.text,
                borderRadius: radiusSm,
              },
            ]}
          />
          <TextInput
            value={row.value}
            onChangeText={(value) => updateRow(idx, { value })}
            placeholder="Value"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="none"
            multiline
            style={[
              styles.monoInput,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
                color: colors.text,
                borderRadius: radiusSm,
                minHeight: 42,
              },
            ]}
          />
        </Card>
      ))}
      <PrimaryButton
        title="+ Add key"
        variant="secondary"
        onPress={() => onChange([...rows, { key: "", value: "", kind: "secret" }])}
      />
    </View>
  );
}

export function ProjectDetailScreen({ projectSlug }: { projectSlug: string }) {
  const { clients } = useSession();
  const { current } = useOrgs();
  const { colors, radiusSm } = useTheme();
  const orgSlug = current?.organization.slug;
  const canEdit = current ? canWriteSecrets(current.role) : false;
  const canManage = current ? canManageOrg(current.role) : false;

  const [tab, setTab] = useState<"secrets" | "ci">("secrets");
  const [env, setEnv] = useState("all");
  const [query, setQuery] = useState("");
  const [secrets, setSecrets] = useState<SecretPath[]>([]);
  const [loading, setLoading] = useState(false);

  const [selected, setSelected] = useState<SecretPath | null>(null);
  const [detail, setDetail] = useState<SecretView | null>(null);
  const [versions, setVersions] = useState<SecretVersionInfo[]>([]);
  const [diffResult, setDiffResult] = useState<SecretDiff | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState(false);
  const [editRows, setEditRows] = useState<KV[]>([]);

  const [creating, setCreating] = useState(false);
  const [pathInput, setPathInput] = useState("");
  const [createRows, setCreateRows] = useState<KV[]>([
    { key: "", value: "", kind: "secret" },
  ]);

  const [importOpen, setImportOpen] = useState(false);
  const [importPath, setImportPath] = useState("production/env");
  const [importRaw, setImportRaw] = useState("");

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
    const q = query.trim().toLowerCase();
    return secrets.filter((s) => {
      if (
        env !== "all" &&
        !s.path.startsWith(`${env}/`) &&
        !s.path.startsWith(`/${env}/`)
      ) {
        return false;
      }
      if (q && !s.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [secrets, env, query]);

  const openSecret = async (sec: SecretPath) => {
    if (!orgSlug) return;
    setSelected(sec);
    setDetail(null);
    setVersions([]);
    setDiffResult(null);
    setRevealedKeys({});
    setEditing(false);
    try {
      const [full, vers] = await Promise.all([
        clients.org.getSecret(orgSlug, projectSlug, sec.id),
        clients.org.listVersions(orgSlug, projectSlug, sec.id),
      ]);
      setDetail(full);
      setEditRows(toRows(full.data, full.keyTypes));
      setVersions(vers);
    } catch (err) {
      Alert.alert("Load secret failed", errorMessage(err));
    }
  };

  const copyValue = async (label: string, val: string) => {
    if (!val) return;
    await Clipboard.setStringAsync(val);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("Copied", `${label} copied to clipboard.`);
  };

  const detailRows = useMemo(
    () => (detail ? toRows(detail.data, detail.keyTypes) : []),
    [detail],
  );

  const allRevealed = useMemo(() => {
    const secretRows = detailRows.filter((r) => r.kind === "secret" && r.key);
    return (
      secretRows.length > 0 &&
      secretRows.every((r) => Boolean(revealedKeys[r.key]))
    );
  }, [detailRows, revealedKeys]);

  const toggleRevealAll = () => {
    if (allRevealed) {
      setRevealedKeys({});
    } else {
      const next: Record<string, boolean> = {};
      for (const r of detailRows) {
        if (r.key) next[r.key] = true;
      }
      setRevealedKeys(next);
    }
  };

  const copyAsDotenv = async () => {
    const lines = detailRows
      .filter((r) => r.key)
      .map((r) => `${r.key}=${r.value}`)
      .join("\n");
    await copyValue(".env", lines);
  };

  const createSecret = async () => {
    if (!orgSlug || !pathInput.trim()) return;
    const rawPath = pathInput.trim();
    const fullPath =
      env !== "all" && !rawPath.includes("/") ? `${env}/${rawPath}` : rawPath;
    const { data, keyTypes } = fromRows(createRows);
    if (Object.keys(data).length === 0) {
      Alert.alert("Key required", "Add at least one key-value pair.");
      return;
    }
    try {
      await clients.org.createSecret(orgSlug, projectSlug, {
        path: fullPath,
        data,
        keyTypes,
      });
      setCreating(false);
      setPathInput("");
      setCreateRows([{ key: "", value: "", kind: "secret" }]);
      await load();
    } catch (err) {
      Alert.alert("Create failed", errorMessage(err));
    }
  };

  const importDotenv = async () => {
    if (!orgSlug || !importPath.trim()) return;
    const parsed = parseDotenvLines(importRaw);
    if (parsed.length === 0) {
      Alert.alert("No keys found", "Paste KEY=VALUE lines.");
      return;
    }
    const { data, keyTypes } = fromRows(parsed);
    try {
      await clients.org.createSecret(orgSlug, projectSlug, {
        path: importPath.trim(),
        data,
        keyTypes,
      });
      setImportOpen(false);
      setImportRaw("");
      await load();
    } catch (err) {
      Alert.alert("Import failed", errorMessage(err));
    }
  };

  const updateSecret = async () => {
    if (!orgSlug || !selected) return;
    const { data, keyTypes } = fromRows(editRows);
    if (Object.keys(data).length === 0) {
      Alert.alert("Key required", "Keep at least one key-value pair.");
      return;
    }
    try {
      await clients.org.updateSecret(orgSlug, projectSlug, selected.id, {
        data,
        keyTypes,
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

  const destroyVersion = async (version: number) => {
    if (!orgSlug || !selected) return;
    try {
      await clients.org.destroySecretVersion(orgSlug, projectSlug, selected.id, version);
      const vers = await clients.org.listVersions(orgSlug, projectSlug, selected.id);
      setVersions(vers);
    } catch (err) {
      Alert.alert("Destroy failed", errorMessage(err));
    }
  };

  const diffWithCurrent = async (version: number) => {
    if (!orgSlug || !selected) return;
    try {
      const diff = await clients.org.diffSecretVersions(
        orgSlug,
        projectSlug,
        selected.id,
        version,
        selected.currentVersion,
      );
      setDiffResult(diff);
    } catch (err) {
      Alert.alert("Diff failed", errorMessage(err));
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {canManage && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <PrimaryButton
              title="Secrets"
              variant={tab === "secrets" ? "primary" : "secondary"}
              onPress={() => setTab("secrets")}
            />
          </View>
          <View style={{ flex: 1 }}>
            <PrimaryButton
              title="CI & Sync"
              variant={tab === "ci" ? "primary" : "secondary"}
              onPress={() => setTab("ci")}
            />
          </View>
        </View>
      )}

      {tab === "ci" && canManage && orgSlug ? (
        <ProjectCISection orgSlug={orgSlug} projectSlug={projectSlug} />
      ) : (
        <>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search secret paths..."
            placeholderTextColor={colors.textSubtle}
            style={[
              styles.search,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
                color: colors.text,
                borderRadius: radiusSm,
              },
            ]}
          />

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
                    borderRadius: radiusSm,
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
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  title={`+ New Secret${env === "all" ? "" : ` (${env})`}`}
                  onPress={() => {
                    setPathInput("");
                    setCreateRows([{ key: "", value: "", kind: "secret" }]);
                    setCreating(true);
                  }}
                />
              </View>
              <PrimaryButton
                title="Import .env"
                variant="secondary"
                onPress={() => setImportOpen(true)}
              />
            </View>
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
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}
                >
                  {truncateText(item.path, 34)}
                </Text>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={{ color: colors.textMuted, fontSize: 12 }}
                >
                  v{item.currentVersion} (latest v{item.latestVersion})
                </Text>
              </Card>
            )}
          />
        </>
      )}

      <Modal visible={creating} animationType="slide" onRequestClose={() => setCreating(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Text style={[styles.modalTitle, { color: colors.text }]}>New Secret</Text>
          <InputField label="Path" value={pathInput} onChangeText={setPathInput} placeholder="app/database" />
          <KVEditor rows={createRows} onChange={setCreateRows} />
          <PrimaryButton title="Save Secret" onPress={() => void createSecret()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setCreating(false)} />
        </ScrollView>
      </Modal>

      <Modal visible={importOpen} animationType="slide" onRequestClose={() => setImportOpen(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Text style={[styles.modalTitle, { color: colors.text }]}>Import .env</Text>
          <InputField label="Target secret path" value={importPath} onChangeText={setImportPath} />
          <InputField label="Paste .env contents" value={importRaw} onChangeText={setImportRaw} multiline placeholder="KEY=value" />
          <PrimaryButton title="Import Keys" onPress={() => void importDotenv()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setImportOpen(false)} />
        </ScrollView>
      </Modal>

      <Modal visible={selected !== null} animationType="slide" onRequestClose={() => setSelected(null)}>
        {selected && (
          <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 14 }}>
            <View>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{selected.path}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                Version {detail?.version ?? selected.currentVersion} of {selected.latestVersion}
              </Text>
            </View>

            {detail && !editing && (
              <>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton title={allRevealed ? "Hide all" : "Reveal all"} variant="secondary" onPress={toggleRevealAll} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton title="Copy .env" variant="secondary" onPress={() => void copyAsDotenv()} />
                  </View>
                </View>

                {detailRows.map((row, idx) => {
                  const isEnv = row.kind === "env";
                  const shown = isEnv || Boolean(revealedKeys[row.key]);
                  return (
                    <Card key={`${row.key}-${idx}`}>
                      <View style={styles.rowBetween}>
                        <Text selectable style={{ color: colors.text, fontFamily: "monospace", fontWeight: "700", fontSize: 14, flex: 1 }}>
                          {row.key || "(empty key)"}
                        </Text>
                        <View
                          style={[
                            styles.badgeBtn,
                            {
                              backgroundColor: isEnv ? colors.accentWeak : colors.surfaceAlt,
                              borderColor: isEnv ? colors.accent : colors.border,
                              borderRadius: radiusSm,
                            },
                          ]}
                        >
                          <Text style={{ color: isEnv ? colors.accent : colors.textMuted, fontSize: 10, fontWeight: "700" }}>
                            {isEnv ? "ENV" : "SECRET"}
                          </Text>
                        </View>
                      </View>
                      <Text selectable={shown} style={{ color: shown ? colors.text : colors.textSubtle, fontFamily: "monospace", fontSize: 13.5, paddingVertical: 4 }}>
                        {shown ? row.value || "—" : "••••••••••••"}
                      </Text>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        {!isEnv && (
                          <View style={{ flex: 1 }}>
                            <PrimaryButton
                              title={shown ? "Hide" : "Reveal"}
                              variant="secondary"
                              onPress={() => setRevealedKeys((prev) => ({ ...prev, [row.key]: !prev[row.key] }))}
                            />
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <PrimaryButton title="Copy" variant="secondary" onPress={() => void copyValue(row.key, row.value)} />
                        </View>
                      </View>
                    </Card>
                  );
                })}

                {canEdit && (
                  <>
                    <PrimaryButton title="Edit Secret Keys" onPress={() => setEditing(true)} />
                    <PrimaryButton title="Delete Secret" variant="danger" onPress={() => void deleteSecret(selected.id)} />
                  </>
                )}
              </>
            )}

            {detail && editing && canEdit && (
              <>
                <KVEditor rows={editRows} onChange={setEditRows} />
                <PrimaryButton title="Save New Version" onPress={() => void updateSecret()} />
                <PrimaryButton
                  title="Cancel Edit"
                  variant="secondary"
                  onPress={() => {
                    setEditRows(toRows(detail.data, detail.keyTypes));
                    setEditing(false);
                  }}
                />
              </>
            )}

            {diffResult && (
              <Card>
                <Text style={{ color: colors.text, fontWeight: "700" }}>
                  Diff v{diffResult.fromVersion} → v{diffResult.toVersion}
                </Text>
                {diffResult.added.map((d) => (
                  <Text key={`add-${d.key}`} style={{ color: colors.success, fontFamily: "monospace", fontSize: 12 }}>
                    + {d.key}
                  </Text>
                ))}
                {diffResult.changed.map((d) => (
                  <Text key={`chg-${d.key}`} style={{ color: colors.warning, fontFamily: "monospace", fontSize: 12 }}>
                    ~ {d.key}
                  </Text>
                ))}
                {diffResult.removed.map((d) => (
                  <Text key={`rem-${d.key}`} style={{ color: colors.danger, fontFamily: "monospace", fontSize: 12 }}>
                    - {d.key}
                  </Text>
                ))}
                {diffResult.added.length === 0 && diffResult.changed.length === 0 && diffResult.removed.length === 0 && (
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>No differences.</Text>
                )}
              </Card>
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
                {!v.destroyed && v.version !== selected.currentVersion && (
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton title="Diff" variant="secondary" onPress={() => void diffWithCurrent(v.version)} />
                    </View>
                    {canEdit && (
                      <View style={{ flex: 1 }}>
                        <PrimaryButton title={`Rollback`} variant="secondary" onPress={() => void rollback(v.version)} />
                      </View>
                    )}
                    {canManage && (
                      <View style={{ flex: 1 }}>
                        <PrimaryButton title="Destroy" variant="danger" onPress={() => void destroyVersion(v.version)} />
                      </View>
                    )}
                  </View>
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
  search: { borderWidth: 1, height: 42, paddingHorizontal: 12, fontSize: 14 },
  envRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 },
  modalTitle: { fontSize: 22, fontWeight: "700" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  badgeBtn: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4 },
  monoInput: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, fontFamily: "monospace", fontSize: 13.5 },
});
