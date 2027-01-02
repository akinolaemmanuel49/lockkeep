import { ActivityIndicator, View } from "react-native";
import { Redirect } from "expo-router";
import { useSession } from "../context/session";
import { useVault } from "../context/vault";
import { useTheme } from "@lockkeep/mobile-ui";
import {
  AuthScreen,
  OnboardingScreen,
  UnlockScreen,
} from "../screens/auth-screen";

export default function IndexRoute() {
  const { status, me } = useSession();
  const { locked } = useVault();
  const { colors } = useTheme();

  if (status === "loading") {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (status === "anon") return <AuthScreen />;
  if (!me?.vault.hasVault) return <OnboardingScreen />;
  if (locked) return <UnlockScreen />;

  return <Redirect href="/(tabs)/vault" />;
}
