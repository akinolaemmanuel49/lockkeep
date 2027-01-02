import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSession } from "../../context/session";
import { useOrgs } from "../../context/orgs";
import { useTheme } from "@lockkeep/mobile-ui";

export default function TabsLayout() {
  const { status, biometricUnlocked } = useSession();
  const { current } = useOrgs();
  const { colors } = useTheme();

  if (status !== "authed" || !biometricUnlocked || !current) {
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
        name="projects"
        options={{
          title: "Projects",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="folder-outline" color={typeof color === "string" ? color : colors.textMuted} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="members"
        options={{
          title: "Members",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="people-outline" color={typeof color === "string" ? color : colors.textMuted} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="audit"
        options={{
          title: "Audit",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list-outline" color={typeof color === "string" ? color : colors.textMuted} size={size} />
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
