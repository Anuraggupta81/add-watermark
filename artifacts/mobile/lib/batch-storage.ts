import AsyncStorage from "@react-native-async-storage/async-storage";
import type { BatchInput } from "@workspace/api-client-react";

const QUEUE_KEY = "watermark.batch-queue.v1";
const LAST_BATCH_KEY = "watermark.last-batch.v1";

export type BatchResultItem = {
  originalName: string;
  outputName: string;
  status: "saved" | "failed";
  errorMessage: string | null;
  uri?: string;
};

export type LastBatchResult = {
  folder: string;
  startedAt: string;
  finishedAt: string;
  photoCount: number;
  successCount: number;
  failedCount: number;
  items: BatchResultItem[];
};

export async function saveLastBatch(result: LastBatchResult): Promise<void> {
  await AsyncStorage.setItem(LAST_BATCH_KEY, JSON.stringify(result));
}

export async function loadLastBatch(): Promise<LastBatchResult | null> {
  const value = await AsyncStorage.getItem(LAST_BATCH_KEY);
  return value ? (JSON.parse(value) as LastBatchResult) : null;
}

export async function loadQueuedBatches(): Promise<BatchInput[]> {
  const value = await AsyncStorage.getItem(QUEUE_KEY);
  if (!value) return [];
  return JSON.parse(value) as BatchInput[];
}

export async function queueBatch(batch: BatchInput): Promise<void> {
  const current = await loadQueuedBatches();
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify([...current, batch]));
}

export async function removeFirstQueuedBatch(): Promise<void> {
  const current = await loadQueuedBatches();
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(current.slice(1)));
}
