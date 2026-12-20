import assert from "node:assert/strict";
import { test } from "node:test";
import colors from "../constants/colors.ts";

function luminance(hex) {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)
    .map((value) => Number.parseInt(value, 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(first, second) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

function expectContrast(label, foreground, background, minimum) {
  const ratio = contrastRatio(foreground, background);
  assert.ok(
    ratio >= minimum,
    `${label} contrast is ${ratio.toFixed(2)}:1; expected at least ${minimum}:1`,
  );
}

function hasGreenHue(hex) {
  const [red, green, blue] = hex
    .slice(1)
    .match(/.{2}/g)
    .map((value) => Number.parseInt(value, 16) / 255);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  if (delta < 0.12) return false;

  let hue;
  if (max === red) hue = ((green - blue) / delta) % 6;
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  hue = (((hue * 60) % 360) + 360) % 360;
  return hue >= 75 && hue <= 175;
}

test("Coral Reef theme uses the requested light and dark tokens", () => {
  assert.equal(colors.light.background, "#FFF6F4");
  assert.equal(colors.light.card, "#FFFFFF");
  assert.equal(colors.light.border, "#F6DCD6");
  assert.equal(colors.light.primary, "#C2413A");
  assert.equal(colors.light.primaryPressed, "#A3342E");
  assert.equal(colors.light.accent, "#22406E");
  assert.equal(colors.light.previewBackdrop, "#FDE1DB");
  assert.equal(colors.light.success, "#2F7D4A");
  assert.equal(colors.light.destructive, "#8E1B1B");
  assert.equal(colors.light.errorBackground, "#FBE3E3");

  assert.equal(colors.dark.background, "#1E1211");
  assert.equal(colors.dark.card, "#2C1B19");
  assert.equal(colors.dark.border, "#43292A");
  assert.equal(colors.dark.primary, "#F28C80");
  assert.equal(colors.dark.primaryForeground, "#3A0A06");
  assert.equal(colors.dark.accent, "#8DB2EA");
  assert.equal(colors.dark.accentForeground, "#0A1E38");
  assert.equal(colors.dark.previewBackdrop, "#43292A");
  assert.equal(colors.dark.success, "#7BD39A");
  assert.equal(colors.dark.destructive, "#FFB4AB");
});

test("green hues appear only in the success token", () => {
  for (const [mode, palette] of Object.entries(colors).filter(
    ([name]) => name === "light" || name === "dark",
  )) {
    const greenKeys = Object.entries(palette)
      .filter(
        ([key, value]) =>
          key !== "success" &&
          /^#[0-9A-Fa-f]{6}$/.test(value) &&
          hasGreenHue(value),
      )
      .map(([key]) => key);
    assert.deepEqual(
      greenKeys,
      [],
      `${mode} theme contains a non-success green`,
    );
  }
});

test("light theme text and controls meet WCAG contrast thresholds", () => {
  const light = colors.light;
  const textPairs = [
    ["primary text on background", light.foreground, light.background],
    ["primary text on card", light.foreground, light.card],
    ["secondary text on background", light.mutedForeground, light.background],
    ["secondary text on card", light.mutedForeground, light.card],
    ["primary button text", light.primaryForeground, light.primary],
    ["pressed button text", light.primaryForeground, light.primaryPressed],
    ["navy accent text", light.accentForeground, light.accent],
    ["link on background", light.link, light.background],
    ["link on card", light.link, light.card],
    ["warning", light.warning, light.warningBackground],
    ["error", light.destructive, light.errorBackground],
    ["success on card", light.success, light.card],
  ];
  for (const [label, foreground, background] of textPairs) {
    expectContrast(label, foreground, background, 4.5);
  }

  expectContrast(
    "control outline on background",
    light.controlBorder,
    light.background,
    3,
  );
  expectContrast("control outline on card", light.controlBorder, light.card, 3);
  expectContrast(
    "primary on photo backdrop",
    light.primary,
    light.previewBackdrop,
    3,
  );
  expectContrast(
    "primary against inactive track",
    light.primary,
    light.muted,
    3,
  );
});

test("dark theme text and controls meet WCAG contrast thresholds", () => {
  const dark = colors.dark;
  const textPairs = [
    ["primary text on background", dark.foreground, dark.background],
    ["primary text on card", dark.foreground, dark.card],
    ["secondary text on background", dark.mutedForeground, dark.background],
    ["secondary text on card", dark.mutedForeground, dark.card],
    ["primary button text", dark.primaryForeground, dark.primary],
    ["pressed button text", dark.primaryForeground, dark.primaryPressed],
    ["blue accent text", dark.accentForeground, dark.accent],
    ["link on background", dark.link, dark.background],
    ["link on card", dark.link, dark.card],
    ["warning", dark.warning, dark.warningBackground],
    ["error", dark.destructive, dark.errorBackground],
    ["success on card", dark.success, dark.card],
  ];
  for (const [label, foreground, background] of textPairs) {
    expectContrast(label, foreground, background, 4.5);
  }

  expectContrast(
    "control outline on background",
    dark.controlBorder,
    dark.background,
    3,
  );
  expectContrast("control outline on card", dark.controlBorder, dark.card, 3);
  expectContrast("primary against inactive track", dark.primary, dark.muted, 3);
});
