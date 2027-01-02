import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { installCryptoPolyfill } from "../lib/crypto-polyfill";
import { ThemeProvider, useTheme } from "@lockkeep/mobile-ui";
import { SessionProvider } from "../context/session";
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

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <SessionProvider>
          <VaultProvider>
            <AppStack />
          </VaultProvider>
        </SessionProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
