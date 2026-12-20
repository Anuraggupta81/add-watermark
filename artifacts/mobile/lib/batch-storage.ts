import AsyncStorage from "@react-native-async-storage/async-storage";

// Batch results are kept on this phone only. They are not sent to the server.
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
