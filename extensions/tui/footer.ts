import { displayModelName, fitLines, formatTokens, STATUS_GLYPHS } from "./layout.ts";
import type { DeckSnapshot } from "./deck.ts";

interface FooterHost {
  mode: string;
  model?: { provider: string; id: string };
  getContextUsage?: () => { percent?: number } | undefined;
  ui: {
    setFooter: (factory: undefined | ((tui: unknown, theme: { fg: (name: string, value: string) => string }, footerData: {
      onBranchChange: (cb: () => void) => () => void;
      getGitBranch: () => string;
    }) => { render: (width: number) => string[]; invalidate: () => void; dispose: () => void })) => void;
  };
}

export function installMissionFooter(
  ctx: FooterHost,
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
        const lanes = [...run.lanes.values()];
        const active = lanes.filter((lane) => !["completed", "failed", "timed_out", "cancelled"].includes(lane.status)).length;
        const stalled = lanes.some((lane) => {
          const age = Math.floor((Date.now() - lane.updatedAt) / 1000);
          return age >= 10 && !["completed", "failed", "timed_out", "cancelled"].includes(lane.status);
        });
        const byModel = new Map<string, number>();
        for (const lane of lanes) byModel.set(lane.model, (byModel.get(lane.model) ?? 0) + lane.usage.cost);
        const familySplit = [...byModel.entries()]
          .map(([model, cost]) => `${displayModelName(model)} $${cost.toFixed(2)}`)
          .join(" / ") || `$${run.usage.cost.toFixed(2)}`;
        const attention = run.needsAttention
          ? `${STATUS_GLYPHS.attention} needs input`
          : stalled
            ? `${STATUS_GLYPHS.stall} stalled`
            : "";
        const status = run.status === "running"
          ? `${STATUS_GLYPHS.running} ${run.workflow}/${run.currentStage || "starting"}`
          : `${run.ok ? STATUS_GLYPHS.passed : run.status === "cancelled" ? STATUS_GLYPHS.cancelled : STATUS_GLYPHS.failed} last ${run.workflow} ${run.ok ? "PASS" : run.status.toUpperCase()}`;
        const elapsed = Math.max(0, Math.floor(((run.finishedAt ?? Date.now()) - run.startedAt) / 1000));
        return fitLines([
          theme.fg("accent", `⚡ ${run.profile || "sota"}`) +
            theme.fg("text", ` · ${status}`) +
            (attention ? theme.fg("warning", ` · ${attention}`) : "") +
            theme.fg("muted", ` · ${active} children · ${run.budgetUsed}/${run.budgetMax} · ${familySplit} · ${formatTokens(run.usage.input + run.usage.output)} tok · ${elapsed}s · ${contextLabel} · ${branch}`) +
            theme.fg("dim", " · ⇥ focus · ^K inspect · esc cancel"),
        ], width);
      },
      invalidate() { requestRender(); },
      dispose: branchDispose,
    };
  });
  return () => ctx.ui.setFooter(undefined);
}
