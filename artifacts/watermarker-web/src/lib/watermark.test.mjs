import assert from "node:assert/strict";
import test from "node:test";
import {
  getTilePositions,
  getUniqueOutputName,
  monthFolderName,
  picturesFolderPath,
} from "./watermark.ts";

test("tile positions extend beyond the rotated photo edges", () => {
  const tiles = getTilePositions(1200, 800, 180, 90, 1);
  assert.ok(tiles.length > 40);
  assert.ok(tiles.some((tile) => tile.left < 0 && tile.top < 0));
  assert.ok(tiles.some((tile) => tile.left + 180 > 1200));
});

test("monthly folders use an English month and year", () => {
  const date = new Date("2026-12-16T10:00:00Z");
  assert.equal(monthFolderName(date), "December 2026");
  assert.equal(picturesFolderPath(date), "Pictures/December 2026");
});

test("output names avoid case-insensitive clashes and unsafe characters", () => {
  const existing = new Set(["portrait_wm.jpg", "portrait_wm_2.jpg"]);
  assert.equal(
    getUniqueOutputName("portrait.png", existing),
    "portrait_wm_3.jpg",
  );
  assert.equal(
    getUniqueOutputName("../family:trip.jpg", new Set()),
    "family_trip_wm.jpg",
  );
});
