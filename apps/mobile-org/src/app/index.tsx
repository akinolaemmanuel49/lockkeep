import { ActivityIndicator, View } from "react-native";
import { Redirect } from "expo-router";
import { useSession } from "../context/session";
import { useOrgs } from "../context/orgs";
import { useTheme } from "@lockkeep/mobile-ui";
import {
  AuthScreen,
  BiometricGateScreen,
  NoOrgScreen,
} from "../screens/auth-screen";

export default function IndexRoute() {
  const { status, biometricUnlocked } = useSession();
  const { current, loading } = useOrgs();
  const { colors } = useTheme();

  if (status === "loading" || (status === "authed" && loading && !current)) {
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
  if (!biometricUnlocked) return <BiometricGateScreen />;
  if (!current) return <NoOrgScreen />;

  return <Redirect href="/(tabs)/projects" />;
}
