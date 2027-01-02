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
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { useTheme } from "../theme";
import { Card, InputField, PrimaryButton } from "../components/ui";

export function ProjectsScreen() {
  const router = useRouter();
  const { clients } = useSession();
  const { orgs, current, selectOrg } = useOrgs();
  const { colors, radius } = useTheme();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");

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
                  borderRadius: radius,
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
            <Text style={[styles.projTitle, { color: colors.text }]}>
              {item.name}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {item.description || item.slug}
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
            New Project
          </Text>
          <InputField label="Project name" value={name} onChangeText={setName} />
          <InputField
            label="Description"
            value={desc}
            onChangeText={setDesc}
            multiline
          />
          <PrimaryButton title="Create" onPress={() => void createProject()} />
          <PrimaryButton
            title="Cancel"
            variant="secondary"
            onPress={() => setCreating(false)}
          />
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
