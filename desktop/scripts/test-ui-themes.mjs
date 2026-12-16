import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../src/themes.css", import.meta.url), "utf8");
const themes = [...css.matchAll(/\[data-theme="(\w+)"\]\s*\{([^}]+)\}/g)].map(
  ([, id, body]) => ({
    id,
    colors: Object.fromEntries(
      [...body.matchAll(/--color-([\w-]+):\s*(\d+) (\d+) (\d+);/g)].map(
        ([, name, r, g, b]) => [name, [r, g, b].map(Number)],
      ),
    ),
  }),
);

function luminance(rgb) {
  const linear = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("all three themes expose the same RGB token contract", () => {
  assert.deepEqual(themes.map(({ id }) => id), ["obsidian", "mist", "forest"]);
  const keys = [
    "page", "card", "sidebar", "sidebar-active", "accent", "accent-hover",
    "accent-light", "on-accent", "text", "text-secondary", "text-muted",
    "border", "border-light", "success", "success-light", "warning",
    "warning-light", "danger", "danger-light", "drag-over", "hover",
  ].sort();
  for (const { colors } of themes) {
    assert.deepEqual(Object.keys(colors).sort(), keys);
    for (const rgb of Object.values(colors)) {
      assert.ok(rgb.every((channel) => channel >= 0 && channel <= 255));
    }
  }
});

for (const { id, colors } of themes) {
  test(`${id} text and semantic foregrounds meet 4.5:1 contrast`, () => {
    const pairs = [
      ...["page", "card", "sidebar", "hover"].flatMap((surface) =>
        ["text", "text-secondary", "text-muted"].map((text) => [text, surface]),
      ),
      ["on-accent", "accent"],
      ["on-accent", "accent-hover"],
      ["on-accent", "warning"],
      ["on-accent", "danger"],
      ...["accent", "success", "warning", "danger"].map((name) => [name, `${name}-light`]),
    ];
    for (const [foreground, background] of pairs) {
      const ratio = contrast(colors[foreground], colors[background]);
      assert.ok(ratio >= 4.5, `${foreground} on ${background} = ${ratio.toFixed(2)}:1`);
    }
  });
}
