import { Router, type Request, type Response } from "express";
import { asc, desc, eq, inArray } from "drizzle-orm";
import {
  batchItems,
  batches,
  db,
  watermarkSettings,
  type AllowedUser,
} from "@workspace/db";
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

type SettingsRecord = typeof watermarkSettings.$inferSelect;
type BatchRecord = typeof batches.$inferSelect;
type BatchItemRecord = typeof batchItems.$inferSelect;

const router = Router();

function apiError(
  res: Response,
  status: number,
  error: string,
  code: string,
): void {
  res.status(status).json({ error, code });
}

function toSettings(row: SettingsRecord | undefined): WatermarkSettings {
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
    const [row] = await db
      .select()
      .from(watermarkSettings)
      .where(eq(watermarkSettings.id, 1))
      .limit(1);
    res.json(toSettings(row));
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
    const [previous] = await db
      .select({ version: watermarkSettings.version })
      .from(watermarkSettings)
      .where(eq(watermarkSettings.id, 1))
      .limit(1);
    const [row] = await db
      .insert(watermarkSettings)
      .values({
        id: 1,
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
      })
      .onConflictDoUpdate({
        target: watermarkSettings.id,
        set: {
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
        },
      })
      .returning();
    res.json(toSettings(row));
  } catch (error) {
    next(error);
  }
});

router.get("/batches", approvedRequired, async (req, res, next) => {
  try {
    const user = currentUser(req);
    const rows =
      user.role === "admin"
        ? await db.select().from(batches).orderBy(desc(batches.startedAt))
        : await db
            .select()
            .from(batches)
            .where(eq(batches.userId, user.id))
            .orderBy(desc(batches.startedAt));
    const visibleRows = rows.filter((row) =>
      canViewBatch(user.role, user.id, row.userId),
    );
    const ids = visibleRows.map((row) => row.id);
    const items = ids.length
      ? await db
          .select()
          .from(batchItems)
          .where(inArray(batchItems.batchId, ids))
          .orderBy(asc(batchItems.id))
      : [];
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

    const result = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(batches)
        .values({
          userId: user.id,
          startedAt: new Date(input.startedAt),
          finishedAt: new Date(input.finishedAt),
          photoCount: input.photoCount,
          successCount: input.successCount,
          failedCount: input.failedCount,
          folder: input.folder,
          settingsVersion: input.settingsVersion,
        })
        .returning();
      if (!created) throw new Error("Batch was not created.");
      const itemRows = await tx
        .insert(batchItems)
        .values(
          input.items.map((item) => ({
            batchId: created.id,
            originalName: item.originalName,
            outputName: item.outputName,
            status: item.status,
            errorMessage: item.errorMessage,
          })),
        )
        .returning();
      return toBatch(created, itemRows);
    });
    res.status(201).json(result);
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
