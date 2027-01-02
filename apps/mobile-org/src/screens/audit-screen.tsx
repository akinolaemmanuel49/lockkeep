import { useCallback, useEffect, useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import type { AuditEvent } from "@lockkeep/core";
import { Card, PrimaryButton, truncateText, useTheme } from "@lockkeep/mobile-ui";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";

const PAGE_SIZE = 30;

export function AuditScreen() {
  const { clients } = useSession();
  const { current } = useOrgs();
  const { colors, radiusSm } = useTheme();
  const slug = current?.organization.slug;
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [actionFilter, setActionFilter] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (offset = 0, append = false) => {
      if (!slug) return;
      setLoading(true);
      try {
        const page = await clients.org.listAuditPage(slug, {
          action: actionFilter.trim() || undefined,
          limit: PAGE_SIZE,
          offset,
        });
        setTotal(page.total);
        setEvents((prev) => (append ? [...prev, ...page.events] : page.events));
      } finally {
        setLoading(false);
      }
    },
    [clients, slug, actionFilter],
  );

  useEffect(() => {
    void load(0, false);
  }, [load]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <TextInput
        value={actionFilter}
        onChangeText={setActionFilter}
        placeholder="Filter by action (e.g. secret.read)"
        placeholderTextColor={colors.textSubtle}
        autoCapitalize="none"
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
      <FlatList
        data={events}
        keyExtractor={(e) => e.id}
        refreshing={loading}
        onRefresh={() => void load(0, false)}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        ListEmptyComponent={
          <Card>
            <Text style={{ color: colors.textMuted, textAlign: "center" }}>
              No audit events match this filter.
            </Text>
          </Card>
        }
        ListFooterComponent={
          events.length < total ? (
            <PrimaryButton
              title={`Load more (${events.length} / ${total})`}
              variant="secondary"
              onPress={() => void load(events.length, true)}
              loading={loading}
            />
          ) : undefined
        }
        renderItem={({ item }) => (
          <Card>
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{ color: colors.text, fontWeight: "700" }}
            >
              {truncateText(item.action, 32)}
            </Text>
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{ color: colors.textMuted, fontSize: 13 }}
            >
              {truncateText(
                `${item.actorEmail ?? item.actorName ?? "system"} · ${item.resourceType}${item.resourceId ? ` (${item.resourceId})` : ""}`,
                38,
              )}
            </Text>
            <Text style={{ color: colors.textSubtle, fontSize: 11 }}>
              {new Date(item.createdAt).toLocaleString()}
            </Text>
          </Card>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  search: { borderWidth: 1, height: 42, paddingHorizontal: 12, fontSize: 14 },
});
