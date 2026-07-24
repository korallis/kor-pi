import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Spacer, Text } from "@earendil-works/pi-tui";
import { STATUS_GLYPHS } from "./layout.ts";

export interface KorPanelDetails {
  ok?: boolean;
  partial?: boolean;
  workflow?: "opinion" | "fusion" | "parallel" | "debate" | "coordinate" | "auto-validate" | "kor-replay" | string;
  runId?: string;
  artifactsDir?: string;
  profile?: string;
  gateDigest?: string;
  gateBaseline?: "RED";
  gateFinal?: "GREEN" | "RED";
  verdict?: string;
  blocker?: number;
  high?: number;
  medium?: number;
  low?: number;
  stopped?: boolean;
  replay?: boolean;
  reportPath?: string;
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (part && typeof part === "object" && "type" in part && (part as { type?: string }).type === "text" && "text" in part) {
        return String((part as { text?: string }).text ?? "");
      }
      return "";
    }).join("");
  }
  return "";
}

export function panelBand(details: KorPanelDetails): string {
  if (details.stopped) return `${STATUS_GLYPHS.cancelled} STOPPED`;
  if (details.partial) return `${STATUS_GLYPHS.partial} partial — not success`;
  return details.ok ? `${STATUS_GLYPHS.passed} PASS` : `${STATUS_GLYPHS.failed} fail-closed`;
}

/** Durable command-family panels; the live Deck is removed when these enter scrollback. */
export function registerMissionPanels(pi: ExtensionAPI): void {
  pi.registerMessageRenderer<KorPanelDetails>("kor-pi", (message, _options, theme) => {
    const details = (message.details ?? {}) as KorPanelDetails;
    const workflow = details.workflow ?? "fusion";
    // Families deliberately enumerated for static and visual contract coverage:
    const family = ["opinion", "fusion", "parallel", "debate", "coordinate", "kor-replay"].includes(workflow) ? workflow : "focused";
    const box = new Container();
    const band = panelBand(details);
    const bandColor = details.ok && !details.partial ? "success" : details.partial ? "warning" : "error";
    box.addChild(new Text(
      theme.fg("customMessageLabel", theme.bold(`KOR MISSION DECK · /${family}`)) +
      theme.fg(bandColor, ` · ${band}`) +
      theme.fg("muted", ` · ${details.profile ?? "sota"}${details.runId ? ` · ${details.runId}` : ""}`),
      1, 0,
    ));

    if (workflow === "auto-validate" || workflow === "coordinate") {
      const digest = details.gateDigest?.slice(0, 12) ?? "pending";
      box.addChild(new Text(
        theme.fg("muted", "Gate lifecycle: ") +
        theme.fg("accent", `designed → sealed digest #${digest} → baseline ${details.gateBaseline ?? "RED"} → final ${details.gateFinal ?? (details.ok ? "GREEN" : "RED")}`),
        1, 0,
      ));
    }
    if (workflow === "coordinate") {
      box.addChild(new Text(
        theme.fg("muted", "Envelope: ") +
        theme.fg((details.blocker ?? 0) || (details.high ?? 0) ? "error" : "success", `BLOCKER ${details.blocker ?? 0} · HIGH ${details.high ?? 0} · MEDIUM ${details.medium ?? 0} · LOW ${details.low ?? 0}`),
        1, 0,
      ));
    }
    if (details.replay) {
      box.addChild(new Text(theme.fg("muted", "Replay from durable artifacts (no live run)"), 1, 0));
    }
    box.addChild(new Spacer(1));
    box.addChild(new Markdown(messageText(message.content), 1, 0, getMarkdownTheme()));
    if (details.artifactsDir) box.addChild(new Text(theme.fg("dim", `Artifacts: ${details.artifactsDir}`), 1, 0));
    return box;
  });
}
