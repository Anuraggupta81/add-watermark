import React, { useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Image,
  Linking,
  Platform,
  StyleSheet,
  View,
} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library/legacy";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import {
  getGetBatchesQueryKey,
  useCreateBatch,
  useGetSettings,
  type BatchInput,
} from "@workspace/api-client-react";
import {
  AppText,
  Card,
  ErrorBanner,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from "@/components/AppUI";
import { useColors } from "@/hooks/useColors";
import {
  queueBatch,
  saveLastBatch,
  type BatchResultItem,
  type LastBatchResult,
} from "@/lib/batch-storage";
import { getUniqueOutputName, picturesFolderPath } from "@/lib/file-names";
import { renderWatermarkedPhoto } from "@/lib/watermark-renderer";
import { useQueryClient } from "@tanstack/react-query";

type ImageAsset = ImagePicker.ImagePickerAsset;

function hasStatus(error: unknown): error is { status?: number } {
  return !!error && typeof error === "object" && "status" in error;
}

function isOutOfSpace(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /enospc|no space|out of space|disk full/i.test(message);
}

export default function ProcessScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const settingsQuery = useGetSettings();
  const createBatch = useCreateBatch();
  const [photos, setPhotos] = useState<ImageAsset[]>([]);
  const [progress, setProgress] = useState(0);
  const [currentName, setCurrentName] = useState("");
  const [currentUri, setCurrentUri] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permissionNeedsSettings, setPermissionNeedsSettings] = useState(false);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!running || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        cancelledRef.current = true;
        setCancelled(true);
        return true;
      },
    );
    return () => subscription.remove();
  }, [running]);

  const pickPhotos = async () => {
    setError(null);
    setPermissionNeedsSettings(false);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 1,
    });
    if (!result.canceled) setPhotos(result.assets.slice(0, 10));
  };

  const getExistingNames = async (
    album: MediaLibrary.Album | null,
  ): Promise<Set<string>> => {
    const names = new Set<string>();
    if (!album) return names;
    let after: string | undefined;
    let hasNextPage = true;
    while (hasNextPage) {
      const page = await MediaLibrary.getAssetsAsync({
        album,
        first: 500,
        after,
        mediaType: "photo",
      });
      for (const asset of page.assets) {
        if (asset.filename) names.add(asset.filename.toLowerCase());
      }
      hasNextPage = page.hasNextPage;
      after = page.endCursor;
    }
    return names;
  };

  const saveInAlbum = async (
    uri: string,
    albumName: string,
    album: MediaLibrary.Album | null,
  ) => {
    const asset = await MediaLibrary.createAssetAsync(uri, album ?? undefined);
    if (album) return { asset, album };
    const createdAlbum = await MediaLibrary.createAlbumAsync(
      albumName,
      asset,
      false,
    );
    return { asset, album: createdAlbum };
  };

  const startBatch = async () => {
    const settings = settingsQuery.data;
    if (
      !settings?.logoBase64 ||
      !settings.logoWidth ||
      !settings.logoHeight ||
      photos.length === 0
    ) {
      setError("Set a company logo and choose at least one photo first.");
      return;
    }

    setError(null);
    setRunning(true);
    setCancelled(false);
    setProgress(0);
    cancelledRef.current = false;
    const startedAt = new Date();
    const folder = picturesFolderPath(startedAt);
    const albumName = folder.slice("Pictures/".length);
    let album: MediaLibrary.Album | null;
    const items: BatchResultItem[] = [];

    try {
      let permission = await MediaLibrary.getPermissionsAsync(false, ["photo"]);
      if (!permission.granted) {
        permission = await MediaLibrary.requestPermissionsAsync(false, [
          "photo",
        ]);
      }
      if (!permission.granted) {
        setPermissionNeedsSettings(!permission.canAskAgain);
        throw new Error(
          "Photo access is needed to save watermarked copies. Allow photo access in app settings, then try again.",
        );
      }

      const albums = await MediaLibrary.getAlbumsAsync({
        includeSmartAlbums: false,
      });
      album = albums.find((item) => item.title === albumName) ?? null;
      const usedNames = await getExistingNames(album);

      for (let index = 0; index < photos.length; index += 1) {
        const photo = photos[index];
        if (!photo) continue;
        const originalName = photo.fileName ?? `photo-${index + 1}.jpg`;
        const outputName = getUniqueOutputName(originalName, usedNames);
        usedNames.add(outputName.toLowerCase());
        setProgress(index + 1);
        setCurrentName(originalName);
        setCurrentUri(photo.uri);

        if (cancelledRef.current) {
          items.push({
            originalName,
            outputName,
            status: "failed",
            errorMessage: "Cancelled before processing.",
          });
          continue;
        }

        let renderedUri: string | null = null;
        try {
          const rendered = await renderWatermarkedPhoto(
            photo.uri,
            {
              logoBase64: settings.logoBase64,
              logoWidth: settings.logoWidth,
              logoHeight: settings.logoHeight,
              opacity: settings.opacity,
              sizePct: settings.sizePct,
              spacing: settings.spacing,
              angleDeg: settings.angleDeg,
            },
            outputName,
          );
          renderedUri = rendered.uri;
          const saved = await saveInAlbum(rendered.uri, albumName, album);
          album = saved.album;
          items.push({
            originalName,
            outputName,
            status: "saved",
            errorMessage: null,
            uri: saved.asset.uri,
          });
          if (renderedUri) {
            await FileSystem.deleteAsync(renderedUri, { idempotent: true });
            renderedUri = null;
          }
        } catch (caught) {
          if (renderedUri) {
            await FileSystem.deleteAsync(renderedUri, {
              idempotent: true,
            }).catch(() => undefined);
          }
          const storageFull = isOutOfSpace(caught);
          const reason = storageFull
            ? "Phone storage is full. Free space before saving more photos."
            : caught instanceof Error
              ? caught.message
              : "This photo could not be processed.";
          items.push({
            originalName,
            outputName,
            status: "failed",
            errorMessage: reason,
          });
          if (storageFull) {
            for (
              let remaining = index + 1;
              remaining < photos.length;
              remaining += 1
            ) {
              const next = photos[remaining];
              if (!next) continue;
              const remainingName = getUniqueOutputName(
                next.fileName ?? `photo-${remaining + 1}.jpg`,
                usedNames,
              );
              usedNames.add(remainingName.toLowerCase());
              items.push({
                originalName: next.fileName ?? `photo-${remaining + 1}.jpg`,
                outputName: remainingName,
                status: "failed",
                errorMessage: reason,
              });
            }
            break;
          }
        }
      }
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : "Photo processing could not start.";
      setError(message);
      setRunning(false);
      return;
    }

    const finishedAt = new Date();
    const result: LastBatchResult = {
      folder,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      photoCount: items.length,
      successCount: items.filter((item) => item.status === "saved").length,
      failedCount: items.filter((item) => item.status === "failed").length,
      items,
    };
    await saveLastBatch(result);

    const payload: BatchInput = {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      photoCount: result.photoCount,
      successCount: result.successCount,
      failedCount: result.failedCount,
      folder,
      settingsVersion: settings.version,
      items: items.map(
        ({ originalName, outputName, status, errorMessage }) => ({
          originalName,
          outputName,
          status,
          errorMessage,
        }),
      ),
    };

    try {
      await createBatch.mutateAsync({ data: payload });
      await queryClient.invalidateQueries({
        queryKey: getGetBatchesQueryKey(),
      });
    } catch (caught) {
      if (!hasStatus(caught) || !caught.status || caught.status >= 500) {
        await queueBatch(payload);
      }
    }

    setRunning(false);
    router.replace("/done");
  };

  return (
    <Screen
      title="Watermark photos"
      subtitle="Choose up to 10 images. Each one is processed separately on this phone."
    >
      {error ? <ErrorBanner message={error} /> : null}
      {permissionNeedsSettings ? (
        <SecondaryButton
          label="Open app settings"
          accessibilityLabel="Open app settings to allow photo access"
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
      <Card>
        <View style={styles.selectionHeader}>
          <Feather name="image" size={21} color={colors.primary} />
          <AppText style={styles.cardTitle}>
            {photos.length
              ? `${photos.length} of 10 selected`
              : "Choose photos"}
          </AppText>
        </View>
        <AppText secondary>
          Originals are never edited, moved or deleted.
        </AppText>
        {!running ? (
          <SecondaryButton
            label={
              photos.length ? "Change selected photos" : "Choose from gallery"
            }
            onPress={() => void pickPhotos()}
            testID="choose-photos"
          />
        ) : null}
      </Card>

      {running ? (
        <Card>
          <AppText accessibilityLiveRegion="polite" style={styles.cardTitle}>
            Processing {Math.min(progress, photos.length)} of {photos.length}
          </AppText>
          <View
            accessibilityLabel={`Processing ${Math.min(progress, photos.length)} of ${photos.length} photos`}
            accessibilityRole="progressbar"
            accessibilityValue={{
              min: 0,
              max: photos.length,
              now: Math.min(progress, photos.length),
            }}
            style={[styles.progressTrack, { backgroundColor: colors.muted }]}
          >
            <View
              style={[
                styles.progressFill,
                {
                  width: `${photos.length ? (progress / photos.length) * 100 : 0}%`,
                  backgroundColor: colors.primary,
                },
              ]}
            />
          </View>
          {currentUri ? (
            <Image
              source={{ uri: currentUri }}
              accessibilityLabel={`Currently processing ${currentName}`}
              resizeMode="cover"
              style={styles.currentPhoto}
            />
          ) : null}
          <AppText>{currentName}</AppText>
          <AppText secondary>
            {cancelled
              ? "Finishing this photo, then keeping everything already saved."
              : "Photos stay on this phone while the watermark is applied."}
          </AppText>
          <SecondaryButton
            label={cancelled ? "Cancelling…" : "Cancel"}
            accessibilityLabel="Cancel this batch and keep photos already saved"
            onPress={() => {
              cancelledRef.current = true;
              setCancelled(true);
            }}
          />
        </Card>
      ) : (
        <PrimaryButton
          label="Start watermarking"
          onPress={() => void startBatch()}
          disabled={photos.length === 0 || createBatch.isPending}
          testID="start-batch"
        />
      )}

      <AppText secondary style={styles.folderText}>
        Saved copies go to {picturesFolderPath(new Date())}.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  selectionHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardTitle: { fontFamily: "Inter_600SemiBold", fontSize: 18 },
  progressTrack: { height: 12, borderRadius: 8, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 8 },
  currentPhoto: { width: "100%", aspectRatio: 1.5, borderRadius: 16 },
  folderText: { textAlign: "center" },
});
