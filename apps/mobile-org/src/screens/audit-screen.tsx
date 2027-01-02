import { useCallback, useEffect, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import type { AuditEvent } from "@lockkeep/core";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { useTheme } from "../theme";
import { Card } from "../components/ui";

export function AuditScreen() {
  const { clients } = useSession();
  const { current } = useOrgs();
  const { colors } = useTheme();
  const slug = current?.organization.slug;
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      setEvents(await clients.org.listAudit(slug, 100));
    } finally {
      setLoading(false);
    }
  }, [clients, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <FlatList
        data={events}
        keyExtractor={(e) => e.id}
        refreshing={loading}
        onRefresh={() => void load()}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        ListEmptyComponent={
          <Card>
            <Text style={{ color: colors.textMuted, textAlign: "center" }}>
              No audit events recorded yet.
            </Text>
          </Card>
        }
        renderItem={({ item }) => (
          <Card>
            <Text style={{ color: colors.text, fontWeight: "700" }}>
              {item.action}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {item.actorEmail ?? item.actorName ?? "system"} · {item.resourceType}
              {item.resourceId ? ` (${item.resourceId})` : ""}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>
              {new Date(item.createdAt).toLocaleString()}
            </Text>
          </Card>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
});
