import React, { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  findNodeHandle,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";

export function Screen({
  title,
  subtitle,
  refreshing,
  onRefresh,
  children,
}: {
  title: string;
  subtitle?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  const heading = useRef<React.ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (Platform.OS === "web") return;
    const timer = setTimeout(() => {
      const node = findNodeHandle(heading.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 250);
    return () => clearTimeout(timer);
  }, []);

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={[styles.safeArea, { backgroundColor: colors.background }]}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={!!refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          ) : undefined
        }
      >
        <View style={styles.headingBlock}>
          <Text
            ref={heading}
            accessibilityRole="header"
            style={[styles.title, { color: colors.foreground }]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: object;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: colors.radius,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function AppText({
  children,
  style,
  secondary = false,
  accessibilityLiveRegion,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  secondary?: boolean;
  accessibilityLiveRegion?: "none" | "polite" | "assertive";
}) {
  const colors = useColors();
  return (
    <Text
      accessibilityLiveRegion={accessibilityLiveRegion}
      style={[
        styles.body,
        { color: secondary ? colors.mutedForeground : colors.foreground },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  accessibilityLabel,
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      testID={testID}
      disabled={disabled || loading}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primaryButton,
        {
          backgroundColor: pressed ? colors.primaryPressed : colors.primary,
          borderColor: focused ? colors.focus : colors.primary,
        },
        (disabled || loading) && styles.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.primaryForeground} />
      ) : (
        <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function SecondaryButton({
  label,
  onPress,
  accessibilityLabel,
  disabled = false,
  testID,
  style,
}: {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      testID={testID}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.secondaryButton,
        style,
        {
          backgroundColor: pressed ? colors.pressedSurface : colors.secondary,
          borderColor: focused ? colors.focus : colors.controlBorder,
          borderWidth: focused ? 2 : 1,
        },
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.foreground }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[
        styles.banner,
        {
          backgroundColor: colors.errorBackground,
          borderColor: colors.destructive,
        },
      ]}
    >
      <Feather
        name="alert-circle"
        size={20}
        color={colors.destructive}
        accessible={false}
        importantForAccessibility="no"
      />
      <Text
        style={[styles.body, styles.bannerText, { color: colors.destructive }]}
      >
        {message}
      </Text>
    </View>
  );
}

export function WarningBanner({ message }: { message: string }) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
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
        importantForAccessibility="no"
      />
      <Text style={[styles.body, styles.bannerText, { color: colors.warning }]}>
        {message}
      </Text>
    </View>
  );
}

export function RowLink({
  title,
  subtitle,
  icon,
  badge,
  onPress,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  badge?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityLabel={`${title}. ${subtitle}${badge ? `. ${badge}` : ""}`}
      accessibilityRole="button"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.rowLink,
        {
          backgroundColor: pressed ? colors.pressedSurface : colors.card,
          borderColor: colors.focus,
          borderWidth: focused ? 2 : 0,
        },
      ]}
    >
      <View style={styles.rowIcon}>{icon}</View>
      <View style={styles.rowCopy}>
        <AppText style={styles.rowTitle}>{title}</AppText>
        <AppText secondary>{subtitle}</AppText>
      </View>
      {badge ? (
        <View
          style={[
            styles.rowBadge,
            {
              backgroundColor: colors.accent,
              borderColor: colors.accent,
            },
          ]}
        >
          <Text
            style={[styles.rowBadgeText, { color: colors.accentForeground }]}
          >
            {badge}
          </Text>
        </View>
      ) : null}
      <AppText secondary>›</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 32,
    gap: 18,
  },
  headingBlock: { gap: 5, paddingBottom: 3 },
  title: { fontFamily: "Inter_700Bold", fontSize: 28 },
  subtitle: { fontFamily: "Inter_400Regular", fontSize: 16 },
  card: { borderWidth: 1, padding: 16, gap: 12 },
  body: { fontFamily: "Inter_400Regular", fontSize: 16 },
  primaryButton: {
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
  },
  secondaryButton: {
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 16,
    textAlign: "center",
  },
  disabled: { opacity: 0.5 },
  banner: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  bannerText: { flex: 1 },
  rowLink: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
  },
  rowIcon: { width: 34, alignItems: "center" },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: "Inter_600SemiBold" },
  rowBadge: {
    minHeight: 28,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  rowBadgeText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    textAlign: "center",
  },
});
