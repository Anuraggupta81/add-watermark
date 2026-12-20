import { Router, type Request, type Response } from "express";
import {
  CreateBatchBody,
  UpdateSettingsBody,
  type Batch,
  type BatchItem,
  type WatermarkSettings,
} from "@workspace/api-zod";
import { canEditSettings, canViewBatch } from "../lib/access";
import { approvedRequired, currentUser } from "../lib/auth";
import { logger } from "../lib/logger";
import {
  getWatermarkSettings,
  insertBatch,
  listBatchItems,
  listBatches,
  setWatermarkSettings,
  type BatchItemRecord,
  type BatchRecord,
  type WatermarkSettingsRecord,
} from "../lib/store";

const router = Router();

function apiError(
  res: Response,
  status: number,
  error: string,
  code: string,
): void {
  res.status(status).json({ error, code });
}

function toSettings(row: WatermarkSettingsRecord | null): WatermarkSettings {
  return {
    logoBase64: row?.logoImage ? row.logoImage.toString("base64") : null,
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

function toBatch(row: BatchRecord, items: BatchItemRecord[]): Batch {
  return {
    id: row.id,
    userId: row.userId,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    photoCount: row.photoCount,
    successCount: row.successCount,
    failedCount: row.failedCount,
    folder: row.folder,
    settingsVersion: row.settingsVersion,
    items: items.map((item): BatchItem => ({
      id: item.id,
      originalName: item.originalName,
      outputName: item.outputName,
      status: item.status,
      errorMessage: item.errorMessage,
    })),
  };
}

router.get("/settings", approvedRequired, async (_req, res, next) => {
  try {
    res.json(toSettings(getWatermarkSettings()));
  } catch (error) {
    next(error);
  }
});

router.put("/settings", approvedRequired, async (req, res, next) => {
  const user = currentUser(req);
  if (!canEditSettings(user.role)) {
    apiError(
      res,
      403,
      "Only admins can change logo and watermark settings.",
      "ADMIN_REQUIRED",
    );
    return;
  }

  try {
    const input = UpdateSettingsBody.parse(req.body);
    if (
      input.logoBase64.length > 7_000_000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(input.logoBase64)
    ) {
      apiError(
        res,
        400,
        "Choose a PNG or WebP logo under 5 MB.",
        "LOGO_TOO_LARGE",
      );
      return;
    }
    const image = Buffer.from(input.logoBase64, "base64");
    if (image.length === 0 || image.length > 5 * 1024 * 1024) {
      apiError(
        res,
        400,
        "Choose a PNG or WebP logo under 5 MB.",
        "LOGO_TOO_LARGE",
      );
      return;
    }
    const previous = getWatermarkSettings();
    const row = setWatermarkSettings({
      logoImage: image,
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
    res.json(toSettings(row));
  } catch (error) {
    next(error);
  }
});

router.get("/batches", approvedRequired, async (req, res, next) => {
  try {
    const user = currentUser(req);
    const visibleRows = listBatches()
      .filter((row) => canViewBatch(user.role, user.id, row.userId))
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    const items = listBatchItems(visibleRows.map((row) => row.id));
    const grouped = new Map<number, BatchItemRecord[]>();
    for (const item of items) {
      const existing = grouped.get(item.batchId) ?? [];
      existing.push(item);
      grouped.set(item.batchId, existing);
    }
    res.json(visibleRows.map((row) => toBatch(row, grouped.get(row.id) ?? [])));
  } catch (error) {
    next(error);
  }
});

router.post("/batches", approvedRequired, async (req, res, next) => {
  try {
    const user = currentUser(req);
    const input = CreateBatchBody.parse(req.body);
    const saved = input.items.filter((item) => item.status === "saved").length;
    const failed = input.items.length - saved;
    if (
      input.photoCount !== input.items.length ||
      input.successCount !== saved ||
      input.failedCount !== failed
    ) {
      apiError(
        res,
        400,
        "Batch counts do not match the photo results.",
        "INVALID_BATCH_COUNTS",
      );
      return;
    }

    const created = insertBatch(
      {
        userId: user.id,
        startedAt: new Date(input.startedAt),
        finishedAt: new Date(input.finishedAt),
        photoCount: input.photoCount,
        successCount: input.successCount,
        failedCount: input.failedCount,
        folder: input.folder,
        settingsVersion: input.settingsVersion,
      },
      input.items.map((item) => ({
        originalName: item.originalName,
        outputName: item.outputName,
        status: item.status,
        errorMessage: item.errorMessage ?? null,
      })),
    );
    res.status(201).json(toBatch(created.batch, created.items));
  } catch (error) {
    next(error);
  }
});

router.use((error: unknown, _req: Request, res: Response, _next: unknown) => {
  if (error instanceof SyntaxError) {
    apiError(res, 400, "The request body is not valid JSON.", "INVALID_JSON");
    return;
  }
  if (error && typeof error === "object" && "issues" in error) {
    apiError(res, 400, "Some submitted values are invalid.", "INVALID_INPUT");
    return;
  }
  logger.error({ err: error }, "Watermark API request failed");
  apiError(
    res,
    500,
    "The request could not be completed. Try again.",
    "SERVER_ERROR",
  );
});

export default router;
