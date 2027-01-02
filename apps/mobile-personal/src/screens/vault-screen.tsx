import { useMemo, useState } from "react";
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
  decryptedItemSubtitle,
  emptyFields,
  errorMessage,
  ITEM_TYPE_META,
  primaryCopyFor,
  typeLabel,
  type DecryptedItem,
  type ItemFields,
  type VaultItemType,
} from "@lockkeep/core";
import { useVault } from "../context/vault";
import { useTheme } from "../theme";
import { Card, InputField, PrimaryButton } from "../components/ui";

type Filter = "all" | "favorites" | "archived" | VaultItemType;

function isSecretKey(key: string): boolean {
  return (
    key === "password" ||
    key === "number" ||
    key === "cvv" ||
    key === "key" ||
    key === "privateKey" ||
    key === "passphrase" ||
    key === "totpSecret"
  );
}

export function VaultScreen() {
  const {
    items,
    loading,
    reload,
    createItem,
    updateItem,
    toggleFavorite,
    toggleArchive,
    deleteItem,
  } = useVault();
  const { colors, radius } = useTheme();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<DecryptedItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [newType, setNewType] = useState<VaultItemType>("login");
  const [formName, setFormName] = useState("");
  const [formFields, setFormFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "archived") {
        if (!item.archived) return false;
      } else {
        if (item.archived) return false;
        if (filter === "favorites" && !item.favorite) return false;
        if (
          filter !== "all" &&
          filter !== "favorites" &&
          item.type !== filter
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        decryptedItemSubtitle(item).toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const copyText = async (label: string, value: string) => {
    if (!value) return;
    await Clipboard.setStringAsync(value);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("Copied", `${label} copied to clipboard.`);
  };

  const openCreate = () => {
    const defaultType: VaultItemType =
      filter !== "all" && filter !== "favorites" && filter !== "archived"
        ? filter
        : "login";
    setNewType(defaultType);
    setFormName("");
    setFormFields(emptyFields(defaultType) as unknown as Record<string, string>);
    setCreating(true);
  };

  const openEdit = (item: DecryptedItem) => {
    setSelected(item);
    setFormName(item.name);
    const next: Record<string, string> = {};
    const template = emptyFields(item.type) as unknown as Record<string, string>;
    const source = item.fields as unknown as Record<string, unknown>;
    for (const key of Object.keys(template)) {
      const val = source[key];
      next[key] = typeof val === "string" ? val : "";
    }
    setFormFields(next);
  };

  const saveCreate = async () => {
    if (!formName.trim()) {
      Alert.alert("Name required", "Give this vault item a name.");
      return;
    }
    setBusy(true);
    try {
      await createItem(
        newType,
        formName.trim(),
        formFields as unknown as ItemFields,
      );
      setCreating(false);
    } catch (err) {
      Alert.alert("Save failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await updateItem(
        selected,
        formName.trim(),
        formFields as unknown as ItemFields,
      );
      setSelected(null);
    } catch (err) {
      Alert.alert("Update failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const createKeys = Object.keys(emptyFields(newType));
  const editKeys = selected ? Object.keys(emptyFields(selected.type)) : [];

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.headerRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search vault..."
          placeholderTextColor={colors.textMuted}
          style={[
            styles.search,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.text,
              borderRadius: radius,
            },
          ]}
        />
        <PrimaryButton title="+ New" onPress={openCreate} />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        {(
          [
            { key: "all", label: "All" },
            { key: "favorites", label: "Favorites" },
            ...ITEM_TYPE_META.map((t) => ({ key: t.type, label: t.label })),
            { key: "archived", label: "Archived" },
          ] as { key: Filter; label: string }[]
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setFilter(tab.key)}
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
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        refreshing={loading}
        onRefresh={() => void reload()}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        ListEmptyComponent={
          <Card>
            <Text style={{ color: colors.textMuted, textAlign: "center" }}>
              No vault items match this view.
            </Text>
          </Card>
        }
        renderItem={({ item }) => {
          const copy = primaryCopyFor(item);
          return (
            <Card onPress={() => openEdit(item)}>
              <View style={styles.itemRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.itemTitle, { color: colors.text }]}>
                    {item.name}
                    {item.favorite ? " ★" : ""}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                    {typeLabel(item.type)} · {decryptedItemSubtitle(item) || "—"}
                  </Text>
                </View>
                {copy && (
                  <Pressable
                    onPress={() => void copyText(copy.label, copy.value)}
                    style={[
                      styles.copyBtn,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceAlt,
                        borderRadius: radius,
                      },
                    ]}
                  >
                    <Text style={{ color: colors.text, fontSize: 12, fontWeight: "600" }}>
                      Copy
                    </Text>
                  </Pressable>
                )}
              </View>
            </Card>
          );
        }}
      />

      <Modal visible={creating} animationType="slide" onRequestClose={() => setCreating(false)}>
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.bg }}
          contentContainerStyle={{ padding: 20, gap: 14 }}
        >
          <Text style={[styles.modalTitle, { color: colors.text }]}>
            New Vault Item
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {ITEM_TYPE_META.map((t) => (
              <Pressable
                key={t.type}
                onPress={() => {
                  setNewType(t.type);
                  setFormFields(emptyFields(t.type) as unknown as Record<string, string>);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: newType === t.type ? colors.accent : colors.surface,
                    borderColor: newType === t.type ? colors.accent : colors.border,
                    borderRadius: radius,
                  },
                ]}
              >
                <Text style={{ color: newType === t.type ? colors.accentText : colors.text, fontWeight: "600" }}>
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <InputField label="Name" value={formName} onChangeText={setFormName} />
          {createKeys.map((key) => (
            <InputField
              key={key}
              label={key}
              value={formFields[key] ?? ""}
              onChangeText={(v) =>
                setFormFields((prev) => ({ ...prev, [key]: v }))
              }
              secureTextEntry={isSecretKey(key)}
              multiline={key === "notes" || key === "content" || key === "privateKey"}
            />
          ))}
          <PrimaryButton title="Save Item" onPress={() => void saveCreate()} loading={busy} />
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
              {selected.name}
            </Text>
            <InputField label="Name" value={formName} onChangeText={setFormName} />
            {editKeys.map((key) => (
              <View key={key} style={{ gap: 6 }}>
                <InputField
                  label={key}
                  value={formFields[key] ?? ""}
                  onChangeText={(v) =>
                    setFormFields((prev) => ({ ...prev, [key]: v }))
                  }
                  secureTextEntry={isSecretKey(key)}
                  multiline={key === "notes" || key === "content" || key === "privateKey"}
                />
                {Boolean(formFields[key]) && (
                  <PrimaryButton
                    title={`Copy ${key}`}
                    variant="secondary"
                    onPress={() => void copyText(key, formFields[key] ?? "")}
                  />
                )}
              </View>
            ))}
            <PrimaryButton title="Save Changes" onPress={() => void saveEdit()} loading={busy} />
            <PrimaryButton
              title={selected.favorite ? "Unfavorite" : "Favorite"}
              variant="secondary"
              onPress={() => {
                void toggleFavorite(selected);
                setSelected(null);
              }}
            />
            <PrimaryButton
              title={selected.archived ? "Unarchive" : "Archive"}
              variant="secondary"
              onPress={() => {
                void toggleArchive(selected);
                setSelected(null);
              }}
            />
            <PrimaryButton
              title="Delete Item"
              variant="danger"
              onPress={() => {
                void deleteItem(selected.id);
                setSelected(null);
              }}
            />
            <PrimaryButton title="Close" variant="secondary" onPress={() => setSelected(null)} />
          </ScrollView>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  headerRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  search: { flex: 1, borderWidth: 1, height: 46, paddingHorizontal: 12, fontSize: 15 },
  chipsScroll: { flexGrow: 0 },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  itemTitle: { fontSize: 16, fontWeight: "600" },
  copyBtn: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  modalTitle: { fontSize: 24, fontWeight: "700" },
});
