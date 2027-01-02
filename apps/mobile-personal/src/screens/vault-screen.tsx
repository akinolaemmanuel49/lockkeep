import { useEffect, useMemo, useState } from "react";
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
  generatePassword,
  ITEM_TYPE_META,
  passwordStrength,
  primaryCopyFor,
  typeLabel,
  type DecryptedItem,
  type ItemFields,
  type VaultItemType,
} from "@lockkeep/core";
import { Card, InputField, PrimaryButton, truncateText, useTheme } from "@lockkeep/mobile-ui";
import { useVault } from "../context/vault";
import { generateTotpCode } from "../lib/totp";

type Filter = "all" | "favorites" | "totp" | "archived" | VaultItemType;

const FIELD_LABELS: Record<string, string> = {
  username: "Username / Email",
  password: "Password",
  url: "Website URL",
  totp: "Authenticator (TOTP) Secret",
  notes: "Notes",
  cardholderName: "Cardholder Name",
  number: "Card Number",
  brand: "Card Brand",
  expMonth: "Exp Month",
  expYear: "Exp Year",
  cvv: "CVV",
  pin: "PIN",
  content: "Note Content",
  firstName: "First Name",
  lastName: "Last Name",
  email: "Email",
  phone: "Phone",
  address: "Address",
  company: "Company",
  service: "Service",
  key: "API Key / Token",
  endpoint: "Endpoint URL",
  publicKey: "Public Key",
  privateKey: "Private Key",
  passphrase: "Passphrase",
  host: "Host",
};

function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key;
}

