import React, { useEffect } from "react";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { setBaseUrl } from "@workspace/api-client-react";
import { Redirect, Stack, usePathname } from "expo-router";
import { ActivityIndicator, Platform, View } from "react-native";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import { useColors } from "@/hooks/useColors";

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});
const persister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: "watermark.server-cache.v1",
  throttleTime: 1_000,
});
const apiDomain = process.env.EXPO_PUBLIC_DOMAIN;
setBaseUrl(apiDomain ? `https://${apiDomain}` : null);

function RootLayoutNav() {
  const { session, ready, offlineExpired } = useAuth();
  const pathname = usePathname();
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator accessibilityLabel="Loading saved session" />
      </View>
    );
  }
  if ((!session || offlineExpired) && pathname !== "/signin") {
    return <Redirect href="/signin" />;
  }
  if (session && !offlineExpired && session.scope === "limited") {
    const accessRoute =
      session.user.status === "denied" ? "/not-approved" : "/waiting";
    if (pathname !== accessRoute) return <Redirect href={accessRoute} />;
  }
  if (
    session &&
    !offlineExpired &&
    session.scope === "full" &&
    session.user.status === "approved" &&
    (pathname === "/signin" ||
      pathname === "/waiting" ||
      pathname === "/not-approved")
  ) {
    return <Redirect href="/(tabs)" />;
  }
  if (
    session?.scope === "full" &&
    session.user.role !== "admin" &&
    pathname === "/admin"
  ) {
    return <Redirect href="/(tabs)" />;
  }
  return (
    <Stack screenOptions={{ headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="signin" options={{ headerShown: false }} />
      <Stack.Screen name="waiting" options={{ headerShown: false }} />
      <Stack.Screen name="not-approved" options={{ headerShown: false }} />
      <Stack.Screen name="admin" options={{ headerShown: false }} />
      <Stack.Screen name="process" options={{ title: "Watermark photos" }} />
      <Stack.Screen name="done" options={{ title: "Batch complete" }} />
      <Stack.Screen name="folder" options={{ title: "Saved photos" }} />
    </Stack>
  );
}

export default function RootLayout() {
  const colors = useColors();
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    const fallbackTimer = setTimeout(() => {
      void SplashScreen.hideAsync();
    }, 2500);
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
    return () => clearTimeout(fallbackTimer);
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    if (Platform.OS !== "web") {
      void SystemUI.setBackgroundColorAsync(colors.background);
    }
  }, [colors.background]);

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{ persister, maxAge: 7 * 24 * 60 * 60 * 1000 }}
        >
          <GestureHandlerRootView>
            <KeyboardProvider>
              <AuthProvider>
                <RootLayoutNav />
              </AuthProvider>
            </KeyboardProvider>
          </GestureHandlerRootView>
        </PersistQueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
