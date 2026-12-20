import React from "react";
import { Image, StyleSheet, View } from "react-native";
import appIcon from "../assets/images/icon-coral-reef.png";
import { Feather } from "@expo/vector-icons";
import {
  AppText,
  Card,
  ErrorBanner,
  PrimaryButton,
  Screen,
  WarningBanner,
} from "@/components/AppUI";
import { useAuth } from "@/hooks/useAuth";
import { useOAuthLogin } from "@/hooks/useOAuthLogin";
import { useColors } from "@/hooks/useColors";

export default function SignInScreen() {
  const colors = useColors();
  const auth = useAuth();
  const oauth = useOAuthLogin();

  return (
    <Screen
      title="Sign in"
      subtitle="Sign in with a verified Google account. New accounts need admin approval."
    >
      <View style={styles.brand}>
        <Image
          source={appIcon}
          accessibilityLabel="Photo Watermarker app icon"
          style={styles.icon}
        />
        <AppText style={styles.brandName}>Photo Watermarker</AppText>
      </View>
      {auth.offlineExpired ? (
        <WarningBanner message="Go online to verify your company account before using the app." />
      ) : null}
      {oauth.error ? <ErrorBanner message={oauth.error} /> : null}
      <Card>
        <AppText>
          Photos stay on this phone. Only your logo, watermark settings, and
          batch history are sent to the company server.
        </AppText>
      </Card>
      <PrimaryButton
        label="Sign in with Google"
        accessibilityLabel="Sign in with Google using the system browser"
        testID="google-sign-in"
        onPress={() => void oauth.start()}
        loading={oauth.isPending}
      />
      {auth.offlineExpired ? (
        <PrimaryButton
          label="Retry company verification"
          accessibilityLabel="Retry verification with the company server"
          onPress={() => void auth.refreshSession()}
        />
      ) : null}
      <View style={styles.privacy}>
        <Feather name="lock" size={17} color={colors.mutedForeground} />
        <AppText secondary>Secure browser sign-in</AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: "center", gap: 12, paddingVertical: 14 },
  icon: { width: 76, height: 76, borderRadius: 20 },
  brandName: { fontFamily: "Inter_700Bold", fontSize: 21 },
  privacy: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
});
