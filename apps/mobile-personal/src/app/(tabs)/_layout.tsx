import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSession } from "../../context/session";
import { useVault } from "../../context/vault";
import { useTheme } from "@lockkeep/mobile-ui";

export default function TabsLayout() {
  const { status, me } = useSession();
  const { locked } = useVault();
  const { colors } = useTheme();

  if (status !== "authed" || !me?.vault.hasVault || locked) {
    return <Redirect href="/" />;
  }

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
      }}
    >
      <Tabs.Screen
        name="vault"
        options={{
          title: "Vault",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="shield-checkmark-outline" color={typeof color === "string" ? color : colors.textMuted} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="generator"
        options={{
          title: "Generator",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="key-outline" color={typeof color === "string" ? color : colors.textMuted} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="health"
        options={{
          title: "Health",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="pulse-outline" color={typeof color === "string" ? color : colors.textMuted} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Settings",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="settings-outline" color={typeof color === "string" ? color : colors.textMuted} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
