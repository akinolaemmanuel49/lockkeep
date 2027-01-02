import { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import {
  canManageMembers,
  errorMessage,
  type Member,
  type OrgInvite,
  type OrgRole,
} from "@lockkeep/core";
import { Card, InputField, PrimaryButton, truncateText, useTheme } from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";

export function MembersScreen() {
  const { clients, account } = useSession();
  const { current } = useOrgs();
  const { colors, radiusSm } = useTheme();
  const slug = current?.organization.slug;
  const isAdmin = current ? canManageMembers(current.role) : false;

  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<OrgInvite[]>([]);
  const [loading, setLoading] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("developer");
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const [m, inv] = await Promise.all([
        clients.org.listMembers(slug),
        isAdmin ? clients.org.listInvites(slug) : Promise.resolve([]),
      ]);
      setMembers(m);
      setInvites(inv.filter((i) => !i.revokedAt && !i.acceptedAt));
    } finally {
      setLoading(false);
    }
  }, [clients, slug, isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const sendInvite = async () => {
    if (!slug) return;
    try {
      const created = await clients.org.createInvite(slug, {
        email: email.trim() || undefined,
        role,
      });
      setInviting(false);
      setEmail("");
      setCreatedToken(created.token);
      await load();
    } catch (err) {
      Alert.alert("Invite failed", errorMessage(err));
    }
  };

  const changeRole = async (member: Member, nextRole: OrgRole) => {
    if (!slug) return;
    try {
      await clients.org.updateMember(slug, member.profileId, nextRole);
      await load();
    } catch (err) {
      Alert.alert("Role update failed", errorMessage(err));
    }
  };

  const removeMember = (member: Member) => {
    if (!slug) return;
    Alert.alert("Remove member?", `Remove ${member.displayName} from this organization?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          void clients.org
            .removeMember(slug, member.profileId)
            .then(load)
            .catch((e) => Alert.alert("Remove failed", errorMessage(e)));
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {isAdmin && (
        <PrimaryButton title="+ Invite Member / Create Link" onPress={() => setInviting(true)} />
      )}

      {createdToken && (
        <Card>
          <Text style={{ color: colors.accent, fontWeight: "700" }}>
            Invite token created:
          </Text>
          <Text selectable style={{ color: colors.text, fontFamily: "monospace", fontSize: 12, backgroundColor: colors.surfaceAlt, padding: 8, borderRadius: radiusSm }}>
            {createdToken}
          </Text>
          <PrimaryButton
            title="Copy Invite Token"
            variant="secondary"
            onPress={() => {
              void Clipboard.setStringAsync(createdToken).then(() =>
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
              );
            }}
          />
          <PrimaryButton title="Dismiss" variant="secondary" onPress={() => setCreatedToken(null)} />
        </Card>
      )}

      <FlatList
        data={members}
        keyExtractor={(m) => m.profileId}
        refreshing={loading}
        onRefresh={() => void load()}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        ListFooterComponent={
          isAdmin && invites.length > 0 ? (
            <View style={{ gap: 10, marginTop: 12 }}>
              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>
                Active Invites ({invites.length})
              </Text>
              {invites.map((inv) => (
                <Card key={inv.id}>
                  <Text style={{ color: colors.text, fontWeight: "600" }}>
                    {inv.email || "Open invite link"} · {inv.role}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                    Expires {new Date(inv.expiresAt).toLocaleDateString()}
                  </Text>
                  <PrimaryButton
                    title="Revoke"
                    variant="danger"
                    onPress={() => {
                      if (!slug) return;
                      void clients.org
                        .revokeInvite(slug, inv.id)
                        .then(load)
                        .catch((e) => Alert.alert("Revoke failed", errorMessage(e)));
                    }}
                  />
                </Card>
              ))}
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const isSelf = item.email === account?.email;
          const canEditThis = isAdmin && item.role !== "owner" && !isSelf;
          return (
            <Card>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={{ color: colors.text, fontWeight: "700" }}
              >
                {truncateText(item.displayName, 28)} {isSelf ? "(you)" : ""}
              </Text>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={{ color: colors.textMuted, fontSize: 13 }}
              >
                {truncateText(item.email, 32)} · {item.role.toUpperCase()}
              </Text>
              {canEditThis && (
                <View style={{ gap: 8, paddingTop: 4 }}>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {(["readonly", "developer", "admin"] as OrgRole[]).map((r) => (
                      <View key={r} style={{ flex: 1 }}>
                        <PrimaryButton
                          title={r}
                          variant={item.role === r ? "primary" : "secondary"}
                          onPress={() => void changeRole(item, r)}
                        />
                      </View>
                    ))}
                  </View>
                  <PrimaryButton title="Remove Member" variant="danger" onPress={() => removeMember(item)} />
                </View>
              )}
            </Card>
          );
        }}
      />

      <Modal visible={inviting} animationType="slide" onRequestClose={() => setInviting(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Text style={[styles.modalTitle, { color: colors.text }]}>Invite Member</Text>
          <InputField
            label="Email (leave blank for open invite link)"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            placeholder="teammate@company.com"
          />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(["readonly", "developer", "admin"] as OrgRole[]).map((r) => (
              <View key={r} style={{ flex: 1 }}>
                <PrimaryButton title={r} variant={role === r ? "primary" : "secondary"} onPress={() => setRole(r)} />
              </View>
            ))}
          </View>
          <PrimaryButton title="Create Invite" onPress={() => void sendInvite()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setInviting(false)} />
        </ScrollView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  modalTitle: { fontSize: 22, fontWeight: "700" },
});
