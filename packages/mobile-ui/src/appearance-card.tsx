import { StyleSheet, Switch, Text, View } from "react-native";
import { useTheme } from "./theme";
import { Card } from "./ui";

export function AppearanceCard() {
  const { colors, dark, toggleDark, corners, setCorners } = useTheme();
  return (
    <Card>
      <Text style={[styles.heading, { color: colors.text }]}>Appearance</Text>
      <View style={styles.row}>
        <Text style={{ color: colors.text, flex: 1 }}>Dark mode</Text>
        <Switch value={dark} onValueChange={toggleDark} />
      </View>
      <View style={styles.row}>
        <Text style={{ color: colors.text, flex: 1 }}>Sharp corners</Text>
        <Switch
          value={corners === "sharp"}
          onValueChange={(v) => setCorners(v ? "sharp" : "rounded")}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 17, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});
