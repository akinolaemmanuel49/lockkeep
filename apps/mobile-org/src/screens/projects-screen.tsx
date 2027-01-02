import { useCallback, useEffect, useState } from "react";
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
import { useRouter } from "expo-router";
import { canManageOrg, errorMessage, type Project } from "@lockkeep/core";
import { Card, InputField, PrimaryButton, truncateText, useTheme } from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";

export function ProjectsScreen() {
  const router = useRouter();
  const { clients } = useSession();
  const { orgs, current, selectOrg, createOrg } = useOrgs();
  const { colors, radiusSm } = useTheme();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");

  const [editingProj, setEditingProj] = useState<Project | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");

  const [orgModal, setOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");

  const slug = current?.organization.slug;
  const isAdmin = current ? canManageOrg(current.role) : false;

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      setProjects(await clients.org.listProjects(slug));
    } finally {
      setLoading(false);
    }
  }, [clients, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const createProject = async () => {
    if (!slug || !name.trim()) return;
    try {
      await clients.org.createProject(slug, {
        name: name.trim(),
        description: desc.trim() || undefined,
      });
      setCreating(false);
      setName("");
      setDesc("");
      await load();
    } catch (err) {
      Alert.alert("Create project failed", errorMessage(err));
    }
  };

  const saveEditProject = async () => {
    if (!slug || !editingProj || !editName.trim()) return;
    try {
      await clients.org.updateProject(slug, editingProj.slug, {
        name: editName.trim(),
        description: editDesc.trim() || undefined,
      });
      setEditingProj(null);
      await load();
    } catch (err) {
      Alert.alert("Update project failed", errorMessage(err));
    }
  };

  const confirmDeleteProject = (proj: Project) => {
    if (!slug) return;
    Alert.alert("Delete project?", `Delete ${proj.name} and all its secrets?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void clients.org
            .deleteProject(slug, proj.slug)
            .then(load)
            .catch((e) => Alert.alert("Delete failed", errorMessage(e)));
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.orgRow}
      >
        {orgs.map((o) => {
          const active = o.organization.slug === slug;
          return (
            <Pressable
              key={o.organization.slug}
              onPress={() => selectOrg(o.organization.slug)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.accent : colors.surface,
                  borderColor: active ? colors.accent : colors.border,
                  borderRadius: radiusSm,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? colors.accentText : colors.text,
                  fontWeight: "600",
                }}
              >
                {o.organization.name} ({o.role})
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => setOrgModal(true)}
          style={[
            styles.chip,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.borderStrong,
              borderRadius: radiusSm,
            },
          ]}
        >
          <Text style={{ color: colors.text, fontWeight: "600" }}>+ New Org</Text>
        </Pressable>
      </ScrollView>

      {isAdmin && (
        <PrimaryButton title="+ New Project" onPress={() => setCreating(true)} />
      )}

      <FlatList
        data={projects}
        keyExtractor={(p) => p.id}
        refreshing={loading}
        onRefresh={() => void load()}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        ListEmptyComponent={
          <Card>
            <Text style={{ color: colors.textMuted, textAlign: "center" }}>
              No projects in this organization yet.
            </Text>
          </Card>
        }
        renderItem={({ item }) => (
          <Card
            onPress={() =>
              router.push({
                pathname: "/project/[slug]",
                params: { slug: item.slug, name: item.name },
              })
            }
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={[styles.projTitle, { color: colors.text }]}
            >
              {truncateText(item.name, 28)}
            </Text>
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{ color: colors.textMuted, fontSize: 13 }}
            >
              {truncateText(item.description || item.slug, 36)}
            </Text>
            {isAdmin && (
              <View style={{ flexDirection: "row", gap: 8, paddingTop: 4 }}>
                <View style={{ flex: 1 }}>
                  <PrimaryButton
                    title="Edit"
                    variant="secondary"
                    onPress={() => {
                      setEditingProj(item);
                      setEditName(item.name);
                      setEditDesc(item.description ?? "");
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <PrimaryButton
                    title="Delete"
                    variant="danger"
                    onPress={() => confirmDeleteProject(item)}
                  />
                </View>
              </View>
            )}
          </Card>
        )}
      />

      <Modal visible={creating} animationType="slide" onRequestClose={() => setCreating(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Text style={[styles.modalTitle, { color: colors.text }]}>New Project</Text>
          <InputField label="Project name" value={name} onChangeText={setName} />
          <InputField label="Description" value={desc} onChangeText={setDesc} multiline />
          <PrimaryButton title="Create" onPress={() => void createProject()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setCreating(false)} />
        </ScrollView>
      </Modal>

      <Modal visible={editingProj !== null} animationType="slide" onRequestClose={() => setEditingProj(null)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Text style={[styles.modalTitle, { color: colors.text }]}>Edit Project</Text>
          <InputField label="Project name" value={editName} onChangeText={setEditName} />
          <InputField label="Description" value={editDesc} onChangeText={setEditDesc} multiline />
          <PrimaryButton title="Save Changes" onPress={() => void saveEditProject()} />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setEditingProj(null)} />
        </ScrollView>
      </Modal>

      <Modal visible={orgModal} animationType="slide" onRequestClose={() => setOrgModal(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Text style={[styles.modalTitle, { color: colors.text }]}>New Organization</Text>
          <InputField label="Organization name" value={newOrgName} onChangeText={setNewOrgName} autoCapitalize="words" placeholder="Acme Engineering" />
          <PrimaryButton
            title="Create Organization"
            onPress={() => {
              void createOrg(newOrgName.trim())
                .then(() => {
                  setOrgModal(false);
                  setNewOrgName("");
                })
                .catch((e) => Alert.alert("Create failed", errorMessage(e)));
            }}
          />
          <PrimaryButton title="Cancel" variant="secondary" onPress={() => setOrgModal(false)} />
        </ScrollView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  orgRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 },
  projTitle: { fontSize: 17, fontWeight: "700" },
  modalTitle: { fontSize: 22, fontWeight: "700" },
});
