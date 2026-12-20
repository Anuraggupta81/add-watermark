import { Skia, ImageFormat } from "@shopify/react-native-skia";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as FileSystem from "expo-file-system/legacy";
import { getTilePositions } from "./file-names";

export type RenderSettings = {
  logoBase64: string;
  opacity: number;
  sizePct: number;
  spacing: number;
  angleDeg: number;
  logoWidth: number;
  logoHeight: number;
};

const MAX_OUTPUT_PIXELS = 16_000_000;

export async function renderWatermarkedPhoto(
  inputUri: string,
  settings: RenderSettings,
  outputName?: string,
): Promise<{ uri: string; width: number; height: number }> {
  const normalized = await manipulateAsync(inputUri, [], {
    compress: 1,
    format: SaveFormat.JPEG,
  });
  const { width, height } = normalized;
  if (width * height > MAX_OUTPUT_PIXELS) {
    throw new Error(
      "This photo is too large to process safely on this device. Try a smaller copy.",
    );
  }

  let photoData: ReturnType<typeof Skia.Data.fromBase64> | null = null;
  let logoData: ReturnType<typeof Skia.Data.fromBase64> | null = null;
  let photo = null;
  let logo = null;
  let surface = null;
  let result = null;
  try {
    photoData = await Skia.Data.fromURI(normalized.uri);
    logoData = Skia.Data.fromBase64(settings.logoBase64);
    photo = Skia.Image.MakeImageFromEncoded(photoData);
    logo = Skia.Image.MakeImageFromEncoded(logoData);
    if (!photo || !logo) {
      throw new Error("The photo or logo could not be decoded.");
    }

    surface = Skia.Surface.MakeOffscreen(width, height);
    if (!surface) {
      throw new Error(
        "The phone could not allocate enough memory for this photo.",
      );
    }
    const canvas = surface.getCanvas();
    const fullPhotoRect = Skia.XYWHRect(0, 0, width, height);
    const backgroundPaint = Skia.Paint();
    canvas.drawImageRect(photo, fullPhotoRect, fullPhotoRect, backgroundPaint);

    const logoWidth = width * (settings.sizePct / 100);
    const logoHeight =
      logoWidth * (settings.logoHeight / Math.max(settings.logoWidth, 1));
    const logoRect = Skia.XYWHRect(0, 0, logo.width(), logo.height());
    const logoPaint = Skia.Paint();
    logoPaint.setAlphaf(Math.max(0.05, Math.min(0.8, settings.opacity / 100)));

    canvas.save();
    canvas.rotate(settings.angleDeg, width / 2, height / 2);
    for (const tile of getTilePositions(
      width,
      height,
      logoWidth,
      logoHeight,
      settings.spacing,
    )) {
      canvas.drawImageRect(
        logo,
        logoRect,
        Skia.XYWHRect(tile.left, tile.top, logoWidth, logoHeight),
        logoPaint,
      );
    }
    canvas.restore();

    result = surface.makeImageSnapshot();
    const base64 = result.encodeToBase64(ImageFormat.JPEG, 92);
    const cacheDirectory = FileSystem.cacheDirectory;
    if (!cacheDirectory) {
      throw new Error("Temporary photo storage is unavailable.");
    }
    const safeName =
      outputName ??
      `watermark-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
    const uri = `${cacheDirectory}${safeName}`;
    await FileSystem.writeAsStringAsync(uri, base64, { encoding: "base64" });
    return { uri, width, height };
  } finally {
    result?.dispose();
    surface?.dispose();
    logo?.dispose();
    photo?.dispose();
    logoData?.dispose();
    photoData?.dispose();
    if (normalized.uri !== inputUri) {
      await FileSystem.deleteAsync(normalized.uri, { idempotent: true }).catch(
        () => undefined,
      );
    }
  }
}

export async function logoHasTransparentPixels(uri: string): Promise<boolean> {
  const data = await Skia.Data.fromURI(uri);
  let image = null;
  try {
    image = Skia.Image.MakeImageFromEncoded(data);
    if (!image) throw new Error("The selected logo could not be decoded.");
    const pixels = image.readPixels();
    if (!pixels || pixels.length < 4) {
      throw new Error("The selected logo pixels could not be inspected.");
    }
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] < 255) return true;
    }
    return false;
  } finally {
    image?.dispose();
    data.dispose();
  }
}
