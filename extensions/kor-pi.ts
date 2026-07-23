import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ProfileName, ThinkingLevel } from "./config.ts";
import { registerKorCommands } from "./commands.ts";
import { registerMissionDeck } from "./tui/deck.ts";

/**
 * The single kor-pi package bootstrap. Every command family shares one profile
 * resolver and the fusion kernel; no adapter creates model children directly.
 */
export default function korPi(pi: ExtensionAPI): void {
  // Default-on: the Deck subscribes before the kernel-backed commands begin emitting.
  registerMissionDeck(pi);
  pi.registerFlag("kor-profile", { description: "Select sota or workhorse for all kor commands", type: "string" });
  pi.registerFlag("architect", { description: "Trusted startup override for the ARCHITECT lane model", type: "string" });
  pi.registerFlag("builder", { description: "Trusted startup override for the BUILDER lane model", type: "string" });
  pi.registerFlag("architect-thinking", { description: "Override ARCHITECT lane thinking", type: "string" });
  pi.registerFlag("builder-thinking", { description: "Override BUILDER lane thinking", type: "string" });

  registerKorCommands(pi, {
    startupProfile: pi.getFlag("kor-profile") as ProfileName | undefined,
    architectModel: pi.getFlag("architect") as string | undefined,
    builderModel: pi.getFlag("builder") as string | undefined,
    architectThinking: pi.getFlag("architect-thinking") as ThinkingLevel | undefined,
    builderThinking: pi.getFlag("builder-thinking") as ThinkingLevel | undefined,
  });
}
