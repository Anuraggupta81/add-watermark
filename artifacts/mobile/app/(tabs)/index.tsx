import React from "react";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import {
  useGetAdminRequests,
  useGetSettings,
} from "@workspace/api-client-react";
import {
  AppText,
  Card,
  PrimaryButton,
  RowLink,
  Screen,
} from "@/components/AppUI";
import { WatermarkPreview } from "@/components/WatermarkPreview";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/hooks/useAuth";
import { monthFolderName } from "@/lib/file-names";

export default function HomeScreen() {
  const colors = useColors();
  const auth = useAuth();
  const settings = useGetSettings();
  const isAdmin = auth.session?.user.role === "admin";
  const adminRequests = useGetAdminRequests({
    query: { enabled: isAdmin },
  });
  const hasLogo = !!settings.data?.logoBase64;

  return (
    <Screen
      title="Photo Watermarker"
      subtitle="A clear, repeatable watermark for every company photo."
    >
      <Card>
        <WatermarkPreview settings={settings.data ?? null} />
        <AppText secondary>
          {hasLogo
            ? "Your transparent logo repeats across the full photo."
            : "Set your logo to see a live watermark preview."}
        </AppText>
      </Card>
      {!hasLogo ? (
        <Card>
          <AppText style={{ fontFamily: "Inter_600SemiBold", fontSize: 18 }}>
            Set your logo to start
          </AppText>
          <AppText secondary>
            Choose the company PNG or WebP logo in Logo and settings.
          </AppText>
          <RowLink
            title="Logo and settings"
            subtitle="Choose a logo and tune the watermark"
            icon={<Feather name="sliders" size={21} color={colors.primary} />}
            onPress={() => router.push("/settings")}
          />
        </Card>
      ) : null}
      <PrimaryButton
        label="Watermark photos"
        testID="watermark-photos"
        accessibilityLabel="Choose up to 10 photos to watermark"
        disabled={!hasLogo}
        onPress={() => router.push("/process")}
      />
      <AppText secondary style={{ textAlign: "center" }}>
        Up to 10 photos at a time
      </AppText>
      <Card>
        <AppText style={{ fontFamily: "Inter_600SemiBold" }}>
          Saving to Pictures/{monthFolderName(new Date())}
        </AppText>
      </Card>
      {hasLogo ? (
        <RowLink
          title="Logo and settings"
          subtitle="Logo, opacity, size, spacing and angle"
          icon={<Feather name="sliders" size={21} color={colors.primary} />}
          onPress={() => router.push("/settings")}
        />
      ) : null}
      <RowLink
        title="History"
        subtitle="Saved photos and recent batches"
        icon={<Feather name="clock" size={21} color={colors.primary} />}
        onPress={() => router.push("/history")}
      />
      {isAdmin ? (
        <RowLink
          title="Admin"
          subtitle="Review requests and manage approved users"
          badge={`Access requests (${adminRequests.data?.length ?? 0})`}
          icon={<Feather name="shield" size={21} color={colors.primary} />}
          onPress={() => router.push("/admin")}
        />
      ) : null}
    </Screen>
  );
}
