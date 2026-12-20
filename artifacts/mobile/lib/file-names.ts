export type WatermarkGeometrySettings = {
  sizePct: number;
  spacing: number;
};

export type TilePosition = { left: number; top: number };

export function monthFolderName(date: Date): string {
  const month = new Intl.DateTimeFormat("en-US", { month: "long" }).format(
    date,
  );
  return `${month} ${date.getFullYear()}`;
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

export function getTilePositions(
  photoWidth: number,
  photoHeight: number,
  logoWidth: number,
  logoHeight: number,
  spacing: number,
): TilePosition[] {
  const stepX = Math.max(1, logoWidth * (1 + spacing));
  const stepY = Math.max(1, logoHeight + logoWidth * spacing);
  const reachX = Math.hypot(photoWidth, photoHeight) / 2 + logoWidth;
  const reachY = Math.hypot(photoWidth, photoHeight) / 2 + logoHeight;
  const countX = Math.ceil(reachX / stepX);
  const countY = Math.ceil(reachY / stepY);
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
