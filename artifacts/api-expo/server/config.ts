import { hasValidAdminEmails } from "./oauth-policy";

export const SIGN_IN_SETUP_MESSAGE =
  "Google sign-in isn't configured. Ask your administrator to check the server settings.";

function env(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

// Public HTTPS origin of this API (used for the mobile callback).
function publicApiOrigin(): string | null {
  const configured = env("API_PUBLIC_ORIGIN");
  if (!configured) return null;
  try {
    const parsed = new URL(configured);
    if (
      parsed.protocol === "https:" &&
      parsed.username === "" &&
      parsed.password === "" &&
      parsed.pathname === "/" &&
      !parsed.search &&
      !parsed.hash
    ) {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

// Web sign-in returns Google's code to the web app (for example
// https://<app>/callback, or http://localhost:5173/callback in development).
function validWebCallbackUri(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    const isLocal =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocal) return null;
    if (parsed.username || parsed.password || parsed.hash) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function readConfig() {
  const clientId = env("GOOGLE_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET");
  const sessionSecret = env("SESSION_SECRET");
  const adminEmails = env("ADMIN_EMAILS");
  const origin = publicApiOrigin();
  const webCallbackUri = validWebCallbackUri(env("WEB_OAUTH_CALLBACK_URI"));
  const configured =
    !!clientId &&
    !!clientSecret &&
    !!sessionSecret &&
    hasValidAdminEmails(adminEmails) &&
    (!!webCallbackUri || !!origin);

  return {
    configured,
    message: configured ? null : SIGN_IN_SETUP_MESSAGE,
    clientId,
    clientSecret,
    sessionSecret,
    origin,
    webCallbackUri,
    companyDomain: env("COMPANY_DOMAIN"),
    adminEmails,
  };
}

export type ApiConfig = ReturnType<typeof readConfig>;
