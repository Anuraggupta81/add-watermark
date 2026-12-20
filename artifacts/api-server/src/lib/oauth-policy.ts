import type { AccessStatus, AppRole } from "@workspace/db";

export type GoogleProfile = {
  email?: string;
  email_verified?: boolean;
  hd?: string;
  name?: string;
};

export type OAuthAccount = {
  id: number;
  email: string;
  displayName: string;
  role: AppRole;
  status: AccessStatus;
  active: boolean;
};

export type OAuthAccountRepository = {
  findByEmail: (email: string) => Promise<OAuthAccount | null>;
  createPending: (
    email: string,
    displayName: string,
  ) => Promise<OAuthAccount | null>;
  promoteAdmin: (
    email: string,
    displayName: string,
  ) => Promise<OAuthAccount | null>;
};

export class GoogleIdentityRejected extends Error {
  constructor() {
    super(
      "Google account could not be verified or is outside the allowed domain.",
    );
    this.name = "GoogleIdentityRejected";
  }
}

export class AccountAccessRemoved extends Error {
  constructor() {
    super("This account no longer has access.");
    this.name = "AccountAccessRemoved";
  }
}

export function normalizeAdminEmails(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function hasValidAdminEmails(value: string | undefined): boolean {
  const emails = normalizeAdminEmails(value);
  return (
    emails.size > 0 &&
    [...emails].every((email) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
  );
}

export function verifyGoogleProfile(
  profile: GoogleProfile,
  companyDomain: string | undefined,
): { email: string; displayName: string } {
  const email = profile.email?.trim().toLowerCase();
  if (!email || profile.email_verified !== true) {
    throw new GoogleIdentityRejected();
  }

  const requiredDomain = companyDomain?.trim().toLowerCase();
  if (requiredDomain && profile.hd?.trim().toLowerCase() !== requiredDomain) {
    throw new GoogleIdentityRejected();
  }

  return {
    email,
    displayName: profile.name?.trim() || email.split("@")[0] || email,
  };
}

export async function resolveGoogleAccount(
  profile: GoogleProfile,
  config: { companyDomain?: string; adminEmails?: string },
  repository: OAuthAccountRepository,
): Promise<OAuthAccount> {
  const identity = verifyGoogleProfile(profile, config.companyDomain);
  const isConfiguredAdmin = normalizeAdminEmails(config.adminEmails).has(
    identity.email,
  );

  if (isConfiguredAdmin) {
    const promoted = await repository.promoteAdmin(
      identity.email,
      identity.displayName,
    );
    if (!promoted)
      throw new Error("Configured admin account could not be loaded.");
    return promoted;
  }

  let account = await repository.findByEmail(identity.email);
  if (!account) {
    account = await repository.createPending(
      identity.email,
      identity.displayName,
    );
  }
  if (!account) throw new Error("Account could not be created or loaded.");
  if (!account.active || account.status === "removed") {
    throw new AccountAccessRemoved();
  }
  return account;
}
