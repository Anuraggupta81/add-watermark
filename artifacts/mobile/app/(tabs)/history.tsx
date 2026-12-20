import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { AppText, Card, Screen } from "@/components/AppUI";
import { useColors } from "@/hooks/useColors";
import { loadLastBatch, type LastBatchResult } from "@/lib/batch-storage";

// Batch history is kept on this phone only. The last batch is shown here.
export default function HistoryScreen() {
  const colors = useColors();
  const [last, setLast] = useState<LastBatchResult | null | undefined>(undefined);

  useEffect(() => {
    void loadLastBatch().then(setLast);
  }, []);

  return (
    <Screen
      title="History"
      subtitle="The last batch on this phone. Batch history is not sent to the server."
    >
      {last === undefined ? (
        <Card>
          <AppText>Loading…</AppText>
        </Card>
      ) : last === null ? (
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
        <Pressable
          accessibilityLabel={`${new Date(last.finishedAt).toLocaleString()}. ${last.successCount} saved, ${last.failedCount} failed. ${last.folder}. Open saved photos.`}
          accessibilityRole="button"
          onPress={() =>
            router.push({ pathname: "/folder", params: { folder: last.folder } })
          }
          style={({ pressed }) => [
            styles.batchRow,
            { backgroundColor: pressed ? colors.pressedSurface : colors.card, borderColor: colors.controlBorder },
          ]}
        >
          <AppText style={styles.rowTitle}>{new Date(last.finishedAt).toLocaleString()}</AppText>
          <AppText>
            {last.successCount} saved · {last.failedCount} failed
          </AppText>
          <AppText secondary>{last.folder}</AppText>
        </Pressable>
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
  emptyIcon: { height: 45, alignItems: "center", justifyContent: "center" },
});
