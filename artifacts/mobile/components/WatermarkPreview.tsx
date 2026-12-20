import React, { useEffect, useState } from "react";
import { Asset } from "expo-asset";
import samplePhotoAsset from "../assets/images/sample-photo-coral-reef.jpg";
import { Image, StyleSheet, View } from "react-native";
import { ErrorBanner } from "@/components/AppUI";
import { useColors } from "@/hooks/useColors";
import {
  renderWatermarkedPhoto,
  type RenderSettings,
} from "@/lib/watermark-renderer";
import type { WatermarkSettings } from "@workspace/api-client-react";

const samplePhoto = Asset.fromModule(samplePhotoAsset).uri;

export function WatermarkPreview({
  settings,
}: {
  settings: WatermarkSettings | null;
}) {
  const colors = useColors();
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      if (
        !settings?.logoBase64 ||
        !settings.logoWidth ||
        !settings.logoHeight
      ) {
        setPreviewUri(null);
        setPreviewError(false);
        return;
      }
      const renderSettings: RenderSettings = {
        logoBase64: settings.logoBase64,
        logoWidth: settings.logoWidth,
        logoHeight: settings.logoHeight,
        opacity: settings.opacity,
        sizePct: settings.sizePct,
        spacing: settings.spacing,
        angleDeg: settings.angleDeg,
      };
      void renderWatermarkedPhoto(samplePhoto, renderSettings)
        .then((result) => {
          if (current) {
            setPreviewUri(result.uri);
            setPreviewError(false);
          }
        })
        .catch(() => {
          if (current) setPreviewError(true);
        });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [
    settings?.angleDeg,
    settings?.logoBase64,
    settings?.logoHeight,
    settings?.logoWidth,
    settings?.opacity,
    settings?.sizePct,
    settings?.spacing,
  ]);

  return (
    <View style={styles.container}>
      <View style={[styles.photoFrame, { backgroundColor: colors.accent }]}>
        <Image
          accessibilityLabel={
            settings?.logoBase64
              ? `Preview of tiled logo at ${settings.opacity}% opacity, ${settings.sizePct}% photo width, ${settings.spacing} times spacing, rotated ${settings.angleDeg} degrees.`
              : "Sample photo preview. Add a logo to see the tiled watermark."
          }
          source={{ uri: previewUri ?? samplePhoto }}
          resizeMode="cover"
          style={[styles.photo, { backgroundColor: colors.previewBackdrop }]}
        />
      </View>
      {previewError ? (
        <ErrorBanner message="The preview could not be rendered. The selected settings are still available." />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  photoFrame: { padding: 4, borderRadius: 22 },
  photo: { width: "100%", aspectRatio: 1.55, borderRadius: 18 },
});