function isSecretKey(key: string): boolean {
  return (
    key === "password" ||
    key === "number" ||
    key === "cvv" ||
    key === "pin" ||
    key === "key" ||
    key === "privateKey" ||
    key === "passphrase" ||
    key === "totp"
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
  const { colors, radiusSm } = useTheme();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<DecryptedItem | null>(null);
  const [editing, setEditing] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState(false);
  const [newType, setNewType] = useState<VaultItemType>("login");
  const [formName, setFormName] = useState("");
  const [formFields, setFormFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasTotpItems = useMemo(
    () =>
      items.some(
        (it) =>
          it.type === "login" &&
          Boolean((it.fields as { totp?: string }).totp?.trim()),
      ),
    [items],
  );

  useEffect(() => {
    if (!selected && !hasTotpItems) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [selected, hasTotpItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "archived") {
        if (!item.archived) return false;
      } else {
        if (item.archived) return false;
        if (filter === "favorites" && !item.favorite) return false;
        if (filter === "totp") {
          const totpVal = (item.fields as { totp?: string }).totp?.trim();
          if (item.type !== "login" || !totpVal) return false;
        } else if (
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
      filter !== "all" &&
      filter !== "favorites" &&
      filter !== "totp" &&
      filter !== "archived"
        ? filter
        : "login";
    setNewType(defaultType);
    setFormName("");
    setFormFields(emptyFields(defaultType) as unknown as Record<string, string>);
    setCreating(true);
  };

  const openDetail = (item: DecryptedItem) => {
    setSelected(item);
    setEditing(false);
    setRevealed({});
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
      setEditing(false);
    } catch (err) {
      Alert.alert("Update failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const createKeys = Object.keys(emptyFields(newType));
  const editKeys = selected ? Object.keys(emptyFields(selected.type)) : [];
  const totp =
    selected && selected.type === "login" && formFields.totp
      ? generateTotpCode(formFields.totp, nowMs)
      : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.headerRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search vault..."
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
            { key: "totp", label: "2FA Codes" },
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
                  borderRadius: radiusSm,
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
          const rowTotpRaw =
            item.type === "login"
              ? (item.fields as { totp?: string }).totp
              : undefined;
          const rowTotp = rowTotpRaw
            ? generateTotpCode(rowTotpRaw, nowMs)
            : null;
          return (
            <Card onPress={() => openDetail(item)}>
              <View style={styles.cardHeader}>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={[styles.itemTitle, { color: colors.text, flex: 1 }]}
                >
                  {truncateText(item.name, 28)}
                  {item.favorite ? " ★" : ""}
                </Text>
                <View
                  style={[
                    styles.typeBadge,
                    {
                      backgroundColor: colors.surfaceAlt,
                      borderColor: colors.border,
                      borderRadius: radiusSm,
                    },
                  ]}
                >
                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "700" }}>
                    {typeLabel(item.type)}
                  </Text>
                </View>
              </View>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={{ color: colors.textMuted, fontSize: 13 }}
              >
                {truncateText(decryptedItemSubtitle(item) || "—", 36)}
              </Text>
              {(rowTotp || copy) && (
                <View style={styles.cardActions}>
                  {rowTotp && (
                    <Pressable
                      onPress={() => void copyText("One-time code", rowTotp.code)}
                      style={[
                        styles.copyBtn,
                        {
                          borderColor: colors.accent,
                          backgroundColor: colors.accentWeak,
                          borderRadius: radiusSm,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: colors.accent,
                          fontFamily: "monospace",
                          fontSize: 12,
                          fontWeight: "700",
                        }}
                      >
                        {rowTotp.code.slice(0, 3)} {rowTotp.code.slice(3)} · {rowTotp.remaining}s
                      </Text>
                    </Pressable>
                  )}
                  {copy && (
                    <Pressable
                      onPress={() => void copyText(copy.label, copy.value)}
                      style={[
                        styles.copyBtn,
                        {
                          borderColor: colors.borderStrong,
                          backgroundColor: colors.surfaceAlt,
                          borderRadius: radiusSm,
                        },
                      ]}
                    >
                      <Text style={{ color: colors.text, fontSize: 12, fontWeight: "600" }}>
                        Copy {copy.label}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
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
                    borderRadius: radiusSm,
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
          {createKeys.map((key) => {
            const val = formFields[key] ?? "";
            const isPw = key === "password";
            const strength = isPw && val ? passwordStrength(val) : null;
            return (
              <View key={key} style={{ gap: 6 }}>
                <InputField
                  label={fieldLabel(key)}
                  value={val}
                  onChangeText={(v) =>
                    setFormFields((prev) => ({ ...prev, [key]: v }))
                  }
                  secureTextEntry={isSecretKey(key)}
                  multiline={key === "notes" || key === "content" || key === "privateKey"}
                />
                {isPw && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton
                        title="Generate strong password"
                        variant="secondary"
                        onPress={() =>
                          setFormFields((prev) => ({
                            ...prev,
                            password: generatePassword(20, true),
                          }))
                        }
                      />
                    </View>
                    {strength && (
                      <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 12 }}>
                        {strength.label}
                      </Text>
                    )}
                  </View>
                )}
              </View>
            );
          })}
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
            <View>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {selected.name}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                {typeLabel(selected.type)}
                {selected.favorite ? " · Favorite" : ""}
                {selected.archived ? " · Archived" : ""}
              </Text>
            </View>

            {totp && (
              <Card>
                <View style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "600" }}>
                      ONE-TIME CODE ({totp.remaining}s)
                    </Text>
                    <Text
                      selectable
                      style={{
                        color: colors.accent,
                        fontFamily: "monospace",
                        fontSize: 24,
                        fontWeight: "700",
                        letterSpacing: 3,
                      }}
                    >
                      {totp.code.slice(0, 3)} {totp.code.slice(3)}
                    </Text>
                  </View>
                  <PrimaryButton
                    title="Copy"
                    variant="secondary"
                    onPress={() => void copyText("TOTP code", totp.code)}
                  />
                </View>
              </Card>
            )}

            {!editing ? (
              <>
                {editKeys.map((key) => {
                  const val = formFields[key] ?? "";
                  if (!val) return null;
                  const secret = isSecretKey(key);
                  const shown = !secret || Boolean(revealed[key]);
                  return (
                    <Card key={key}>
                      <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "600" }}>
                        {fieldLabel(key).toUpperCase()}
                      </Text>
                      <Text
                        selectable={shown}
                        style={{
                          color: shown ? colors.text : colors.textSubtle,
                          fontFamily: secret ? "monospace" : undefined,
                          fontSize: 14.5,
                        }}
                      >
                        {shown ? val : "••••••••••••"}
                      </Text>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        {secret && (
                          <View style={{ flex: 1 }}>
                            <PrimaryButton
                              title={shown ? "Hide" : "Reveal"}
                              variant="secondary"
                              onPress={() =>
                                setRevealed((prev) => ({
                                  ...prev,
                                  [key]: !prev[key],
                                }))
                              }
                            />
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <PrimaryButton
                            title="Copy"
                            variant="secondary"
                            onPress={() => void copyText(fieldLabel(key), val)}
                          />
                        </View>
                      </View>
                    </Card>
                  );
                })}
                <PrimaryButton title="Edit Item" onPress={() => setEditing(true)} />
                <PrimaryButton
                  title={selected.favorite ? "Remove Favorite" : "Add to Favorites"}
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
              </>
            ) : (
              <>
                <InputField label="Name" value={formName} onChangeText={setFormName} />
                {editKeys.map((key) => {
                  const val = formFields[key] ?? "";
                  const isPw = key === "password";
                  const strength = isPw && val ? passwordStrength(val) : null;
                  return (
                    <View key={key} style={{ gap: 6 }}>
                      <InputField
                        label={fieldLabel(key)}
                        value={val}
                        onChangeText={(v) =>
                          setFormFields((prev) => ({ ...prev, [key]: v }))
                        }
                        secureTextEntry={isSecretKey(key)}
                        multiline={key === "notes" || key === "content" || key === "privateKey"}
                      />
                      {isPw && (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                          <View style={{ flex: 1 }}>
                            <PrimaryButton
                              title="Generate strong password"
                              variant="secondary"
                              onPress={() =>
                                setFormFields((prev) => ({
                                  ...prev,
                                  password: generatePassword(20, true),
                                }))
                              }
                            />
                          </View>
                          {strength && (
                            <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 12 }}>
                              {strength.label}
                            </Text>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}
                <PrimaryButton title="Save Changes" onPress={() => void saveEdit()} loading={busy} />
                <PrimaryButton
                  title="Cancel Edit"
                  variant="secondary"
                  onPress={() => setEditing(false)}
                />
              </>
            )}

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
  search: { flex: 1, borderWidth: 1, height: 42, paddingHorizontal: 12, fontSize: 14 },
  chipsScroll: { flexGrow: 0 },
  chipsRow: { gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  typeBadge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  cardActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 4,
  },
  itemTitle: { fontSize: 16, fontWeight: "600" },
  copyBtn: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  modalTitle: { fontSize: 24, fontWeight: "700" },
});
