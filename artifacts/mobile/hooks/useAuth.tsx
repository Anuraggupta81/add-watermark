import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import * as SecureStore from "expo-secure-store";
import { useQueryClient } from "@tanstack/react-query";
import {
  getMe,
  refreshSession as requestSessionRefresh,
  setAuthFailureHandler,
  setAuthTokenGetter,
  setServerContactHandler,
} from "@workspace/api-client-react";
import type { AuthSession, Me } from "@workspace/api-client-react";
import { OAUTH_VERIFIER_KEY } from "@/lib/oauth";

const SESSION_KEY = "watermark.auth-session.v1";
const OFFLINE_WINDOW = 7 * 24 * 60 * 60 * 1000;
const apiOrigin = process.env.EXPO_PUBLIC_DOMAIN
  ? `https://${process.env.EXPO_PUBLIC_DOMAIN}`
  : "";

export type StoredSession = AuthSession & { lastContactAt: number };

type AuthContextValue = {
  session: StoredSession | null;
  ready: boolean;
  online: boolean;
  offlineExpired: boolean;
  verificationError: string | null;
  acceptSession: (session: AuthSession) => Promise<void>;
  signOut: () => Promise<void>;
  markServerContact: () => Promise<void>;
  refreshSession: () => Promise<Me["status"] | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<StoredSession | null>(null);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(false);
  const [offlineClock, setOfflineClock] = useState(Date.now());
  const [verificationError, setVerificationError] = useState<string | null>(
    null,
  );
  const sessionRef = useRef<StoredSession | null>(null);

  const updateSession = useCallback((next: StoredSession | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const persistSession = useCallback(
    async (next: StoredSession) => {
      await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(next));
      updateSession(next);
    },
    [updateSession],
  );

  const signOut = useCallback(async () => {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    await SecureStore.deleteItemAsync(OAUTH_VERIFIER_KEY);
    await queryClient.cancelQueries();
    queryClient.clear();
    setVerificationError(null);
    updateSession(null);
    setOnline(false);
  }, [queryClient, updateSession]);

  const markServerContact = useCallback(async () => {
    const current = sessionRef.current;
    setOnline(true);
    if (!current) return;
    await persistSession({ ...current, lastContactAt: Date.now() });
  }, [persistSession]);

  const refreshSession = useCallback(async (): Promise<Me["status"] | null> => {
    const current = sessionRef.current;
    if (!current || !apiOrigin) return null;
    setVerificationError(null);
    if (Date.now() - current.lastContactAt > OFFLINE_WINDOW) {
      setOnline(false);
      return null;
    }

    try {
      if (current.scope === "limited") {
        const me: Me = await getMe();
        const updatedUser = {
          ...current.user,
          email: me.email,
          displayName: me.name,
          role: me.role,
          status: me.status,
          reason: me.reason,
        };
        const limitedSession = {
          ...current,
          user: updatedUser,
          lastContactAt: Date.now(),
        };
        await persistSession(limitedSession);
        setOnline(true);
        return me.status;
      }

      const renewed = await requestSessionRefresh();
      await persistSession({ ...renewed, lastContactAt: Date.now() });
      setOnline(true);
      return renewed.user.status;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "status" in error &&
        (error as { status?: unknown }).status === 401
      ) {
        await signOut();
        return null;
      }
      setVerificationError(
        "Could not check your company access. Connect to the internet and try again.",
      );
      setOnline(false);
      return null;
    }
  }, [persistSession, signOut]);

  const acceptSession = useCallback(
    async (incoming: AuthSession) => {
      setVerificationError(null);
      await persistSession({ ...incoming, lastContactAt: Date.now() });
      setOnline(true);
    },
    [persistSession],
  );

  useEffect(() => {
    setAuthTokenGetter(async () => {
      const raw = await SecureStore.getItemAsync(SESSION_KEY);
      if (!raw) return null;
      const stored = JSON.parse(raw) as StoredSession;
      if (Date.now() - stored.lastContactAt > OFFLINE_WINDOW) return null;
      return stored.token;
    });
    setAuthFailureHandler(signOut);
    setServerContactHandler(markServerContact);
    return () => {
      setAuthTokenGetter(null);
      setAuthFailureHandler(null);
      setServerContactHandler(null);
    };
  }, [markServerContact, signOut]);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      try {
        const raw = await SecureStore.getItemAsync(SESSION_KEY);
        if (raw) {
          const stored = JSON.parse(raw) as StoredSession;
          if (active) updateSession(stored);
        }
        if (active) setReady(true);
        await refreshSession();
      } catch {
        if (active) setReady(true);
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, [refreshSession, updateSession]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshSession();
    });
    return () => subscription.remove();
  }, [refreshSession]);

  useEffect(() => {
    if (!session || online) return;
    const interval = setInterval(() => setOfflineClock(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, [online, session?.lastContactAt]);

  const offlineExpired =
    !!session &&
    !online &&
    offlineClock - session.lastContactAt > OFFLINE_WINDOW;
  const value = useMemo(
    () => ({
      session,
      ready,
      online,
      offlineExpired,
      verificationError,
      acceptSession,
      signOut,
      markServerContact,
      refreshSession,
    }),
    [
      acceptSession,
      markServerContact,
      offlineExpired,
      online,
      ready,
      refreshSession,
      session,
      signOut,
      verificationError,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
