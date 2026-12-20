import { UpdateSettingsBody, type WatermarkSettings } from "@workspace/api-zod";
import { canEditSettings } from "../../server/access";
import { storageConfigured } from "../../server/d1";
import { requireSession } from "../../server/auth";
import { readConfig } from "../../server/config";
import { apiError, handle, readJson } from "../../server/http";
import {
  getWatermarkSettings,
  saveWatermarkSettings,
} from "../../server/store";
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

export function GET(request: Request) {
  return handle(async () => {
    const session = await requireSession(request, requiredSecret(), "approved");
    if (session instanceof Response) return session;
    return Response.json(toSettings(storageConfigured() ? await getWatermarkSettings() : null));
  });
}

export function PUT(request: Request) {
  return handle(async () => {
    const session = await requireSession(request, requiredSecret(), "approved");
    if (session instanceof Response) return session;
    const { user } = session;
    if (!storageConfigured()) {
      return apiError(503, "Logo settings need storage, which is not configured.", "STORAGE_NOT_CONFIGURED");
    }
    if (!canEditSettings(user.role)) {
      return apiError(
        403,
        "Only admins can change logo and watermark settings.",
        "ADMIN_REQUIRED",
      );
    }

    const input = UpdateSettingsBody.parse(await readJson(request));
    const tooLarge = apiError(
      400,
      "Choose a PNG or WebP logo under 5 MB.",
      "LOGO_TOO_LARGE",
    );
    if (
      input.logoBase64.length > 7_000_000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(input.logoBase64)
    ) {
      return tooLarge;
    }
    const decodedLength = Math.floor((input.logoBase64.length * 3) / 4);
    if (decodedLength === 0 || decodedLength > 5 * 1024 * 1024) {
      return tooLarge;
    }

    const previous = await getWatermarkSettings();
    const saved = await saveWatermarkSettings({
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
