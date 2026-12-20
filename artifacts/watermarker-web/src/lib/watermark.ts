export type WatermarkParameters = {
  opacity: number;
  sizePct: number;
  spacing: number;
  angleDeg: number;
  logoWidth: number;
  logoHeight: number;
};

export type TilePosition = { left: number; top: number };
export type RenderedPhoto = { blob: Blob; width: number; height: number };

const MAX_OUTPUT_PIXELS = 16_000_000;

export function getTilePositions(
  photoWidth: number,
  photoHeight: number,
  logoWidth: number,
  logoHeight: number,
  spacing: number,
): TilePosition[] {
  const stepX = Math.max(1, logoWidth * (1 + spacing));
  const stepY = Math.max(1, logoHeight + logoWidth * spacing);
  const reach = Math.hypot(photoWidth, photoHeight) / 2;
  const countX = Math.ceil((reach + logoWidth) / stepX);
  const countY = Math.ceil((reach + logoHeight) / stepY);
  const centerX = photoWidth / 2;
  const centerY = photoHeight / 2;
  const tiles: TilePosition[] = [];

  for (let row = -countY; row <= countY; row += 1) {
    for (let column = -countX; column <= countX; column += 1) {
      tiles.push({
        left: centerX + column * stepX - logoWidth / 2,
        top: centerY + row * stepY - logoHeight / 2,
      });
    }
  }

  return tiles;
}

export function monthFolderName(date: Date): string {
  return `${new Intl.DateTimeFormat("en-US", { month: "long" }).format(date)} ${date.getFullYear()}`;
}

export function picturesFolderPath(date: Date): string {
  return `Pictures/${monthFolderName(date)}`;
}

export function getUniqueOutputName(
  originalName: string,
  existingNames: ReadonlySet<string>,
): string {
  const leaf = originalName.split(/[\\/]/).pop() ?? "photo";
  const extensionIndex = leaf.lastIndexOf(".");
  const rawBase = extensionIndex > 0 ? leaf.slice(0, extensionIndex) : leaf;
  const base =
    rawBase
      .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_")
      .replace(/[. ]+$/g, "")
      .trim() || "photo";

  let suffix = 1;
  while (true) {
    const candidate =
      suffix === 1 ? `${base}_wm.jpg` : `${base}_wm_${suffix}.jpg`;
    if (!existingNames.has(candidate.toLowerCase())) return candidate;
    suffix += 1;
  }
}

function createCanvas(
  width: number,
  height: number,
): {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
} {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (context) return { canvas, context };
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create a photo canvas.");
  return { canvas, context };
}

async function canvasToJpeg(
  canvas: OffscreenCanvas | HTMLCanvasElement,
): Promise<Blob> {
  if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
  }

  const htmlCanvas = canvas as HTMLCanvasElement;
  return new Promise<Blob>((resolve, reject) => {
    htmlCanvas.toBlob(
      (blob: Blob | null) =>
        blob
          ? resolve(blob)
          : reject(new Error("The browser could not encode this photo.")),
      "image/jpeg",
      0.92,
    );
  });
}

export async function renderWatermarkedPhoto(
  photo: Blob,
  logo: Blob,
  parameters: WatermarkParameters,
): Promise<RenderedPhoto> {
  let photoBitmap: ImageBitmap | null = null;
  let logoBitmap: ImageBitmap | null = null;
  let canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  try {
    // createImageBitmap applies embedded EXIF orientation before drawing.
    [photoBitmap, logoBitmap] = await Promise.all([
      createImageBitmap(photo),
      createImageBitmap(logo),
    ]);
    const width = photoBitmap.width;
    const height = photoBitmap.height;
    if (width < 1 || height < 1 || width * height > MAX_OUTPUT_PIXELS) {
      throw new Error(
        "This photo is too large to process safely in the browser. Try a smaller copy.",
      );
    }

    const surface = createCanvas(width, height);
    canvas = surface.canvas;
    const context = surface.context;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(photoBitmap, 0, 0, width, height);

    const logoWidth = width * (parameters.sizePct / 100);
    const logoHeight =
      logoWidth * (parameters.logoHeight / Math.max(parameters.logoWidth, 1));
    const opacity = Math.max(0.05, Math.min(0.8, parameters.opacity / 100));
    const angle = (parameters.angleDeg * Math.PI) / 180;

    context.save();
    context.translate(width / 2, height / 2);
    context.rotate(angle);
    context.translate(-width / 2, -height / 2);
    context.globalAlpha = opacity;
    for (const tile of getTilePositions(
      width,
      height,
      logoWidth,
      logoHeight,
      parameters.spacing,
    )) {
      context.drawImage(
        logoBitmap,
        tile.left,
        tile.top,
        logoWidth,
        logoHeight,
      );
    }
    context.restore();

    const blob = await canvasToJpeg(canvas);
    if (blob.type !== "image/jpeg") {
      throw new Error("The browser could not create a JPEG copy.");
    }
    return { blob, width, height };
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === "QuotaExceededError" || error.name === "InvalidStateError")
    ) {
      throw new Error(
        "The browser ran out of memory for this photo. Try a smaller copy.",
      );
    }
    throw error;
  } finally {
    photoBitmap?.close();
    logoBitmap?.close();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

export async function logoHasTransparentPixels(logo: Blob): Promise<boolean> {
  let bitmap: ImageBitmap | null = null;
  let canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  try {
    bitmap = await createImageBitmap(logo);
    if (
      bitmap.width < 1 ||
      bitmap.height < 1 ||
      bitmap.width * bitmap.height > MAX_OUTPUT_PIXELS
    ) {
      throw new Error("This logo is too large to inspect safely.");
    }
    const surface = createCanvas(bitmap.width, bitmap.height);
    canvas = surface.canvas;
    surface.context.drawImage(bitmap, 0, 0);
    const pixels = surface.context.getImageData(
      0,
      0,
      bitmap.width,
      bitmap.height,
    ).data;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] < 255) return true;
    }
    return false;
  } finally {
    bitmap?.close();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
