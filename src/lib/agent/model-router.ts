import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  buildProviderCandidates,
  callAutoRoutedStreamingTurn,
  completeAutoRouted,
} from "@/lib/ai/provider-router";

export interface VisualStepDecision {
  reasoning: string;
  action: "click_id" | "click_xy" | "type_id" | "scroll" | "press_key" | "done";
  elementId?: number;
  x?: number;
  y?: number;
  text?: string;
  pressEnter?: boolean;
  direction?: "up" | "down" | "top" | "bottom";
  keys?: string;
  summary: string;
  modelUsed: string;
}

declare global {
  var _riasVisionCooldown: Map<string, number> | undefined;
}

function getVisionCooldownMap(): Map<string, number> {
  if (!globalThis._riasVisionCooldown) {
    globalThis._riasVisionCooldown = new Map();
  }
  return globalThis._riasVisionCooldown;
}

function getLocalKey(name: string): string {
  const fromProc = process.env[name]?.trim();
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (existsSync(envPath)) {
      const raw = readFileSync(envPath, "utf8");
      const m = raw.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`, "m"));
      if (m?.[1]?.trim()) {
        return m[1].trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // Ignore
  }
  return fromProc || "";
}

export async function completeVisualComputerStep(params: {
  goal: string;
  url: string;
  title: string;
  elementsSummary: string;
  visibleText: string;
  screenshotDataUrl: string;
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  };
}): Promise<VisualStepDecision> {
  const geminiKey =
    params.overrideKeys?.gemini || getLocalKey("GEMINI_API_KEY").split(",")[0]?.trim();
  const openaiKey =
    params.overrideKeys?.openai || getLocalKey("OPENAI_API_KEY").split(",")[0]?.trim();
  const groqKey =
    params.overrideKeys?.groq || getLocalKey("GROQ_API_KEY").split(",")[0]?.trim();

  const visionTargets: Array<{
    provider: string;
    model: string;
    endpoint: string;
    apiKey: string;
  }> = [];

  if (geminiKey) {
    visionTargets.push(
      {
        provider: "gemini",
        model: process.env.GEMINI_VISION_MODEL?.trim() || "gemini-3.8-flash",
        endpoint:
          "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        apiKey: geminiKey,
      },
      {
        provider: "gemini",
        model: "gemini-3.5-flash",
        endpoint:
          "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        apiKey: geminiKey,
      }
    );
  }

  if (groqKey) {
    visionTargets.push({
      provider: "groq",
      model: process.env.GROQ_VISION_MODEL?.trim() || "qwen/qwen3.8-27b",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: groqKey,
    });
  }

  if (openaiKey) {
    visionTargets.push({
      provider: "openai",
      model: "gpt-4o",
      endpoint: "https://api.openai.com/v1/chat/completions",
      apiKey: openaiKey,
    });
  }

  const promptText = `You are RIAS's Visual Computer-Use Brain inspecting a Set-of-Mark annotated Chrome viewport (red numbered badges [1], [2]... correspond to clickable DOM elements).
GOAL: ${params.goal}
CURRENT PAGE: ${params.title} (${params.url})

INTERACTIVE ELEMENTS:
${params.elementsSummary}

VISIBLE TEXT EXCERPT:
${params.visibleText.slice(0, 1200)}

Return STRICT JSON ONLY choosing the single best next UI action:
{
  "reasoning": "brief why",
  "action": "click_id" | "click_xy" | "type_id" | "scroll" | "press_key" | "done",
  "elementId": 1,
  "x": 500,
  "y": 300,
  "text": "optional text if type_id",
  "pressEnter": false,
  "direction": "down",
  "keys": "Enter",
  "summary": "short human-readable summary"
}`;

  const visionCooldowns = getVisionCooldownMap();
  for (const target of visionTargets) {
    const slotKey = `${target.provider}:${target.model}`;
    if ((visionCooldowns.get(slotKey) || 0) > Date.now()) continue;
    try {
      const needsLowReasoning =
        target.provider === "gemini" ||
        (target.provider === "groq" && /(?:qwen|gpt-oss)/i.test(target.model));
      const res = await fetch(target.endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(18_000),
        headers: {
          Authorization: `Bearer ${target.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: target.model,
          temperature: 0.15,
          max_tokens: needsLowReasoning ? 2048 : 600,
          ...(needsLowReasoning ? { reasoning_effort: "low" } : {}),
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: promptText },
                {
                  type: "image_url",
                  image_url: { url: params.screenshotDataUrl },
                },
              ],
            },
          ],
        }),
      });

      if (!res.ok) {
        if (res.status === 404 || res.status === 401 || res.status === 403 || res.status === 429) {
          visionCooldowns.set(slotKey, Date.now() + 15 * 60_000);
        }
        continue;
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = json.choices?.[0]?.message?.content?.trim() || "";
      const cleaned = raw
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned) as Omit<VisualStepDecision, "modelUsed">;
      return {
        ...parsed,
        modelUsed: `${target.provider}:${target.model}`,
      };
    } catch {
      // Fail over to next multimodal target
    }
  }

  // Fallback to DOM-only reasoning across fast text pool if multimodal vision failed
  const fallback = await completeAutoRouted({
    jsonMode: true,
    maxTokens: 400,
    temperature: 0.15,
    overrideKeys: params.overrideKeys,
    messages: [{ role: "user", content: promptText }],
  });
  const cleaned = fallback.content
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Omit<VisualStepDecision, "modelUsed">;
  return { ...parsed, modelUsed: fallback.modelUsed };
}

export {
  buildProviderCandidates,
  callAutoRoutedStreamingTurn,
  completeAutoRouted,
};
