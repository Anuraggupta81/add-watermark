import React, { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import Slider from "@react-native-community/slider";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { Feather } from "@expo/vector-icons";
import {
  getGetSettingsQueryKey,
  useGetSettings,
  useUpdateSettings,
  type WatermarkSettings,
  type WatermarkSettingsInput,
} from "@workspace/api-client-react";
import {
  AppText,
  Card,
  ErrorBanner,
  PrimaryButton,
  SecondaryButton,
  Screen,
} from "@/components/AppUI";
import { WatermarkPreview } from "@/components/WatermarkPreview";
import { useAuth } from "@/hooks/useAuth";
import { useColors } from "@/hooks/useColors";
import { logoHasTransparentPixels } from "@/lib/watermark-renderer";
import { useQueryClient } from "@tanstack/react-query";

type DraftSettings = Pick<
  WatermarkSettings,
  "opacity" | "sizePct" | "spacing" | "angleDeg"
>;
type SelectedLogo = Pick<
  WatermarkSettingsInput,
  "logoBase64" | "logoMime" | "logoWidth" | "logoHeight" | "logoHasTransparency"
>;

const defaultSettings: DraftSettings = {
  opacity: 25,
  sizePct: 15,
  spacing: 1,
  angleDeg: 30,
};

function SliderSetting({
  label,
  value,
  minimum,
  maximum,
  step,
  output,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  step: number;
  output: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  const increment = () => onChange(Math.min(maximum, value + step));
  const decrement = () => onChange(Math.max(minimum, value - step));

  return (
    <View style={styles.sliderBlock}>
      <View style={styles.sliderHeading}>
        <AppText style={styles.sliderLabel}>{label}</AppText>
        <AppText style={{ fontFamily: "Inter_600SemiBold" }}>{output}</AppText>
      </View>
      <Slider
        accessibilityLabel={label}
        accessibilityRole="adjustable"
        accessibilityValue={{
          min: minimum,
          max: maximum,
          now: value,
          text: output,
        }}
        accessibilityActions={[
          { name: "increment", label: `Increase ${label.toLowerCase()}` },
          { name: "decrement", label: `Decrease ${label.toLowerCase()}` },
        ]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "increment") increment();
          if (event.nativeEvent.actionName === "decrement") decrement();
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        minimumValue={minimum}
        maximumValue={maximum}
        step={step}
        value={value}
        disabled={disabled}
        minimumTrackTintColor={colors.primary}
        maximumTrackTintColor={colors.muted}
        thumbTintColor={colors.primary}
        onValueChange={onChange}
        style={[
          styles.slider,
          focused && { borderColor: colors.focus, borderWidth: 2 },
        ]}
        testID={`setting-${label.toLowerCase().replaceAll(" ", "-")}`}
      />
      <View style={styles.rangeLabels}>
        <AppText secondary>{minimum}</AppText>
        <AppText secondary>{maximum}</AppText>
      </View>
    </View>
  );
}

export default function SettingsScreen() {
  const colors = useColors();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const settingsQuery = useGetSettings();
  const updateSettings = useUpdateSettings();
  const isAdmin = auth.session?.user.role === "admin";
  // Every approved user can change their own settings. Admins can change any user's.
  const disabled = !auth.online || updateSettings.isPending;
  const [draft, setDraft] = useState<DraftSettings | null>(null);
  const [selectedLogo, setSelectedLogo] = useState<SelectedLogo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signOutFocused, setSignOutFocused] = useState(false);
  const current = settingsQuery.data;
  const values = useMemo(
    () =>
      draft ?? {
        opacity: current?.opacity ?? defaultSettings.opacity,
        sizePct: current?.sizePct ?? defaultSettings.sizePct,
        spacing: current?.spacing ?? defaultSettings.spacing,
        angleDeg: current?.angleDeg ?? defaultSettings.angleDeg,
      },
    [current, draft],
  );
  const savedLogo =
    current?.logoBase64 &&
    current.logoMime &&
    current.logoWidth &&
    current.logoHeight
      ? {
          logoBase64: current.logoBase64,
          logoMime: current.logoMime as "image/png" | "image/jpeg" | "image/webp",
          logoWidth: current.logoWidth,
          logoHeight: current.logoHeight,
          logoHasTransparency: current.logoHasTransparency ?? false,
        }
      : null;
  const activeLogo = selectedLogo ?? savedLogo;
  const previewSettings = useMemo<WatermarkSettings | null>(() => {
    if (!activeLogo) return current ?? null;
    return {
      ...(current ?? {
        logoBase64: null,
        logoMime: null,
        logoWidth: null,
        logoHeight: null,
        logoHasTransparency: null,
        opacity: defaultSettings.opacity,
        sizePct: defaultSettings.sizePct,
        spacing: defaultSettings.spacing,
        angleDeg: defaultSettings.angleDeg,
        updatedAt: null,
        version: 1,
      }),
      ...activeLogo,
      ...values,
    };
  }, [activeLogo, current, values]);

  const chooseLogo = async () => {
    setError(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: false,
      quality: 1,
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    const mime = asset.mimeType?.toLowerCase();
    const name = asset.fileName?.toLowerCase() ?? "";
    const fallbackMime = name.endsWith(".webp")
      ? "image/webp"
      : name.endsWith(".png")
        ? "image/png"
        : name.endsWith(".jpg") || name.endsWith(".jpeg")
          ? "image/jpeg"
          : null;
    const logoMime =
      mime === "image/webp" || mime === "image/png" || mime === "image/jpeg"
        ? mime
        : mime === "image/jpg"
          ? "image/jpeg"
          : fallbackMime;
    if (!logoMime) {
      setError("Choose a PNG, JPEG or WebP logo.");
      return;
    }
    try {
      const logoBase64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: "base64",
      });
      const hasTransparency = await logoHasTransparentPixels(asset.uri);
      setSelectedLogo({
        logoBase64,
        logoMime,
        logoWidth: asset.width,
        logoHeight: asset.height,
        logoHasTransparency: hasTransparency,
      });
    } catch {
      setError("The logo could not be read. Choose another PNG, JPEG or WebP file.");
    }
  };

  const save = async () => {
    if (!activeLogo) return;
    setError(null);
    const data: WatermarkSettingsInput = {
      ...activeLogo,
      ...values,
    };
    try {
      const result = await updateSettings.mutateAsync({ data });
      queryClient.setQueryData(getGetSettingsQueryKey(), result);
      setSelectedLogo(null);
      setDraft(null);
    } catch (caught) {
      const message =
        caught && typeof caught === "object" && "message" in caught
          ? String((caught as { message: unknown }).message)
          : "The settings could not be saved.";
      setError(`${message} Check your connection and try again.`);
    }
  };

  const confirmSignOut = () => {
    Alert.alert(
      "Sign out?",
      "You will need your company Google account to sign in again.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign out",
          style: "default",
          onPress: () => void auth.signOut(),
        },
      ],
    );
  };

  return (
    <Screen
      title="Logo and settings"
      subtitle={
        isAdmin
          ? "The preview and every batch use the same rendering settings."
          : "These are your watermark settings. Changes apply to your photos only."
      }
    >
      {error ? <ErrorBanner message={error} /> : null}
      {!auth.online ? (
        <Card>
          <AppText>
            Offline settings are read-only. Connect to the company server to
            change the logo or watermark.
          </AppText>
        </Card>
      ) : null}
      <Card>
        <WatermarkPreview settings={previewSettings} />
        <AppText secondary>
          Preview description: {values.opacity}% opacity, logo width{" "}
          {values.sizePct}%, spacing {values.spacing} times the logo width,
          angle {values.angleDeg} degrees.
        </AppText>
      </Card>
      <Card>
        <AppText style={styles.sectionTitle}>Company logo</AppText>
        {activeLogo ? (
          <AppText secondary>
            {activeLogo.logoMime.toUpperCase()} · {activeLogo.logoWidth} ×{" "}
            {activeLogo.logoHeight} px
          </AppText>
        ) : (
          <AppText secondary>No logo selected yet.</AppText>
        )}
        {activeLogo?.logoHasTransparency === false ? (
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.warning,
              {
                backgroundColor: colors.warningBackground,
                borderColor: colors.warning,
              },
            ]}
          >
            <Feather
              name="alert-triangle"
              size={20}
              color={colors.warning}
              accessible={false}
            />
            <AppText style={[styles.warningText, { color: colors.warning }]}>
              This logo has no transparent background, so it will tile as solid
              boxes. Choose a transparent PNG or WebP for the cleanest result.
            </AppText>
          </View>
        ) : null}
        {(
          <SecondaryButton
            label={
              selectedLogo
                ? "Choose a different logo"
                : "Choose PNG, JPEG or WebP logo"
            }
            onPress={() => void chooseLogo()}
            disabled={!auth.online}
            testID="choose-logo"
          />
        )}
      </Card>
      <Card>
        <AppText style={styles.sectionTitle}>Watermark appearance</AppText>
        <SliderSetting
          label="See-through level"
          value={values.opacity}
          minimum={5}
          maximum={80}
          step={1}
          output={`${values.opacity}% opacity`}
          disabled={disabled}
          onChange={(opacity) => setDraft({ ...values, opacity })}
        />
        <SliderSetting
          label="Logo size"
          value={values.sizePct}
          minimum={5}
          maximum={50}
          step={1}
          output={`${values.sizePct}% of photo width`}
          disabled={disabled}
          onChange={(sizePct) => setDraft({ ...values, sizePct })}
        />
        <SliderSetting
          label="Spacing"
          value={values.spacing}
          minimum={0.25}
          maximum={3}
          step={0.25}
          output={`${Number(values.spacing.toFixed(2))}× logo width`}
          disabled={disabled}
          onChange={(spacing) => setDraft({ ...values, spacing })}
        />
        <SliderSetting
          label="Angle"
          value={values.angleDeg}
          minimum={-90}
          maximum={90}
          step={1}
          output={`${values.angleDeg}°`}
          disabled={disabled}
          onChange={(angleDeg) => setDraft({ ...values, angleDeg })}
        />
      </Card>
      {(
        <PrimaryButton
          label="Save changes"
          onPress={() => void save()}
          disabled={disabled || !activeLogo}
          loading={updateSettings.isPending}
          testID="save-settings"
        />
      )}
      <Pressable
        accessibilityLabel="Sign out of Photo Watermarker"
        accessibilityRole="button"
        onFocus={() => setSignOutFocused(true)}
        onBlur={() => setSignOutFocused(false)}
        onPress={confirmSignOut}
        style={({ pressed }) => [
          styles.signOut,
          {
            borderColor: signOutFocused ? colors.focus : colors.controlBorder,
            borderWidth: signOutFocused ? 2 : 1,
            backgroundColor: pressed ? colors.pressedSurface : colors.card,
          },
        ]}
      >
        <Feather name="log-out" size={18} color={colors.link} />
        <Text style={[styles.signOutText, { color: colors.link }]}>
          Sign out
        </Text>
      </Pressable>
      {auth.online ? null : (
        <SecondaryButton
          label="Try connecting"
          accessibilityLabel="Retry the company server connection"
          onPress={() => void auth.refreshSession()}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontFamily: "Inter_600SemiBold", fontSize: 18 },
  sliderBlock: { gap: 5, paddingVertical: 4 },
  sliderHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  sliderLabel: { fontFamily: "Inter_500Medium", flexShrink: 1 },
  slider: { width: "100%", height: 42 },
  rangeLabels: { flexDirection: "row", justifyContent: "space-between" },
  warning: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  warningText: { flex: 1 },
  signOut: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  signOutText: { fontFamily: "Inter_600SemiBold", fontSize: 16 },
});
