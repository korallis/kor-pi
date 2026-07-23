import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { fitLines, formatTokens, STATUS_GLYPHS } from "./layout.ts";
import type { DeckSnapshot } from "./deck.ts";

export function installMissionFooter(
  ctx: ExtensionCommandContext,
  snapshot: () => DeckSnapshot,
  requestRender: () => void,
): () => void {
  if (ctx.mode !== "tui") return () => {};
  ctx.ui.setFooter((_tui, theme, footerData) => {
    const branchDispose = footerData.onBranchChange(requestRender);
    return {
      render(width: number): string[] {
        const state = snapshot();
        const run = state.activeRun ?? state.lastRun;
        const branch = footerData.getGitBranch() || "no-git";
        const host = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "no-model";
        const context = ctx.getContextUsage?.();
        const contextLabel = context?.percent == null ? "ctx —" : `ctx ${Math.round(context.percent)}%`;
        if (!run) {
          return fitLines([
            theme.fg("accent", "⚡ KOR") + theme.fg("muted", ` · sota · ready · ${host} · ${contextLabel} · ${branch}`),
          ], width);
        }
        const active = [...run.lanes.values()].filter((lane) => !["completed", "failed", "timed_out", "cancelled"].includes(lane.status)).length;
        const status = run.status === "running"
          ? `${STATUS_GLYPHS.running} ${run.workflow}/${run.currentStage || "starting"}`
          : `${run.ok ? STATUS_GLYPHS.passed : run.status === "cancelled" ? STATUS_GLYPHS.cancelled : STATUS_GLYPHS.failed} last ${run.workflow} ${run.ok ? "PASS" : run.status.toUpperCase()}`;
        const elapsed = Math.max(0, Math.floor(((run.finishedAt ?? Date.now()) - run.startedAt) / 1000));
        const usage = run.usage;
        return fitLines([
          theme.fg("accent", `⚡ ${run.profile || "sota"}`) +
            theme.fg("text", ` · ${status}`) +
            theme.fg("muted", ` · ${active} children · ${run.budgetUsed}/${run.budgetMax} · ${formatTokens(usage.input + usage.output)} tok · $${usage.cost.toFixed(4)} · ${elapsed}s · ${contextLabel} · ${branch}`),
        ], width);
      },
      invalidate() { requestRender(); },
      dispose: branchDispose,
    };
  });
  return () => ctx.ui.setFooter(undefined);
}
