import { UpdateSettingsBody, type WatermarkSettings } from "@workspace/api-zod";
import { requireSession } from "../../server/auth";
import { readConfig } from "../../server/config";
import { ApiError, apiError, handle, readJson } from "../../server/http";
import { findUserById, getWatermarkSettings, saveWatermarkSettings } from "../../server/store";
import { storageConfigured } from "../../server/supabase";
import type { WatermarkSettingsRecord } from "../../server/types";

function toSettings(row: WatermarkSettingsRecord | null): WatermarkSettings {
  return {
    logoBase64: row?.logoBase64 ?? null,
    logoMime: row?.logoMime ?? null,
    logoWidth: row?.logoWidth ?? null,
    logoHeight: row?.logoHeight ?? null,
    logoHasTransparency: row?.logoHasTransparency ?? null,
    opacity: row?.opacity ?? 25,
    sizePct: row?.sizePct ?? 15,
    spacing: (row?.spacing ?? 100) / 100,
    angleDeg: row?.angleDeg ?? 30,
    updatedAt: row?.updatedAt ?? null,
    version: row?.version ?? 1,
  };
}

function requiredSecret(): string {
  const secret = readConfig().sessionSecret;
  if (!secret) throw new Error("SESSION_SECRET must be configured.");
  return secret;
}

// Each approved user has their own settings. Admins can read and change any
// user's settings by passing ?userId=. Other users get 403.
async function targetUser(request: Request, self: { id: number; role: string }) {
  const raw = new URL(request.url).searchParams.get("userId");
  if (raw === null) return { id: self.id, editingOther: false };
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new ApiError(400, "INVALID_USER_ID", "Choose a valid user.");
  }
  if (id === self.id) return { id, editingOther: false };
  if (self.role !== "admin") {
    throw new ApiError(403, "ADMIN_REQUIRED", "Only admins can change another user's settings.");
  }
  if (!(await findUserById(id))) {
    throw new ApiError(404, "USER_NOT_FOUND", "This user was not found.");
  }
  return { id, editingOther: true };
}

export function GET(request: Request) {
  return handle(async () => {
    const session = await requireSession(request, requiredSecret(), "approved");
    if (session instanceof Response) return session;
    const target = await targetUser(request, session.user);
    // Without storage configured, the defaults are shown.
    const row = storageConfigured() ? await getWatermarkSettings(target.id) : null;
    return Response.json(toSettings(row));
  });
}

export function PUT(request: Request) {
  return handle(async () => {
    const session = await requireSession(request, requiredSecret(), "approved");
    if (session instanceof Response) return session;
    const { user } = session;
    const target = await targetUser(request, user);
    if (!storageConfigured()) {
      throw new ApiError(503, "STORAGE_NOT_CONFIGURED", "Logo settings need storage, which is not configured.");
    }

    const input = UpdateSettingsBody.parse(await readJson(request));
    const tooLarge = apiError(400, "Choose a PNG, JPEG or WebP logo under 5 MB.", "LOGO_TOO_LARGE");
    if (input.logoBase64.length > 7_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.logoBase64)) {
      return tooLarge;
    }
    const decodedLength = Math.floor((input.logoBase64.length * 3) / 4);
    if (decodedLength === 0 || decodedLength > 5 * 1024 * 1024) return tooLarge;

    const previous = await getWatermarkSettings(target.id);
    const saved = await saveWatermarkSettings(target.id, {
      logoBase64: input.logoBase64,
      logoMime: input.logoMime,
      logoWidth: input.logoWidth,
      logoHeight: input.logoHeight,
      logoHasTransparency: input.logoHasTransparency,
      opacity: input.opacity,
      sizePct: input.sizePct,
      spacing: Math.round(input.spacing * 100),
      angleDeg: input.angleDeg,
      updatedBy: user.id,
      updatedAt: new Date(),
      version: (previous?.version ?? 0) + 1,
    });
    return Response.json(toSettings(saved));
  });
}
