import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "@lockkeep/mobile-ui";
import { SessionProvider, useSession } from "../context/session";
import { OrgsProvider } from "../context/orgs";

function AppStack() {
  const { dark, colors } = useTheme();
  return (
    <>
      <StatusBar style={dark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen
          name="project/[slug]"
          options={{
            headerShown: true,
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.text,
            title: "Project Secrets",
          }}
        />
      </Stack>
    </>
  );
}

function ThemedRoot() {
  const { personalUrl } = useSession();
  return (
    <ThemeProvider
      product="org"
      uiSettingsUrl={`${personalUrl}/ui-settings`}
    >
      <OrgsProvider>
        <AppStack />
      </OrgsProvider>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <ThemedRoot />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
