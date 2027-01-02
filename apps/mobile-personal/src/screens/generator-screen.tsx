import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { generatePassword, passwordStrength } from "@lockkeep/core";
import { useTheme } from "../theme";
import { Card, PrimaryButton } from "../components/ui";

export function GeneratorScreen() {
  const { colors } = useTheme();
  const [length, setLength] = useState(20);
  const [symbols, setSymbols] = useState(true);
  const [password, setPassword] = useState(() => generatePassword(20, true));

  const regen = (nextLen = length, nextSym = symbols) => {
    setPassword(generatePassword(nextLen, nextSym));
  };

  const strength = passwordStrength(password);

  const copy = async () => {
    await Clipboard.setStringAsync(password);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("Copied", "Generated password copied to clipboard.");
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={styles.container}
    >
      <Card>
        <Text selectable style={[styles.password, { color: colors.text }]}>
          {password}
        </Text>
        <Text style={{ color: colors.accent, fontWeight: "600" }}>
          Strength: {strength.label}
        </Text>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <PrimaryButton title="Regenerate" onPress={() => regen()} />
          </View>
          <View style={{ flex: 1 }}>
            <PrimaryButton title="Copy" variant="secondary" onPress={() => void copy()} />
          </View>
        </View>
      </Card>

      <Card>
        <View style={styles.row}>
          <Text style={{ color: colors.text, flex: 1, fontWeight: "600" }}>
            Length: {length}
          </Text>
          <PrimaryButton
            title="-2"
            variant="secondary"
            onPress={() => {
              const n = Math.max(8, length - 2);
              setLength(n);
              regen(n, symbols);
            }}
          />
          <PrimaryButton
            title="+2"
            variant="secondary"
            onPress={() => {
              const n = Math.min(64, length + 2);
              setLength(n);
              regen(n, symbols);
            }}
          />
        </View>
        <View style={styles.row}>
          <Text style={{ color: colors.text, flex: 1 }}>Include symbols (!@#)</Text>
          <Switch
            value={symbols}
            onValueChange={(v) => {
              setSymbols(v);
              regen(length, v);
            }}
          />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  password: { fontSize: 18, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});
