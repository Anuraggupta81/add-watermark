import { useCallback, useState } from "react";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import {
  getAuthConfig,
  useExchangeOAuthLoginCode,
} from "@workspace/api-client-react";
import { useAuth } from "@/hooks/useAuth";
import {
  APP_OAUTH_REDIRECT_URI,
  encodeBase64Url,
  OAUTH_VERIFIER_KEY,
} from "@/lib/oauth";

WebBrowser.maybeCompleteAuthSession();

const setupMessage =
  "Google sign-in isn't configured. Ask your administrator to check the server settings.";

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("status" in error)) return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function queryString(
  queryParams:
    Record<string, string | string[] | null | undefined> | null | undefined,
  key: string,
): string | null {
  const value = queryParams?.[key];
  return typeof value === "string" ? value : null;
}

function callbackErrorMessage(code: string | null): string | null {
  switch (code) {
    case "cancelled":
      return "Sign-in was cancelled. Tap Sign in with Google to try again.";
    case "not_allowed":
      return "This account isn't allowed. Use your company Google account.";
    case "access_removed":
      return "This account no longer has access. Contact your administrator.";
    case "sign_in_expired":
      return "Sign-in timed out. Tap Sign in with Google to try again.";
    case "sign_in_failed":
      return "Google sign-in could not finish. Check your connection and try again.";
    default:
      return null;
  }
}

export function useOAuthLogin() {
  const auth = useAuth();
  const exchange = useExchangeOAuthLoginCode();
  const [browserPending, setBrowserPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async () => {
    setError(null);
    setBrowserPending(true);

    try {
      const apiDomain = process.env.EXPO_PUBLIC_DOMAIN?.trim();
      if (!apiDomain) {
        setError(setupMessage);
        return;
      }

      const config = await getAuthConfig();
      if (!config.configured) {
        setError(config.message ?? setupMessage);
        return;
      }

      const randomBytes = await Crypto.getRandomBytesAsync(32);
      const verifier = encodeBase64Url(randomBytes);
      const digestHex = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        verifier,
        { encoding: Crypto.CryptoEncoding.HEX },
      );
      const digest = Uint8Array.from(
        digestHex.match(/.{2}/g)?.map((byte) => Number.parseInt(byte, 16)) ??
          [],
      );
      const challenge = encodeBase64Url(digest);
      await SecureStore.setItemAsync(OAUTH_VERIFIER_KEY, verifier);

      const authUrl =
        `https://${apiDomain}/auth/google?challenge=` +
        encodeURIComponent(challenge);
      const result = await WebBrowser.openAuthSessionAsync(
        authUrl,
        APP_OAUTH_REDIRECT_URI,
      );
      if (result.type !== "success") {
        setError(
          "Sign-in was cancelled. Tap Sign in with Google to try again.",
        );
        return;
      }
      if (!result.url.startsWith(`${APP_OAUTH_REDIRECT_URI}?`)) {
        setError("Google sign-in returned an invalid response. Start again.");
        return;
      }

      const callback = Linking.parse(result.url);
      const callbackError = callbackErrorMessage(
        queryString(callback.queryParams, "error"),
      );
      if (callbackError) {
        setError(callbackError);
        return;
      }

      const code = queryString(callback.queryParams, "code");
      if (!code) {
        setError("Google sign-in did not return a login code. Start again.");
        return;
      }

      const storedVerifier = await SecureStore.getItemAsync(OAUTH_VERIFIER_KEY);
      if (!storedVerifier) {
        setError("Sign-in could not be verified. Start again.");
        return;
      }
      const session = await exchange.mutateAsync({
        data: { code, verifier: storedVerifier },
      });
      await auth.acceptSession(session);
    } catch (caught) {
      if (errorStatus(caught) === 410) {
        setError("Sign-in code expired. Tap Sign in with Google to try again.");
      } else if (errorStatus(caught) === 400) {
        setError(
          "Sign-in could not be verified. Tap Sign in with Google to try again.",
        );
      } else {
        setError(
          "Could not contact the sign-in service. Check your connection and try again.",
        );
      }
    } finally {
      await SecureStore.deleteItemAsync(OAUTH_VERIFIER_KEY).catch(() => null);
      setBrowserPending(false);
    }
  }, [auth, exchange]);

  return {
    error,
    isPending: browserPending || exchange.isPending,
    start,
  };
}
