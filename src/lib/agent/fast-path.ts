import { buildProviderCandidates } from "@/lib/ai/provider-router";
import { pingLiveMongo } from "@/lib/db/mongodb";
import { appendConversationTurn, loadPersistentMemory } from "@/lib/db/rias-repo";
import { openChrome } from "./browser-operator";
import { executeConfirmationDecision } from "./confirm-executor";
import type { ImapConfig } from "./imap-client";
import { loadAgentState } from "./streak-store";

export interface FastPathResult {
  matched: boolean;
  reply?: string;
  fastPathSavedTokens?: number;
  toolUsed?: string;
  streakDays?: number;
  visualState?: {
    mode: "hollow_purple" | "color" | "multiply" | "reset";
    color?: string;
    circleCount?: number;
  };
  pendingCleared?: boolean;
}

const COLOR_ALIASES: Record<string, string> = {
  crimson: "crimson",
  red: "red",
  blue: "blue",
  purple: "purple",
  violet: "purple",
  orange: "orange",
  gold: "gold",
  yellow: "gold",
  white: "white",
  green: "green",
  emerald: "green",
  cyan: "blue",
};

const HOLLOW_PURPLE_RE =
  /^(?:please\s+|rias[,]?\s*)?(?:show|activate|do|trigger|use)?\s*(?:gojo(?:'s)?\s*)?(?:imaginary\s+technique\s*)?(?:hollow\s+purple|red\s+and\s+blue|red\s*\+\s*blue)[\s!?.]*$/i;

const RESET_CORE_RE =
  /^(?:please\s+|rias[,]?\s*)?(?:reset\s+core|reset\s+color|crimson\s+mode|default\s+core|normal\s+mode)[\s!?.]*$/i;

const COLOR_MODE_RE =
  /^(?:please\s+|rias[,]?\s*)?(?:set\s+(?:core\s+)?color\s+(?:to\s+)?|change\s+(?:your\s+)?color\s+(?:to\s+)?|switch\s+(?:core\s+)?(?:to\s+)?|activate\s+)?(crimson|red|blue|purple|violet|orange|gold|yellow|white|green|emerald|cyan)(?:\s+(?:core|mode))?[\s!?.]*$/i;

const CONFIRM_YES_RE =
  /^(?:yes|yep|yeah|confirm|submit\s+it|send\s+it|approve|go\s+ahead|do\s+it)[\s!?.]*$/i;

const CONFIRM_NO_RE =
  /^(?:no|nope|cancel|abort|never\s+mind|stop|don'?t)[\s!?.]*$/i;

const OPEN_CHROME_RE =
  /^(?:please\s+|rias[,]?\s*)?(?:open|launch|start)\s+(?:google\s+)?chrome[\s!?.]*$/i;

const OPEN_YOUTUBE_RE =
  /^(?:please\s+|rias[,]?\s*)?(?:open|launch|go\s+to)\s+youtube[\s!?.]*$/i;

const OPEN_DOCS_RE =
  /^(?:please\s+|rias[,]?\s*)?(?:open|launch|start)\s+(?:google\s+)?docs[\s!?.]*$/i;

const STATUS_CHECK_RE =
  /^(?:please\s+|rias[,]?\s*)?(?:system\s+status|check\s+mongo(?:db)?|mongo(?:db)?\s+status|health\s+check)[\s!?.]*$/i;

const EST_SAVED_TOKENS = 1480;

/**
 * Deterministic zero-token fast-path for instant UI/visual commands,
 * pending Tier 3 confirmations, direct Chrome launchers, and live Mongo/provider status.
 */
export async function tryDeterministicFastPath(params: {
  goal: string;
  channel: "voice" | "console";
  imapOverride?: Partial<ImapConfig>;
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  };
}): Promise<FastPathResult> {
  const goal = params.goal.trim();
  if (!goal || goal.length > 120) {
    return { matched: false };
  }

  // 1. Visual Mode Commands (0 LLM tokens)
  if (HOLLOW_PURPLE_RE.test(goal)) {
    const reply =
      "Activating Lapse Blue and Reversal Red. Imaginary Technique: Hollow Purple.";
    const state = await loadAgentState();
    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel: params.channel,
      toolsUsed: ["fast_path:set_visual_mode"],
    });
    return {
      matched: true,
      reply,
      fastPathSavedTokens: EST_SAVED_TOKENS,
      toolUsed: "set_visual_mode",
      streakDays: state.streakDays,
      visualState: { mode: "hollow_purple" },
    };
  }

  if (RESET_CORE_RE.test(goal)) {
    const reply = "Core reset to Crimson.";
    const state = await loadAgentState();
    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel: params.channel,
      toolsUsed: ["fast_path:set_visual_mode"],
    });
    return {
      matched: true,
      reply,
      fastPathSavedTokens: EST_SAVED_TOKENS,
      toolUsed: "set_visual_mode",
      streakDays: state.streakDays,
      visualState: { mode: "reset" },
    };
  }

  const colorMatch = goal.match(COLOR_MODE_RE);
  if (colorMatch?.[1]) {
    const mapped = COLOR_ALIASES[colorMatch[1].toLowerCase()] || "crimson";
    const reply = `Core shifted to ${mapped}.`;
    const state = await loadAgentState();
    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel: params.channel,
      toolsUsed: ["fast_path:set_visual_mode"],
    });
    return {
      matched: true,
      reply,
      fastPathSavedTokens: EST_SAVED_TOKENS,
      toolUsed: "set_visual_mode",
      streakDays: state.streakDays,
      visualState: { mode: "color", color: mapped },
    };
  }

  // 2. Pending Tier 3 Confirmation / Cancellation (0 LLM tokens)
  const isConfirmYes = CONFIRM_YES_RE.test(goal);
  const isConfirmNo = CONFIRM_NO_RE.test(goal);
  if (isConfirmYes || isConfirmNo) {
    const mem = await loadPersistentMemory();
    const pending = mem.pendingConfirmations.find((p) => p.status === "pending");
    if (pending) {
      const exec = await executeConfirmationDecision({
        id: pending.id,
        decision: isConfirmYes ? "confirm" : "cancel",
        channel: params.channel,
        imapOverride: params.imapOverride,
      });
      const state = await loadAgentState();
      return {
        matched: true,
        reply: exec.message,
        fastPathSavedTokens: EST_SAVED_TOKENS,
        toolUsed: isConfirmYes ? "confirm_action" : "cancel_action",
        streakDays: state.streakDays,
        pendingCleared: exec.ok,
      };
    }
  }

  // 3. Direct Chrome / Site Launchers (0 LLM tokens)
  if (OPEN_CHROME_RE.test(goal)) {
    const res = await openChrome();
    const reply = `Chrome is open (${res.observation.title || res.observation.url}).`;
    const state = await loadAgentState();
    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel: params.channel,
      toolsUsed: ["fast_path:open_chrome"],
    });
    return {
      matched: true,
      reply,
      fastPathSavedTokens: EST_SAVED_TOKENS,
      toolUsed: "open_chrome",
      streakDays: state.streakDays,
    };
  }

  if (OPEN_YOUTUBE_RE.test(goal)) {
    await openChrome("https://www.youtube.com");
    const reply = "Opened YouTube in Chrome.";
    const state = await loadAgentState();
    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel: params.channel,
      toolsUsed: ["fast_path:open_chrome"],
    });
    return {
      matched: true,
      reply,
      fastPathSavedTokens: EST_SAVED_TOKENS,
      toolUsed: "open_chrome",
      streakDays: state.streakDays,
    };
  }

  if (OPEN_DOCS_RE.test(goal)) {
    const res = await openChrome("https://docs.new");
    const reply = `Opened Google Docs in Chrome (${res.observation.url}).`;
    const state = await loadAgentState();
    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel: params.channel,
      toolsUsed: ["fast_path:open_chrome"],
    });
    return {
      matched: true,
      reply,
      fastPathSavedTokens: EST_SAVED_TOKENS,
      toolUsed: "open_chrome",
      streakDays: state.streakDays,
    };
  }

  // 4. System & MongoDB Health Check (0 LLM tokens)
  if (STATUS_CHECK_RE.test(goal)) {
    const [mongo, candidates, state] = await Promise.all([
      pingLiveMongo(),
      buildProviderCandidates({
        overrideGroqKey: params.overrideKeys?.groq,
        overrideOpenAiKey: params.overrideKeys?.openai,
        overrideGeminiKey: params.overrideKeys?.gemini,
        overrideZaiKey: params.overrideKeys?.zai,
      }),
      loadAgentState(),
    ]);
    const gmailOk = Boolean(
      (params.imapOverride?.user || process.env.IMAP_USER) &&
        (params.imapOverride?.pass || process.env.IMAP_PASS)
    );
    const topSlot = candidates[0]
      ? `${candidates[0].provider}:${candidates[0].model}`
      : "none";
    const reply = `System check: MongoDB ${mongo.connected ? `connected (${mongo.dbName})` : `offline (${mongo.error || "fallback"})`}, ${candidates.length} AI routes (primary: ${topSlot}), Gmail ${gmailOk ? "ready" : "unset"}, streak ${state.streakDays}d.`;

    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel: params.channel,
      toolsUsed: ["fast_path:system_status"],
    });
    return {
      matched: true,
      reply,
      fastPathSavedTokens: EST_SAVED_TOKENS,
      toolUsed: "system_status",
      streakDays: state.streakDays,
    };
  }

  return { matched: false };
}
