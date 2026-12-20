import {
  CreateBatchBody,
  type Batch,
  type BatchItem,
} from "@workspace/api-zod";
import { canViewBatch } from "../../server/access";
import { storageConfigured } from "../../server/d1";
import { requireSession } from "../../server/auth";
import { readConfig } from "../../server/config";
import { apiError, handle, readJson } from "../../server/http";
import {
  insertBatch,
  listBatchItems,
  listBatches,
} from "../../server/store";
import type { BatchItemRecord, BatchRecord } from "../../server/types";

function requiredSecret(): string {
  const secret = readConfig().sessionSecret;
  if (!secret) throw new Error("SESSION_SECRET must be configured.");
  return secret;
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
    items: items.map(
      (item): BatchItem => ({
        id: item.id,
        originalName: item.originalName,
        outputName: item.outputName,
        status: item.status,
        errorMessage: item.errorMessage,
      }),
    ),
  };
}

export function GET(request: Request) {
  return handle(async () => {
    const session = await requireSession(request, requiredSecret(), "approved");
    if (session instanceof Response) return session;
    const { user } = session;
    if (!storageConfigured()) return Response.json([]);

    const visible = (await listBatches(user.role === "admin" ? undefined : user.id))
      .filter((row) => canViewBatch(user.role, user.id, row.userId));
    const items = await listBatchItems(visible.map((row) => row.id));
    const grouped = new Map<number, BatchItemRecord[]>();
    for (const item of items) {
      const existing = grouped.get(item.batchId) ?? [];
      existing.push(item);
      grouped.set(item.batchId, existing);
    }
    return Response.json(
      visible.map((row) => toBatch(row, grouped.get(row.id) ?? [])),
    );
  });
}

export function POST(request: Request) {
  return handle(async () => {
    const session = await requireSession(request, requiredSecret(), "approved");
    if (session instanceof Response) return session;
    const { user } = session;
    if (!storageConfigured()) {
      return apiError(503, "Batch history needs storage, which is not configured.", "STORAGE_NOT_CONFIGURED");
    }

    const input = CreateBatchBody.parse(await readJson(request));
    const saved = input.items.filter((item) => item.status === "saved").length;
    const failed = input.items.length - saved;
    if (
      input.photoCount !== input.items.length ||
      input.successCount !== saved ||
      input.failedCount !== failed
    ) {
      return apiError(
        400,
        "Batch counts do not match the photo results.",
        "INVALID_BATCH_COUNTS",
      );
    }

    const created = await insertBatch(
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
    return Response.json(toBatch(created.batch, created.items), { status: 201 });
  });
}
