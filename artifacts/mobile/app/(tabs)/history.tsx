import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import {
  getGetBatchesQueryKey,
  useCreateBatch,
  useGetBatches,
  type BatchInput,
} from "@workspace/api-client-react";
import {
  AppText,
  Card,
  ErrorBanner,
  Screen,
  SecondaryButton,
  WarningBanner,
} from "@/components/AppUI";
import { useAuth } from "@/hooks/useAuth";
import { useColors } from "@/hooks/useColors";
import { loadQueuedBatches, removeFirstQueuedBatch } from "@/lib/batch-storage";
import { useQueryClient } from "@tanstack/react-query";

type HistoryRow = {
  key: string;
  date: Date;
  successCount: number;
  failedCount: number;
  folder: string;
  waiting: boolean;
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export default function HistoryScreen() {
  const colors = useColors();
  const { online, refreshSession } = useAuth();
  const queryClient = useQueryClient();
  const batchesQuery = useGetBatches();
  const { mutateAsync: createBatch } = useCreateBatch();
  const [queued, setQueued] = useState<BatchInput[]>([]);
  const [syncError, setSyncError] = useState(false);
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const syncing = useRef(false);

  useEffect(() => {
    void refreshSession();
    void loadQueuedBatches().then(setQueued);
  }, [refreshSession]);

  useEffect(() => {
    if (!online || queued.length === 0 || syncing.current) return;
    syncing.current = true;
    setSyncError(false);
    void (async () => {
      let didSync = false;
      try {
        while (true) {
          const pending = await loadQueuedBatches();
          const next = pending[0];
          if (!next) break;
          await createBatch({ data: next });
          await removeFirstQueuedBatch();
          didSync = true;
          setQueued(await loadQueuedBatches());
        }
      } catch {
        setSyncError(true);
      } finally {
        syncing.current = false;
        if (didSync) {
          await queryClient.invalidateQueries({
            queryKey: getGetBatchesQueryKey(),
          });
        }
      }
    })();
  }, [createBatch, online, queryClient, queued.length]);

  const serverRows: HistoryRow[] = (batchesQuery.data ?? []).map((batch) => ({
    key: `server-${batch.id}`,
    date: asDate(batch.startedAt),
    successCount: batch.successCount,
    failedCount: batch.failedCount,
    folder: batch.folder,
    waiting: false,
  }));
  const queuedRows: HistoryRow[] = queued.map((batch, index) => ({
    key: `queued-${index}-${asDate(batch.startedAt).getTime()}`,
    date: asDate(batch.startedAt),
    successCount: batch.successCount,
    failedCount: batch.failedCount,
    folder: batch.folder,
    waiting: true,
  }));
  const rows = [...serverRows, ...queuedRows].sort(
    (first, second) => second.date.getTime() - first.date.getTime(),
  );

  return (
    <Screen title="History" subtitle="Recent batches and saved-photo counts.">
      {queued.length > 0 ? (
        <WarningBanner
          message={`${queued.length} ${queued.length === 1 ? "batch is" : "batches are"} waiting to sync.`}
        />
      ) : null}
      {syncError ? (
        <Card>
          <ErrorBanner message="Some batch records could not sync yet. They are still queued on this phone." />
          <SecondaryButton
            label="Try syncing again"
            onPress={() => void refreshSession()}
          />
        </Card>
      ) : null}
      {batchesQuery.isLoading && rows.length === 0 ? (
        <Card>
          <AppText>Loading batch history…</AppText>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <View style={styles.emptyIcon}>
            <Feather name="clock" size={25} color={colors.primary} />
          </View>
          <AppText style={styles.rowTitle}>No batches yet</AppText>
          <AppText secondary>
            Completed photo batches will appear here. Photos stay on this phone.
          </AppText>
        </Card>
      ) : (
        rows.map((row) => (
          <Pressable
            key={row.key}
            accessibilityLabel={`${row.waiting ? "Waiting to sync. " : ""}${row.date.toLocaleString()}. ${row.successCount} saved, ${row.failedCount} failed. ${row.folder}. Open saved photos.`}
            accessibilityRole="button"
            onFocus={() => setFocusedRow(row.key)}
            onBlur={() => setFocusedRow(null)}
            onPress={() =>
              router.push({
                pathname: "/folder",
                params: { folder: row.folder },
              })
            }
            style={({ pressed }) => [
              styles.batchRow,
              {
                backgroundColor: pressed ? colors.pressedSurface : colors.card,
                borderColor:
                  focusedRow === row.key ? colors.focus : colors.controlBorder,
                borderWidth: focusedRow === row.key ? 2 : 1,
              },
            ]}
          >
            <View style={styles.dateRow}>
              <AppText style={styles.rowTitle}>
                {row.date.toLocaleString()}
              </AppText>
              {row.waiting ? (
                <View
                  style={[
                    styles.waitingBadge,
                    {
                      backgroundColor: colors.warningBackground,
                      borderColor: colors.warning,
                    },
                  ]}
                >
                  <AppText style={{ color: colors.warning }}>
                    Waiting to sync
                  </AppText>
                </View>
              ) : null}
            </View>
            <AppText>
              {row.successCount} saved · {row.failedCount} failed
            </AppText>
            <AppText secondary>{row.folder}</AppText>
          </Pressable>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  batchRow: {
    minHeight: 92,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 15,
    paddingVertical: 13,
    gap: 5,
  },
  rowTitle: { fontFamily: "Inter_600SemiBold", fontSize: 17, flexShrink: 1 },
  dateRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  waitingBadge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  emptyIcon: { height: 45, alignItems: "center", justifyContent: "center" },
});
