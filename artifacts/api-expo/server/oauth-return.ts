export type OAuthClientType = "mobile" | "web";

export type OAuthReturnResult =
  | { kind: "code"; code: string }
  | { kind: "error"; error: string };

const MOBILE_RETURN_URI = "photowatermarker://auth/callback";
const WEB_RETURN_PATH = "/web-auth/callback";

function requireHttpsOrigin(origin: string): URL {
  const parsed = new URL(origin);
  if (
    parsed.protocol !== "https:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new Error("The web OAuth return origin must be an HTTPS origin.");
  }
  return parsed;
}

export function buildOAuthReturnUrl(
  clientType: OAuthClientType,
  origin: string | null,
  result: OAuthReturnResult,
): string {
  const target =
    clientType === "web"
      ? new URL(WEB_RETURN_PATH, requireHttpsOrigin(origin ?? ""))
      : new URL(MOBILE_RETURN_URI);

  if (result.kind === "code") {
    target.searchParams.set("code", result.code);
  } else {
    target.searchParams.set("error", result.error);
  }
  return target.toString();
}
