import { Image, Linking, StyleSheet, View } from "react-native";
import * as MediaLibrary from "expo-media-library/legacy";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  AppText,
  Card,
  ErrorBanner,
  Screen,
  SecondaryButton,
} from "@/components/AppUI";
import { useColors } from "@/hooks/useColors";

export default function FolderScreen() {
  const colors = useColors();
  const params = useLocalSearchParams<{ folder?: string }>();
  const folder = typeof params.folder === "string" ? params.folder : "";
  const albumName = folder.startsWith("Pictures/")
    ? folder.slice("Pictures/".length)
    : folder;
  const folderQuery = useQuery({
    queryKey: ["device-folder", albumName],
    queryFn: async () => {
      let permission = await MediaLibrary.getPermissionsAsync(false, ["photo"]);
      if (!permission.granted) {
        permission = await MediaLibrary.requestPermissionsAsync(false, [
          "photo",
        ]);
      }
      if (!permission.granted) {
        return {
          assets: [],
          needsSettings: !permission.canAskAgain,
          error: "Allow photo access to view saved images in this folder.",
        };
      }
      const albums = await MediaLibrary.getAlbumsAsync({
        includeSmartAlbums: false,
      });
      const album = albums.find((item) => item.title === albumName);
      if (!album) {
        return { assets: [], needsSettings: false, error: null };
      }
      const found: MediaLibrary.Asset[] = [];
      let after: string | undefined;
      let hasNextPage = true;
      while (hasNextPage) {
        const page = await MediaLibrary.getAssetsAsync({
          album,
          first: 500,
          after,
          mediaType: "photo",
        });
        found.push(...page.assets);
        hasNextPage = page.hasNextPage;
        after = page.endCursor;
      }
      return { assets: found, needsSettings: false, error: null };
    },
    staleTime: 5 * 60 * 1000,
  });
  const assets = folderQuery.data?.assets ?? [];
  const error =
    folderQuery.data?.error ??
    (folderQuery.isError
      ? "This folder could not be opened. Check photo access and try again."
      : null);
  const needsSettings = folderQuery.data?.needsSettings ?? false;

  return (
    <Screen title={albumName || "Saved photos"} subtitle={folder}>
      {error ? <ErrorBanner message={error} /> : null}
      {needsSettings ? (
        <SecondaryButton
          label="Open app settings"
          accessibilityLabel="Open app settings to allow photo access"
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
      {folderQuery.isLoading ? (
        <Card>
          <AppText>Loading saved photos…</AppText>
        </Card>
      ) : assets.length === 0 ? (
        <Card>
          <AppText>No saved photos were found in this folder.</AppText>
        </Card>
      ) : (
        <View style={styles.grid}>
          {assets.map((asset) => (
            <Image
              key={asset.id}
              source={{ uri: asset.uri }}
              accessibilityLabel={`Saved watermarked photo ${asset.filename}`}
              resizeMode="cover"
              style={[styles.photo, { borderColor: colors.border }]}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photo: {
    width: "31%",
    minWidth: 88,
    aspectRatio: 1,
    borderRadius: 12,
    borderWidth: 1,
  },
});
