import type { Component } from "@earendil-works/pi-tui";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

export type LayoutTier = "wide" | "standard" | "stacked" | "narrow";

export const STATUS_GLYPHS = {
  queued: "○",
  running: "●",
  partial: "◐",
  passed: "✔",
  retry: "↻",
  failed: "⛔",
  cancelled: "⊘",
  gate: "⛨",
  starting: "◌",
  thinking: "◆",
  tool: "▶",
} as const;

export function layoutTier(width: number): LayoutTier {
  if (width >= 140) return "wide";
  if (width >= 100) return "standard";
  if (width >= 70) return "stacked";
  return "narrow";
}

export function fitLines(lines: string[], width: number): string[] {
  const safeWidth = Math.max(1, width);
  return lines.flatMap((line) => {
    const wrapped = visibleWidth(line) > safeWidth ? wrapTextWithAnsi(line, safeWidth) : [line];
    return wrapped.map((item) => truncateToWidth(item, safeWidth, ""));
  });
}

export function padVisible(value: string, width: number): string {
  const clipped = truncateToWidth(value, Math.max(0, width), "");
  return `${clipped}${" ".repeat(Math.max(0, width - visibleWidth(clipped)))}`;
}

/** Harness-proven split screen with an explicit stacking tier below 100 columns. */
export class TwoCol implements Component {
  private readonly cells: (columnWidth: number) => { left: string[]; right: string[] };
  private readonly divider: string;
  constructor(cells: (columnWidth: number) => { left: string[]; right: string[] }, divider = " │ ") {
    this.cells = cells;
    this.divider = divider;
  }

  render(width: number): string[] {
    if (width < 100) {
      const cells = this.cells(width);
      return fitLines([
        ...cells.left,
        "─".repeat(Math.max(1, Math.min(width, 24))),
        ...cells.right,
      ], width);
    }
    const dividerWidth = visibleWidth(this.divider);
    const columnWidth = Math.max(1, Math.floor((width - dividerWidth) / 2));
    const cells = this.cells(columnWidth);
    const height = Math.max(cells.left.length, cells.right.length);
    const lines: string[] = [];
    for (let index = 0; index < height; index += 1) {
      lines.push(`${padVisible(cells.left[index] ?? "", columnWidth)}${this.divider}${padVisible(cells.right[index] ?? "", columnWidth)}`);
    }
    return fitLines(lines, width);
  }

  invalidate(): void { /* stateless */ }
}

export function formatTokens(value: number): string {
  if (value < 1_000) return String(value);
  if (value < 1_000_000) return `${(value / 1_000).toFixed(value < 10_000 ? 1 : 0)}k`;
  return `${(value / 1_000_000).toFixed(1)}m`;
}

export function monochrome(value: string): string {
  // Snapshot/property tests use this to prove that icon + text survives without color.
  return value.replace(/\u001b\[[0-9;]*m/g, "");
}
