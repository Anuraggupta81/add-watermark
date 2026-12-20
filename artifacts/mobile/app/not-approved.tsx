import React from "react";
import { Alert } from "react-native";
import { AppText, Card, PrimaryButton, Screen } from "@/components/AppUI";
import { useAuth } from "@/hooks/useAuth";

export default function NotApprovedScreen() {
  const auth = useAuth();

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
    <Screen title="Not approved">
      <Card>
        <AppText accessibilityLiveRegion="polite">
          Your request wasn&apos;t approved. Contact your admin.
        </AppText>
        {auth.session?.user.reason ? (
          <AppText secondary>Reason: {auth.session.user.reason}</AppText>
        ) : null}
      </Card>
      <PrimaryButton
        label="Sign out"
        accessibilityLabel="Sign out of Photo Watermarker"
        onPress={confirmSignOut}
      />
    </Screen>
  );
}
