import assert from "node:assert/strict";
import test from "node:test";
import {
  getTilePositions,
  getUniqueOutputName,
  monthFolderName,
  picturesFolderPath,
} from "./file-names.ts";

test("month folders use an English full month name and year", () => {
  const date = new Date(2026, 11, 14, 12);
  assert.equal(monthFolderName(date), "December 2026");
  assert.equal(picturesFolderPath(date), "Pictures/December 2026");
});

test("output names remove the original extension and increment clashes", () => {
  const existing = new Set(["portrait_wm.jpg", "portrait_wm_2.jpg"]);
  assert.equal(
    getUniqueOutputName("portrait.png", existing),
    "portrait_wm_3.jpg",
  );
  assert.equal(
    getUniqueOutputName("folder/holiday photo.webp", existing),
    "holiday photo_wm.jpg",
  );
});

test("tile positions extend beyond the rotated photo edges", () => {
  const tiles = getTilePositions(1200, 800, 180, 90, 1);
  const reaches = tiles.some((tile) => tile.left < 0 && tile.top < 0);
  assert.equal(reaches, true);
  assert.ok(tiles.length > 40);
});
