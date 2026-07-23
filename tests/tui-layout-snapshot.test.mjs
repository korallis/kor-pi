import assert from "node:assert/strict";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fitLines, layoutTier, monochrome, STATUS_GLYPHS, TwoCol } from "../extensions/tui/layout.ts";

const widths = [50, 80, 100, 120, 140, 220];

test("responsive snapshot tiers match the Mission Deck width contract", () => {
  assert.equal(layoutTier(50), "narrow");
  assert.equal(layoutTier(80), "stacked");
  assert.equal(layoutTier(100), "standard");
  assert.equal(layoutTier(120), "standard");
  assert.equal(layoutTier(140), "wide");
  assert.equal(layoutTier(220), "wide");
});

test("TwoCol snapshots clamp every ANSI line at all plan widths", () => {
  for (const width of widths) {
    const view = new TwoCol((columnWidth) => ({
      left: fitLines([`◆ ARCHITECT thinking ${"left ".repeat(40)}`], columnWidth),
      right: fitLines([`▶ BUILDER tool ${"right ".repeat(40)}`], columnWidth),
    }));
    const snapshot = view.render(width);
    assert.ok(snapshot.length >= 2);
    for (const line of snapshot) assert.ok(visibleWidth(line) <= width, `width ${width}: ${visibleWidth(line)}`);
  }
});

test("property-style arbitrary content never exceeds widths 50 through 220", () => {
  for (let width = 50; width <= 220; width += 7) {
    const content = `${Object.values(STATUS_GLYPHS).join(" ")} ${"arbitrary-long-content ".repeat((width % 13) + 3)}`;
    for (const line of fitLines([content], width)) assert.ok(visibleWidth(line) <= width);
  }
});

test("monochrome snapshot preserves icon plus text semantics", () => {
  const colored = `\u001b[31m${STATUS_GLYPHS.failed} failed\u001b[0m · ${STATUS_GLYPHS.cancelled} cancelled · ${STATUS_GLYPHS.retry} retry`;
  const plain = monochrome(colored);
  assert.equal(plain, "⛔ failed · ⊘ cancelled · ↻ retry");
  assert.match(plain, /failed|cancelled|retry/);
});
