import { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { canManageMembers, errorMessage, type Member, type OrgRole } from "@lockkeep/core";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { useTheme } from "../theme";
import { Card, InputField, PrimaryButton } from "../components/ui";

export function MembersScreen() {
  const { clients } = useSession();
  const { current } = useOrgs();
  const { colors } = useTheme();
  const slug = current?.organization.slug;
  const isAdmin = current ? canManageMembers(current.role) : false;

  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("developer");

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      setMembers(await clients.org.listMembers(slug));
    } finally {
      setLoading(false);
    }
  }, [clients, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const sendInvite = async () => {
    if (!slug || !email.trim()) return;
    try {
      await clients.org.createInvite(slug, { email: email.trim(), role });
      setInviting(false);
      setEmail("");
      Alert.alert("Invited", "Invitation created.");
    } catch (err) {
      Alert.alert("Invite failed", errorMessage(err));
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      {isAdmin && (
        <PrimaryButton title="+ Invite Member" onPress={() => setInviting(true)} />
      )}
      <FlatList
        data={members}
        keyExtractor={(m) => m.profileId}
        refreshing={loading}
        onRefresh={() => void load()}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        renderItem={({ item }) => (
          <Card>
            <Text style={{ color: colors.text, fontWeight: "700" }}>
              {item.displayName}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {item.email} · {item.role}
            </Text>
          </Card>
        )}
      />

      <Modal visible={inviting} animationType="slide" onRequestClose={() => setInviting(false)}>
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.bg }}
          contentContainerStyle={{ padding: 20, gap: 14 }}
        >
          <Text style={[styles.modalTitle, { color: colors.text }]}>
            Invite Member
          </Text>
          <InputField
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
          />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(["readonly", "developer", "admin"] as OrgRole[]).map((r) => (
              <View key={r} style={{ flex: 1 }}>
                <PrimaryButton
                  title={r}
                  variant={role === r ? "primary" : "secondary"}
                  onPress={() => setRole(r)}
                />
              </View>
            ))}
          </View>
          <PrimaryButton title="Send Invite" onPress={() => void sendInvite()} />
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
