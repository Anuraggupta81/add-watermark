import React, { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import {
  AppText,
  Card,
  ErrorBanner,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from "@/components/AppUI";
import { useAuth } from "@/hooks/useAuth";
import { useOAuthLogin } from "@/hooks/useOAuthLogin";

export default function WaitingForApprovalScreen() {
  const auth = useAuth();
  const oauth = useOAuthLogin();
  const [checking, setChecking] = useState(false);
  const isApproved = auth.session?.user.status === "approved";

  const checkAgain = async () => {
    setChecking(true);
    try {
      const status = await auth.refreshSession();
      if (status === "approved") await oauth.start();
    } finally {
      setChecking(false);
    }
  };

  const confirmSignOut = () => {
    Alert.alert(
      "Sign out?",
      "You can sign in with your company Google account again later.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", onPress: () => void auth.signOut() },
      ],
    );
  };

  return (
    <Screen
      title={isApproved ? "Access approved" : "Waiting for approval"}
      subtitle="Your company admin controls access to the watermarking workspace."
    >
      {auth.verificationError ? (
        <ErrorBanner message={auth.verificationError} />
      ) : null}
      {oauth.error ? <ErrorBanner message={oauth.error} /> : null}
      <Card>
        <View style={styles.statusMark}>
          <AppText accessibilityLiveRegion="polite" style={styles.statusText}>
            {isApproved
              ? "Your request is approved. Sign in with Google to continue."
              : "Request sent. You'll get access once an admin approves it."}
          </AppText>
        </View>
        {auth.session?.user.email ? (
          <AppText secondary>{auth.session.user.email}</AppText>
        ) : null}
      </Card>
      <PrimaryButton
        label="Check again"
        accessibilityLabel="Check your access approval status"
        testID="check-approval"
        onPress={() => void checkAgain()}
        loading={checking || oauth.isPending}
      />
      <SecondaryButton
        label="Sign out"
        accessibilityLabel="Sign out of Photo Watermarker"
        onPress={confirmSignOut}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  statusMark: { minHeight: 48, justifyContent: "center" },
  statusText: { fontFamily: "Inter_600SemiBold", fontSize: 18 },
});
