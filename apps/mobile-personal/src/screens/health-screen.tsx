import { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { analyzePasswordHealth } from "@lockkeep/core";
import { Card, useTheme } from "@lockkeep/mobile-ui";
import { useVault } from "../context/vault";

export function HealthScreen() {
  const { items } = useVault();
  const { colors } = useTheme();
  const report = useMemo(() => analyzePasswordHealth(items), [items]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={styles.container}
    >
      <Card>
        <Text style={[styles.score, { color: colors.text }]}>
          Vault Health Score: {report.score}%
        </Text>
        <View style={styles.statsRow}>
          <Text style={{ color: colors.success, fontWeight: "600" }}>
            Logins: {report.totalLogins}
          </Text>
          <Text style={{ color: colors.warning, fontWeight: "600" }}>
            Weak: {report.weak.length}
          </Text>
          <Text style={{ color: colors.danger, fontWeight: "600" }}>
            Reused: {report.reused.length}
          </Text>
          <Text style={{ color: colors.textMuted, fontWeight: "600" }}>
            No 2FA: {report.missingTotp.length}
          </Text>
        </View>
      </Card>

      {report.weak.length === 0 &&
      report.reused.length === 0 &&
      report.missingTotp.length === 0 ? (
        <Card>
          <Text style={{ color: colors.success, fontWeight: "600" }}>
            All logins look strong and protected with 2FA.
          </Text>
        </Card>
      ) : (
        <>
          {report.weak.map((w) => (
            <Card key={`weak-${w.item.id}`}>
              <Text style={{ color: colors.text, fontWeight: "600" }}>
                {w.item.name}
              </Text>
              <Text style={{ color: colors.warning, fontSize: 13 }}>
                WEAK — {w.reason}
              </Text>
            </Card>
          ))}
          {report.reused.map((grp, idx) => (
            <Card key={`reused-${idx}`}>
              <Text style={{ color: colors.text, fontWeight: "600" }}>
                Reused password ({grp.items.length} items)
              </Text>
              <Text style={{ color: colors.danger, fontSize: 13 }}>
                {grp.items.map((it) => it.name).join(", ")}
              </Text>
            </Card>
          ))}
          {report.missingTotp.map((item) => (
            <Card key={`totp-${item.id}`}>
              <Text style={{ color: colors.text, fontWeight: "600" }}>
                {item.name}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                MISSING 2FA — Add a TOTP secret for one-time codes
              </Text>
            </Card>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  score: { fontSize: 22, fontWeight: "700" },
  statsRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
});
