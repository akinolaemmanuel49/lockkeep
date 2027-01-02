import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "@lockkeep/mobile-ui";
import { installCryptoPolyfill } from "../lib/crypto-polyfill";
import { SessionProvider, useSession } from "../context/session";
import { VaultProvider } from "../context/vault";

installCryptoPolyfill();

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
      />
    </>
  );
}

function ThemedRoot() {
  const { apiUrl } = useSession();
  return (
    <ThemeProvider
      product="personal"
      uiSettingsUrl={`${apiUrl}/ui-settings`}
    >
      <VaultProvider>
        <AppStack />
      </VaultProvider>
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
