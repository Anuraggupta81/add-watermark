import { zipSync } from "fflate";

export type DownloadablePhoto = {
  name: string;
  blob: Blob;
};

const MAX_ZIP_BYTES = 128 * 1024 * 1024;

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function createBatchZip(
  photos: DownloadablePhoto[],
  folderPath: string,
): Promise<Blob> {
  const totalBytes = photos.reduce((total, photo) => total + photo.blob.size, 0);
  if (totalBytes > MAX_ZIP_BYTES) {
    throw new Error(
      "This batch is too large to package safely as one ZIP. Download the photos one at a time.",
    );
  }

  const files: Record<string, Uint8Array> = {};
  for (const photo of photos) {
    files[`${folderPath}/${photo.name}`] = new Uint8Array(
      await photo.blob.arrayBuffer(),
    );
  }

  const archive = zipSync(files, { level: 0 });
  const bytes = new Uint8Array(archive);
  return new Blob([bytes.buffer as ArrayBuffer], { type: "application/zip" });
}
