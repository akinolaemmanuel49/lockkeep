import { useCallback, useEffect, useState } from "react";
import { Alert, Modal, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import {
  errorMessage,
  type OIDCTrustPolicy,
  type ServiceToken,
  type SyncTarget,
  type TokenScope,
} from "@lockkeep/core";
import { Card, InputField, PrimaryButton, useTheme } from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";

export function ProjectCISection({
  orgSlug,
  projectSlug,
}: {
  orgSlug: string;
  projectSlug: string;
}) {
  const { clients } = useSession();
  const { colors, radiusSm } = useTheme();

  const [tokens, setTokens] = useState<ServiceToken[]>([]);
  const [policies, setPolicies] = useState<OIDCTrustPolicy[]>([]);
  const [targets, setTargets] = useState<SyncTarget[]>([]);
  const [loading, setLoading] = useState(false);

  const [tokenModal, setTokenModal] = useState(false);
  const [tokName, setTokName] = useState("");
  const [tokScope, setTokScope] = useState<TokenScope>("read");
  const [tokPrefixes, setTokPrefixes] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  const [oidcModal, setOidcModal] = useState(false);
  const [oidcName, setOidcName] = useState("");
  const [oidcIssuer, setOidcIssuer] = useState("https://token.actions.githubusercontent.com");
  const [oidcAudience, setOidcAudience] = useState("lockkeep");
  const [oidcRepo, setOidcRepo] = useState("");
  const [oidcEnv, setOidcEnv] = useState("");
  const [oidcScope, setOidcScope] = useState<TokenScope>("read");

  const [syncModal, setSyncModal] = useState(false);
  const [syncName, setSyncName] = useState("");
  const [syncRepo, setSyncRepo] = useState("");
  const [syncPrefix, setSyncPrefix] = useState("production/");
  const [syncEnv, setSyncEnv] = useState("");
  const [syncAuto, setSyncAuto] = useState(true);
  const [syncCred, setSyncCred] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [t, p, s] = await Promise.all([
        clients.org.listServiceTokens(orgSlug, projectSlug),
        clients.org.listOIDCPolicies(orgSlug, projectSlug),
        clients.org.listSyncTargets(orgSlug, projectSlug),
      ]);
      setTokens(t);
      setPolicies(p);
      setTargets(s);
    } catch (err) {
      Alert.alert("Load CI failed", errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [clients, orgSlug, projectSlug]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const copy = async (label: string, val: string) => {
    await Clipboard.setStringAsync(val);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("Copied", `${label} copied to clipboard.`);
  };

  const createToken = async () => {
    if (!tokName.trim()) return;
    try {
      const res = await clients.org.createServiceToken(orgSlug, projectSlug, {
        name: tokName.trim(),
        scope: tokScope,
        pathPrefixes: tokPrefixes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setTokenModal(false);
      setTokName("");
      setTokPrefixes("");
      setCreatedToken(res.plaintext);
      await loadAll();
    } catch (err) {
      Alert.alert("Create token failed", errorMessage(err));
    }
  };

  const createPolicy = async () => {
    if (!oidcName.trim() || !oidcRepo.trim()) return;
    try {
      await clients.org.createOIDCPolicy(orgSlug, projectSlug, {
        name: oidcName.trim(),
        issuer: oidcIssuer.trim(),
        audience: oidcAudience.trim(),
        repository: oidcRepo.trim(),
        environment: oidcEnv.trim() || undefined,
        scope: oidcScope,
      });
      setOidcModal(false);
      setOidcName("");
      setOidcRepo("");
      setOidcEnv("");
      await loadAll();
    } catch (err) {
      Alert.alert("Create OIDC policy failed", errorMessage(err));
    }
  };

  const createTarget = async () => {
    if (!syncName.trim() || !syncRepo.trim() || !syncCred.trim()) return;
    try {
      await clients.org.createSyncTarget(orgSlug, projectSlug, {
        name: syncName.trim(),
        provider: "github_actions",
        pathPrefix: syncPrefix.trim(),
        repo: syncRepo.trim(),
        environment: syncEnv.trim() || undefined,
        autoSync: syncAuto,
        token: syncCred.trim(),
      });
      setSyncModal(false);
      setSyncName("");
      setSyncRepo("");
      setSyncCred("");
      await loadAll();
    } catch (err) {
      Alert.alert("Create sync target failed", errorMessage(err));
    }
  };

  return (
    <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 32 }}>
      <PrimaryButton
        title={loading ? "Refreshing…" : "Refresh CI & Sync"}
        variant="secondary"
        onPress={() => void loadAll()}
      />

      {createdToken && (
        <Card>
          <Text style={{ color: colors.warning, fontWeight: "700" }}>
            Copy your new service token now — it won't be shown again:
          </Text>
          <Text
            selectable
            style={{
              color: colors.text,
              fontFamily: "monospace",
              fontSize: 12.5,
              backgroundColor: colors.surfaceAlt,
              padding: 8,
              borderRadius: radiusSm,
            }}
          >
            {createdToken}
          </Text>
          <PrimaryButton
            title="Copy Token"
            onPress={() => void copy("Service token", createdToken)}
          />
          <PrimaryButton
            title="Dismiss"
            variant="secondary"
            onPress={() => setCreatedToken(null)}
          />
        </Card>
      )}

      <View style={styles.sectionHeader}>
        <Text style={[styles.heading, { color: colors.text }]}>Service Tokens</Text>
        <PrimaryButton title="+ Token" onPress={() => setTokenModal(true)} />
      </View>
      {tokens.length === 0 ? (
        <Card>
          <Text style={{ color: colors.textMuted }}>No service tokens yet.</Text>
        </Card>
      ) : (
        tokens.map((t) => (
          <Card key={t.id}>
            <Text style={{ color: colors.text, fontWeight: "700" }}>
              {t.name} ({t.scope})
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              Prefix: {t.prefix}… {t.revokedAt ? "· REVOKED" : ""}
            </Text>
            {!t.revokedAt && (
              <PrimaryButton
                title="Revoke"
                variant="danger"
                onPress={() => {
                  void clients.org
                    .revokeServiceToken(orgSlug, projectSlug, t.id)
                    .then(loadAll)
                    .catch((e) => Alert.alert("Revoke failed", errorMessage(e)));
                }}
              />
            )}
          </Card>
        ))
      )}

      <View style={styles.sectionHeader}>
        <Text style={[styles.heading, { color: colors.text }]}>OIDC Trust Policies</Text>
        <PrimaryButton title="+ Policy" onPress={() => setOidcModal(true)} />
      </View>
      {policies.length === 0 ? (
        <Card>
          <Text style={{ color: colors.textMuted }}>No OIDC trust policies yet.</Text>
        </Card>
      ) : (
        policies.map((p) => (
          <Card key={p.id}>
            <Text style={{ color: colors.text, fontWeight: "700" }}>
              {p.name} ({p.scope})
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {p.repository} {p.environment ? `· env:${p.environment}` : ""}
            </Text>
            <PrimaryButton
              title="Delete Policy"
              variant="danger"
              onPress={() => {
                void clients.org
                  .deleteOIDCPolicy(orgSlug, projectSlug, p.id)
                  .then(loadAll)
                  .catch((e) => Alert.alert("Delete failed", errorMessage(e)));
              }}
            />
          </Card>
        ))
      )}

      <View style={styles.sectionHeader}>
        <Text style={[styles.heading, { color: colors.text }]}>CI Sync Targets</Text>
        <PrimaryButton title="+ Target" onPress={() => setSyncModal(true)} />
      </View>
      {targets.length === 0 ? (
        <Card>
          <Text style={{ color: colors.textMuted }}>No CI sync targets configured.</Text>
        </Card>
      ) : (
        targets.map((st) => (
          <Card key={st.id}>
            <Text style={{ color: colors.text, fontWeight: "700" }}>
              {st.name} · {st.repo}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              Prefix: {st.pathPrefix || "/"} · Status: {st.lastStatus || "never run"}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  title="Sync Now"
                  variant="secondary"
                  onPress={() => {
                    void clients.org
                      .runSyncTarget(orgSlug, projectSlug, st.id)
                      .then((res) => {
                        Alert.alert(
                          "Sync Complete",
                          `Secrets: ${res.secretsUpserted}, Vars: ${res.varsUpserted}`,
                        );
                        return loadAll();
                      })
                      .catch((e) => Alert.alert("Sync failed", errorMessage(e)));
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  title="Delete"
                  variant="danger"
                  onPress={() => {
                    void clients.org
                      .deleteSyncTarget(orgSlug, projectSlug, st.id)
                      .then(loadAll)
                      .catch((e) => Alert.alert("Delete failed", errorMessage(e)));
                  }}
                />
              </View>
            </View>
          </Card>
        ))
      )}

      <Modal visible={tokenModal} animationType="slide" onRequestClose={() => setTokenModal(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 12 }}>
          <Text style={[styles.heading, { color: colors.text }]}>New Service Token</Text>
          <InputField label="Name" value={tokName} onChangeText={setTokName} placeholder="ci-deploy" />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(["read", "write"] as TokenScope[]).map((s) => (
              <View key={s} style={{ flex: 1 }}>
                <PrimaryButton title={s.toUpperCase()} variant={tokScope === s ? "primary" : "secondary"} onPress={() => setTokScope(s)} />
              </View>
            ))}
          </View>
          <InputField label="Path prefixes (comma-separated, optional)" value={tokPrefixes} onChangeText={setTokPrefixes} placeholder="production/, staging/" />
          <PrimaryButton title="Create Token" onPress={() => void createToken()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setTokenModal(false)} />
        </ScrollView>
      </Modal>

      <Modal visible={oidcModal} animationType="slide" onRequestClose={() => setOidcModal(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 12 }}>
          <Text style={[styles.heading, { color: colors.text }]}>New OIDC Trust Policy</Text>
          <InputField label="Policy name" value={oidcName} onChangeText={setOidcName} placeholder="github-prod" />
          <InputField label="Issuer URL" value={oidcIssuer} onChangeText={setOidcIssuer} />
          <InputField label="Audience" value={oidcAudience} onChangeText={setOidcAudience} />
          <InputField label="GitHub repo (owner/repo)" value={oidcRepo} onChangeText={setOidcRepo} placeholder="acme/api" />
          <InputField label="Environment (optional)" value={oidcEnv} onChangeText={setOidcEnv} placeholder="production" />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(["read", "write"] as TokenScope[]).map((s) => (
              <View key={s} style={{ flex: 1 }}>
                <PrimaryButton title={s.toUpperCase()} variant={oidcScope === s ? "primary" : "secondary"} onPress={() => setOidcScope(s)} />
              </View>
            ))}
          </View>
          <PrimaryButton title="Create Policy" onPress={() => void createPolicy()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setOidcModal(false)} />
        </ScrollView>
      </Modal>

      <Modal visible={syncModal} animationType="slide" onRequestClose={() => setSyncModal(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 12 }}>
          <Text style={[styles.heading, { color: colors.text }]}>New GitHub Actions Sync Target</Text>
          <InputField label="Target name" value={syncName} onChangeText={setSyncName} placeholder="gh-prod" />
          <InputField label="Repository (owner/repo)" value={syncRepo} onChangeText={setSyncRepo} placeholder="acme/api" />
          <InputField label="Secret path prefix" value={syncPrefix} onChangeText={setSyncPrefix} />
          <InputField label="GitHub Environment (optional)" value={syncEnv} onChangeText={setSyncEnv} />
          <InputField label="GitHub PAT / Token" value={syncCred} onChangeText={setSyncCred} secureTextEntry />
          <View style={styles.sectionHeader}>
            <Text style={{ color: colors.text }}>Auto-sync on secret change</Text>
            <Switch value={syncAuto} onValueChange={setSyncAuto} />
          </View>
          <PrimaryButton title="Create Sync Target" onPress={() => void createTarget()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setSyncModal(false)} />
        </ScrollView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  heading: { fontSize: 17, fontWeight: "700" },
});
