import React, { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import * as Sharing from "expo-sharing";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import {
  AppText,
  Card,
  ErrorBanner,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from "@/components/AppUI";
import { loadLastBatch, type LastBatchResult } from "@/lib/batch-storage";
import { useColors } from "@/hooks/useColors";

export default function DoneScreen() {
  const colors = useColors();
  const [result, setResult] = useState<LastBatchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadLastBatch().then(setResult);
  }, []);

  const share = async () => {
    const firstSaved = result?.items.find(
      (item) => item.status === "saved" && item.uri,
    );
    if (!firstSaved?.uri) {
      setError("There are no saved photos to share.");
      return;
    }
    try {
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(firstSaved.uri);
      } else {
        setError("Photo sharing is not available on this phone.");
      }
    } catch {
      setError(
        "The photo could not be shared. Try opening it from the folder.",
      );
    }
  };

  if (!result) {
    return (
      <Screen title="Batch complete">
        <AppText>Loading the saved batch summary…</AppText>
      </Screen>
    );
  }

  const saved = result.items.filter((item) => item.status === "saved");
  const failed = result.items.filter((item) => item.status === "failed");
  return (
    <Screen
      title={`${result.successCount} of ${result.photoCount} saved`}
      subtitle={result.folder}
    >
      {error ? <ErrorBanner message={error} /> : null}
      {failed.map((item, index) => (
        <ErrorBanner
          key={`${item.originalName}-${index}`}
          message={`${item.originalName}: ${item.errorMessage ?? "Could not save this photo."}`}
        />
      ))}
      {saved.length ? (
        <View style={styles.grid}>
          {saved.map((item) => (
            <Image
              key={`${item.outputName}-${item.uri}`}
              source={{ uri: item.uri }}
              accessibilityLabel={`Saved watermarked photo ${item.outputName}`}
              resizeMode="cover"
              style={[styles.thumbnail, { borderColor: colors.border }]}
            />
          ))}
        </View>
      ) : (
        <Card>
          <AppText>
            No photos were saved. Review the messages above and try again.
          </AppText>
        </Card>
      )}
      <View
        style={[styles.folderChip, { backgroundColor: colors.accent }]}
        accessibilityLabel={`Saved photos folder: ${result.folder}`}
      >
        <Feather
          name="folder"
          size={20}
          color={colors.accentForeground}
          accessible={false}
        />
        <AppText
          style={[styles.folderText, { color: colors.accentForeground }]}
        >
          {result.folder}
        </AppText>
      </View>
      <SecondaryButton
        label="Open folder"
        accessibilityLabel={`Open the ${result.folder} photo folder`}
        onPress={() =>
          router.push({
            pathname: "/folder",
            params: { folder: result.folder },
          })
        }
      />
      <SecondaryButton
        label="Share"
        accessibilityLabel="Share a saved watermarked photo"
        disabled={!saved.length}
        onPress={() => void share()}
      />
      <PrimaryButton
        label="Do another batch"
        onPress={() => router.replace("/process")}
        testID="another-batch"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  thumbnail: {
    width: "31%",
    minWidth: 88,
    aspectRatio: 1,
    borderRadius: 12,
    borderWidth: 1,
  },
  folderChip: {
    minHeight: 48,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  folderText: { fontFamily: "Inter_600SemiBold", flexShrink: 1 },
});
