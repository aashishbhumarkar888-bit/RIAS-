import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { getAvailableGroqModels } from "@/lib/groq-models";

export type AiProviderId = "groq" | "gemini" | "openai" | "zai";

export interface ProviderSlot {
  id: string;
  provider: AiProviderId;
  apiKey: string;
  keyLabel: string;
  model: string;
  endpoint: string;
  supportsParallelToolCalls: boolean;
  priorityRank: number;
}

interface SlotHealth {
  cooldownUntil: number;
  failCount: number;
  successCount: number;
  emaLatencyMs: number;
  remainingTokens?: number;
  resetTokens?: string;
  lastError?: string;
}

declare global {
  var _riasProviderHealth: Map<string, SlotHealth> | undefined;
  var _riasKeyCooldowns: Map<string, { until: number; reason: string }> | undefined;
  var _riasLastRoutedModel: string | undefined;
  var _riasDotEnvCache: { mtimeMs: number; map: Record<string, string> } | undefined;
}

function readLocalEnvMap(): Record<string, string> {
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (!existsSync(envPath)) return {};
    const mtimeMs = statSync(envPath).mtimeMs;
    if (globalThis._riasDotEnvCache?.mtimeMs === mtimeMs) {
      return globalThis._riasDotEnvCache.map;
    }
    const parsed: Record<string, string> = {};
    for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2].trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (val) parsed[m[1]] = val;
    }
    globalThis._riasDotEnvCache = { mtimeMs, map: parsed };
    return parsed;
  } catch {
    return {};
  }
}

function getHealthMap(): Map<string, SlotHealth> {
  if (!globalThis._riasProviderHealth) {
    globalThis._riasProviderHealth = new Map();
  }
  return globalThis._riasProviderHealth;
}

function getKeyCooldownMap(): Map<string, { until: number; reason: string }> {
  if (!globalThis._riasKeyCooldowns) {
    globalThis._riasKeyCooldowns = new Map();
  }
  return globalThis._riasKeyCooldowns;
}

function getKeyUid(provider: AiProviderId, apiKey: string): string {
  const tail = apiKey.length >= 6 ? apiKey.slice(-6) : apiKey;
  return `${provider}:${tail}`;
}

function parseKeys(...rawValues: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawValues) {
    if (!raw) continue;
    for (const part of raw.split(/[\r\n,;]+/)) {
      const k = part.trim();
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
  }
  return out;
}

function maskKeyTag(key: string, idx: number): string {
  const tail = key.length >= 4 ? key.slice(-4) : "****";
  return `k${idx + 1}..${tail}`;
}

function parseProviderOrder(): AiProviderId[] {
  const raw = (process.env.AI_PROVIDER_ORDER || "groq,gemini,openai,zai").toLowerCase();
  const valid: AiProviderId[] = ["groq", "gemini", "openai", "zai"];
  const parsed = raw
    .split(/[,\s]+/)
    .map((s) => s.trim() as AiProviderId)
    .filter((p) => valid.includes(p));
  for (const v of valid) {
    if (!parsed.includes(v)) parsed.push(v);
  }
  return parsed;
}

export async function buildProviderCandidates(opts?: {
  overrideGroqKey?: string;
  overrideOpenAiKey?: string;
  overrideGeminiKey?: string;
  overrideZaiKey?: string;
  preferHighThroughput?: boolean;
}): Promise<ProviderSlot[]> {
  const localEnv = readLocalEnvMap();
  const order = parseProviderOrder();

  // Prioritize explicit overrides & .env.local entries over stale OS env vars
  const groqKeys = parseKeys(
    opts?.overrideGroqKey,
    localEnv.GROQ_API_KEY,
    localEnv.GROQ_API_KEYS,
    process.env.GROQ_API_KEY,
    process.env.GROQ_API_KEYS
  );
  const geminiKeys = parseKeys(
    opts?.overrideGeminiKey,
    localEnv.GEMINI_API_KEY,
    localEnv.GEMINI_API_KEYS,
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEYS,
    process.env.GOOGLE_API_KEY
  );
  const openaiKeys = parseKeys(
    opts?.overrideOpenAiKey,
    localEnv.OPENAI_API_KEY,
    localEnv.OPENAI_API_KEYS,
    process.env.OPENAI_API_KEY,
    process.env.OPENAI_API_KEYS
  );
  const zaiKeys = parseKeys(
    opts?.overrideZaiKey,
    localEnv.ZAI_API_KEY,
    localEnv.ZAI_API_KEYS,
    process.env.ZAI_API_KEY,
    process.env.ZAI_API_KEYS,
    process.env.ZHIPU_API_KEY
  );

  // Discover active Groq models dynamically across available Groq keys (excluding weak 20b/8b models)
  let groqModels = [
    "openai/gpt-oss-120b",
    "llama-3.3-70b-versatile",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "meta-llama/llama-4-scout-17b-16e-instruct",
  ];
  for (const gk of groqKeys) {
    try {
      const discovered = await getAvailableGroqModels(gk);
      const strong = discovered.chatModels.filter(
        (m) => !/gpt-oss-20b|-8b-instant/i.test(m)
      );
      if (strong.length > 0 && strong.length !== 6) {
        groqModels = strong.slice(0, 4);
        break;
      }
      if (strong.length > 0) {
        groqModels = strong.slice(0, 4);
      }
    } catch {
      // Try next Groq key
    }
  }
  if (groqKeys.length > 0) {
    const envGroq = process.env.GROQ_AGENT_MODEL?.trim();
    if (envGroq) {
      groqModels = [envGroq, ...groqModels.filter((m) => m !== envGroq)];
    }
  }

  const geminiModels = Array.from(
    new Set(
      [
        process.env.GEMINI_MODEL?.trim(),
        "gemini-3.5-flash",
        "gemini-flash-latest",
        "gemini-flash-lite-latest",
        "gemini-3.1-flash-lite",
      ].filter((m): m is string => Boolean(m))
    )
  );
  const openaiModels = Array.from(
    new Set(
      [
        process.env.OPENAI_MODEL?.trim(),
        "gpt-4.1-mini",
        "gpt-4o-mini",
        "gpt-4o",
      ].filter((m): m is string => Boolean(m))
    )
  );
  const zaiEndpoint =
    process.env.ZAI_BASE_URL?.trim() ||
    "https://api.z.ai/api/paas/v4/chat/completions";
  const zaiModels = Array.from(
    new Set(
      [
        process.env.ZAI_MODEL?.trim(),
        "glm-4.5-flash",
        "glm-5.3-flash",
        "glm-4.7",
        "glm-4.5",
      ].filter((m): m is string => Boolean(m))
    )
  );

  const slots: ProviderSlot[] = [];

  for (let pIdx = 0; pIdx < order.length; pIdx++) {
    const provider = order[pIdx];
    const baseRank = pIdx * 100;

    if (provider === "groq") {
      groqKeys.forEach((apiKey, kIdx) => {
        groqModels.forEach((model, mIdx) => {
          slots.push({
            id: `groq:${maskKeyTag(apiKey, kIdx)}:${model}`,
            provider: "groq",
            apiKey,
            keyLabel: maskKeyTag(apiKey, kIdx),
            model,
            endpoint: "https://api.groq.com/openai/v1/chat/completions",
            supportsParallelToolCalls: true,
            priorityRank: baseRank + kIdx * 80 + mIdx * 20,
          });
        });
      });
    } else if (provider === "gemini") {
      geminiKeys.forEach((apiKey, kIdx) => {
        geminiModels.forEach((model, mIdx) => {
          slots.push({
            id: `gemini:${maskKeyTag(apiKey, kIdx)}:${model}`,
            provider: "gemini",
            apiKey,
            keyLabel: maskKeyTag(apiKey, kIdx),
            model,
            endpoint:
              "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            supportsParallelToolCalls: false,
            priorityRank: baseRank + kIdx * 80 + mIdx * 20,
          });
        });
      });
    } else if (provider === "openai") {
      openaiKeys.forEach((apiKey, kIdx) => {
        openaiModels.forEach((model, mIdx) => {
          slots.push({
            id: `openai:${maskKeyTag(apiKey, kIdx)}:${model}`,
            provider: "openai",
            apiKey,
            keyLabel: maskKeyTag(apiKey, kIdx),
            model,
            endpoint: "https://api.openai.com/v1/chat/completions",
            supportsParallelToolCalls: true,
            priorityRank: baseRank + kIdx * 80 + mIdx * 20,
          });
        });
      });
    } else if (provider === "zai") {
      zaiKeys.forEach((apiKey, kIdx) => {
        zaiModels.forEach((model, mIdx) => {
          slots.push({
            id: `zai:${maskKeyTag(apiKey, kIdx)}:${model}`,
            provider: "zai",
            apiKey,
            keyLabel: maskKeyTag(apiKey, kIdx),
            model,
            endpoint: zaiEndpoint,
            supportsParallelToolCalls: false,
            priorityRank: baseRank + kIdx * 80 + mIdx * 20,
          });
        });
      });
    }
  }

  // Sort healthy slots first by priorityRank + observed failure/latency penalty
  const health = getHealthMap();
  const keyCooldowns = getKeyCooldownMap();
  const now = Date.now();

  return slots.sort((a, b) => {
    const ha = health.get(a.id);
    const hb = health.get(b.id);
    const ka = keyCooldowns.get(getKeyUid(a.provider, a.apiKey));
    const kb = keyCooldowns.get(getKeyUid(b.provider, b.apiKey));
    const aCooling =
      (ha && ha.cooldownUntil > now) || (ka && ka.until > now) ? 1 : 0;
    const bCooling =
      (hb && hb.cooldownUntil > now) || (kb && kb.until > now) ? 1 : 0;
    if (aCooling !== bCooling) return aCooling - bCooling;

    if (aCooling && bCooling) {
      const aUntil = Math.max(ha?.cooldownUntil || 0, ka?.until || 0);
      const bUntil = Math.max(hb?.cooldownUntil || 0, kb?.until || 0);
      return aUntil - bUntil;
    }

    const aLowRate = ha?.remainingTokens !== undefined && ha.remainingTokens < 1600 ? 45 : 0;
    const bLowRate = hb?.remainingTokens !== undefined && hb.remainingTokens < 1600 ? 45 : 0;
    const aSticky =
      a.id === globalThis._riasLastRoutedModel && (ha?.failCount || 0) === 0 ? -15 : 0;
    const bSticky =
      b.id === globalThis._riasLastRoutedModel && (hb?.failCount || 0) === 0 ? -15 : 0;

    const aScore =
      a.priorityRank +
      (ha?.failCount || 0) * 30 +
      aLowRate +
      aSticky +
      Math.min(6, Math.round((ha?.emaLatencyMs || 0) / 1000));
    const bScore =
      b.priorityRank +
      (hb?.failCount || 0) * 30 +
      bLowRate +
      bSticky +
      Math.min(6, Math.round((hb?.emaLatencyMs || 0) / 1000));
    return aScore - bScore;
  });
}

function recordSlotSuccess(
  slotId: string,
  latencyMs: number,
  rateHeaders?: { remainingTokens?: number; resetTokens?: string }
) {
  const map = getHealthMap();
  const prev = map.get(slotId);
  const ema = prev?.emaLatencyMs
    ? Math.round(prev.emaLatencyMs * 0.7 + latencyMs * 0.3)
    : latencyMs;
  map.set(slotId, {
    cooldownUntil: 0,
    failCount: 0,
    successCount: (prev?.successCount || 0) + 1,
    emaLatencyMs: ema,
    remainingTokens: rateHeaders?.remainingTokens ?? prev?.remainingTokens,
    resetTokens: rateHeaders?.resetTokens ?? prev?.resetTokens,
  });
  globalThis._riasLastRoutedModel = slotId;
}

function recordSlotFailure(
  slot: ProviderSlot,
  status: number,
  detail: string,
  retryAfterHeader?: string | null
): "dead_key" | "rate_limit" | "model_error" {
  const map = getHealthMap();
  const prev = map.get(slot.id);
  const lower = detail.toLowerCase();

  let kind: "dead_key" | "rate_limit" | "model_error" = "model_error";
  let cooldownMs = 30_000;
  if (
    status === 401 ||
    status === 403 ||
    lower.includes("invalid api key") ||
    lower.includes("incorrect api key")
  ) {
    kind = "dead_key";
    cooldownMs = 10 * 60_000;
  } else if (
    status === 402 ||
    lower.includes("insufficient_quota") ||
    lower.includes("exceeded your current quota") ||
    lower.includes("no credits remaining") ||
    lower.includes("insufficient balance") ||
    lower.includes('"1113"') ||
    lower.includes("balance") ||
    lower.includes("credit")
  ) {
    kind = "dead_key";
    cooldownMs = 10 * 60_000;
  } else if (status === 429) {
    kind = "rate_limit";
    const sec = Number(retryAfterHeader || "0");
    cooldownMs =
      Number.isFinite(sec) && sec > 0
        ? Math.min(90_000, Math.max(20_000, sec * 1000))
        : 45_000;
  } else if (status === 404 || status === 400) {
    kind = "model_error";
    cooldownMs = 5 * 60_000;
  }

  if (kind === "dead_key") {
    getKeyCooldownMap().set(getKeyUid(slot.provider, slot.apiKey), {
      until: Date.now() + cooldownMs,
      reason: `HTTP ${status}`,
    });
  }

  map.set(slot.id, {
    cooldownUntil: Date.now() + cooldownMs,
    failCount: (prev?.failCount || 0) + 1,
    successCount: prev?.successCount || 0,
    emaLatencyMs: prev?.emaLatencyMs || 0,
    lastError: `HTTP ${status}: ${detail.slice(0, 120)}`,
  });
  return kind;
}

export function getProviderPoolSummary() {
  const localEnv = readLocalEnvMap();
  const groqCount = parseKeys(
    localEnv.GROQ_API_KEY,
    localEnv.GROQ_API_KEYS,
    process.env.GROQ_API_KEY,
    process.env.GROQ_API_KEYS
  ).length;
  const geminiCount = parseKeys(
    localEnv.GEMINI_API_KEY,
    localEnv.GEMINI_API_KEYS,
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEYS,
    process.env.GOOGLE_API_KEY
  ).length;
  const openaiCount = parseKeys(
    localEnv.OPENAI_API_KEY,
    localEnv.OPENAI_API_KEYS,
    process.env.OPENAI_API_KEY,
    process.env.OPENAI_API_KEYS
  ).length;
  const zaiCount = parseKeys(
    localEnv.ZAI_API_KEY,
    localEnv.ZAI_API_KEYS,
    process.env.ZAI_API_KEY,
    process.env.ZAI_API_KEYS,
    process.env.ZHIPU_API_KEY
  ).length;

  const health = getHealthMap();
  const now = Date.now();
  const coolingDown = Array.from(health.entries())
    .filter(([, h]) => h.cooldownUntil > now)
    .map(([id, h]) => ({
      id,
      retryInSec: Math.ceil((h.cooldownUntil - now) / 1000),
      lastError: h.lastError,
    }));

  return {
    totalKeys: groqCount + geminiCount + openaiCount + zaiCount,
    providers: {
      groq: groqCount,
      gemini: geminiCount,
      openai: openaiCount,
      zai: zaiCount,
    },
    providerOrder: parseProviderOrder(),
    lastRoutedModel: globalThis._riasLastRoutedModel || null,
    coolingDown,
  };
}

export interface TokenUsageMetrics {
  promptTokens: number;
  cachedTokens: number;
  cacheHitPct: number;
  completionTokens: number;
  remainingTokens?: number;
  resetTokens?: string;
}

export interface RoutedStreamTurnResult {
  provider: AiProviderId;
  modelUsed: string;
  content: string;
  toolCalls: Array<{
    id: string;
    type: string;
    function: { name: string; arguments: string };
  }>;
  usage?: TokenUsageMetrics;
}

function sanitizeMessagesForProvider(
  provider: AiProviderId,
  messages: unknown[]
): unknown[] {
  if (provider !== "gemini") return messages;

  const unsignedToolIds = new Set<string>();
  const out: unknown[] = [];

  for (const raw of messages) {
    const m = raw as {
      role?: string;
      content?: string | null;
      tool_call_id?: string;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
        extra_content?: { google?: { thought_signature?: string } };
      }>;
    };

    if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      const allSigned = m.tool_calls.every((tc) =>
        Boolean(tc.extra_content?.google?.thought_signature)
      );
      if (!allSigned) {
        for (const tc of m.tool_calls) {
          if (tc.id) unsignedToolIds.add(tc.id);
        }
        const summary = m.tool_calls
          .map(
            (tc) =>
              `[Tool Executed: ${tc.function?.name || "tool"}(${tc.function?.arguments || "{}"})]`
          )
          .join("\n");
        out.push({
          role: "assistant",
          content: [m.content, summary].filter(Boolean).join("\n"),
        });
        continue;
      }
    }

    if (m.role === "tool" && m.tool_call_id && unsignedToolIds.has(m.tool_call_id)) {
      out.push({
        role: "user",
        content: `[Tool Result]: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content || "")}`,
      });
      continue;
    }

    out.push(raw);
  }

  return out;
}

export async function callAutoRoutedStreamingTurn(params: {
  messages: unknown[];
  tools: unknown[];
  maxTokens?: number;
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  };
  onDelta: (delta: string) => void;
  onRouteSwitch?: (provider: AiProviderId, model: string) => void;
}): Promise<RoutedStreamTurnResult> {
  const candidates = await buildProviderCandidates({
    overrideGroqKey: params.overrideKeys?.groq,
    overrideOpenAiKey: params.overrideKeys?.openai,
    overrideGeminiKey: params.overrideKeys?.gemini,
    overrideZaiKey: params.overrideKeys?.zai,
  });

  if (candidates.length === 0) {
    throw new Error(
      "No AI API keys active. Add GROQ_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, or ZAI_API_KEY in .env.local or Core Setup."
    );
  }

  let lastError = "All AI providers failed.";
  const deadKeysInAttempt = new Set<string>();
  const retried429Slots = new Set<string>();
  let liveRequestsTried = 0;

  for (let i = 0; i < candidates.length; i++) {
    const slot = candidates[i];
    if (liveRequestsTried >= 12) break;
    const keyUid = getKeyUid(slot.provider, slot.apiKey);
    if (deadKeysInAttempt.has(keyUid)) continue;
    liveRequestsTried++;

    const started = Date.now();
    params.onRouteSwitch?.(slot.provider, slot.model);

    const isReasoningModel =
      slot.provider === "gemini" ||
      (slot.provider === "groq" && /(?:qwen|gpt-oss)/i.test(slot.model));
    const effectiveMaxTokens = isReasoningModel
      ? Math.max(params.maxTokens ?? 1400, 1200)
      : params.maxTokens ?? 1400;

    const payload: Record<string, unknown> = {
      model: slot.model,
      temperature: 0.3,
      max_tokens: effectiveMaxTokens,
      stream: true,
      tools: params.tools,
      tool_choice: "auto",
      messages: sanitizeMessagesForProvider(slot.provider, params.messages),
    };
    if (isReasoningModel) {
      payload.reasoning_effort = "low";
    }
    if (slot.provider === "groq" || slot.provider === "openai") {
      payload.stream_options = { include_usage: true };
    }
    if (slot.supportsParallelToolCalls) {
      payload.parallel_tool_calls = false;
    }

    let res: Response;
    try {
      res = await fetch(slot.endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(35_000),
        headers: {
          Authorization: `Bearer ${slot.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch (netErr) {
      const msg = netErr instanceof Error ? netErr.message : "Network error";
      lastError = `${slot.provider} (${slot.model}): ${msg}`;
      recordSlotFailure(slot, 503, msg);
      continue;
    }

    const remHeader = res.headers.get("x-ratelimit-remaining-tokens");
    const resetHeader = res.headers.get("x-ratelimit-reset-tokens") || undefined;
    const remainingTokens = remHeader !== null && remHeader !== "" ? Number(remHeader) : undefined;

    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      lastError = `${slot.provider.toUpperCase()} HTTP ${res.status} (${slot.model}): ${text.slice(0, 180)}`;

      if (res.status === 429 && !retried429Slots.has(slot.id)) {
        retried429Slots.add(slot.id);
        const retryAfterSec = Number(res.headers.get("retry-after") || "0");
        if (!Number.isFinite(retryAfterSec) || retryAfterSec <= 2) {
          const jitterMs = 350 + Math.floor(Math.random() * 300);
          await new Promise((r) => setTimeout(r, jitterMs));
          i--;
          continue;
        }
      }

      const kind = recordSlotFailure(
        slot,
        res.status,
        text,
        res.headers.get("retry-after")
      );
      if (kind === "dead_key") {
        deadKeysInAttempt.add(keyUid);
      }
      continue;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuf = "";
    let fullContent = "";
    let usagePromptTokens = 0;
    let usageCachedTokens = 0;
    let usageCompletionTokens = 0;
    const toolMap = new Map<
      number,
      {
        id: string;
        name: string;
        arguments: string;
        extra_content?: unknown;
      }
    >();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });
      const lines = sseBuf.split("\n");
      sseBuf = lines.pop() || "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const chunkStr = line.slice(5).trim();
        if (chunkStr === "[DONE]") continue;

        try {
          const parsed = JSON.parse(chunkStr) as {
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              prompt_tokens_details?: { cached_tokens?: number };
              cached_tokens?: number;
            };
            x_groq?: {
              usage?: {
                prompt_tokens?: number;
                completion_tokens?: number;
                prompt_tokens_details?: { cached_tokens?: number };
                cached_tokens?: number;
              };
            };
            choices?: Array<{
              delta?: {
                content?: string | null;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                  extra_content?: unknown;
                }>;
              };
            }>;
          };

          const rawUsage = parsed.usage || parsed.x_groq?.usage;
          if (rawUsage) {
            if (typeof rawUsage.prompt_tokens === "number") {
              usagePromptTokens = rawUsage.prompt_tokens;
            }
            if (typeof rawUsage.completion_tokens === "number") {
              usageCompletionTokens = rawUsage.completion_tokens;
            }
            const cachedVal =
              rawUsage.prompt_tokens_details?.cached_tokens ?? rawUsage.cached_tokens;
            if (typeof cachedVal === "number") {
              usageCachedTokens = cachedVal;
            }
          }

          const delta = parsed.choices?.[0]?.delta;
          if (!delta) continue;

          if (delta.tool_calls && delta.tool_calls.length > 0) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const existing = toolMap.get(idx) || {
                id: tc.id || `tc-${Date.now()}-${idx}`,
                name: "",
                arguments: "",
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name += tc.function.name;
              if (tc.function?.arguments) {
                existing.arguments += tc.function.arguments;
              }
              if (tc.extra_content) {
                existing.extra_content = tc.extra_content;
              }
              toolMap.set(idx, existing);
            }
          } else if (delta.content) {
            fullContent += delta.content;
            if (toolMap.size === 0) {
              params.onDelta(delta.content);
            }
          }
        } catch {
          // Ignore malformed SSE chunk
        }
      }
    }

    const toolCalls = Array.from(toolMap.values())
      .filter((t) => t.name)
      .map((t) => ({
        id: t.id,
        type: "function",
        function: { name: t.name, arguments: t.arguments || "{}" },
        ...(t.extra_content ? { extra_content: t.extra_content } : {}),
      }));

    if (toolCalls.length === 0 && !fullContent.trim()) {
      lastError = `${slot.provider} (${slot.model}) returned empty text and no tool calls (reasoning exhaustion).`;
      recordSlotFailure(slot, 500, "empty assistant response");
      continue;
    }

    // If provider omits explicit usage block, keep accurate zero/undefined or fallback estimate cleanly
    const cacheHitPct =
      usagePromptTokens > 0
        ? Math.min(100, Math.round((usageCachedTokens / usagePromptTokens) * 100))
        : 0;

    recordSlotSuccess(slot.id, Date.now() - started, {
      remainingTokens: Number.isFinite(remainingTokens) ? remainingTokens : undefined,
      resetTokens: resetHeader,
    });

    return {
      provider: slot.provider,
      modelUsed: `${slot.provider}:${slot.model}`,
      content: fullContent,
      toolCalls,
      usage: {
        promptTokens: usagePromptTokens,
        cachedTokens: usageCachedTokens,
        cacheHitPct,
        completionTokens: usageCompletionTokens,
        ...(Number.isFinite(remainingTokens) ? { remainingTokens } : {}),
        ...(resetHeader ? { resetTokens: resetHeader } : {}),
      },
    };
  }

  throw new Error(lastError);
}

export async function completeAutoRouted(params: {
  messages: unknown[];
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  rotationOffset?: number;
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  };
}): Promise<{ provider: AiProviderId; modelUsed: string; content: string }> {
  const candidates = await buildProviderCandidates({
    overrideGroqKey: params.overrideKeys?.groq,
    overrideOpenAiKey: params.overrideKeys?.openai,
    overrideGeminiKey: params.overrideKeys?.gemini,
    overrideZaiKey: params.overrideKeys?.zai,
  });

  if (candidates.length === 0) {
    throw new Error("No AI API keys configured.");
  }

  // Spread concurrent sub-agents across different healthy providers/keys first
  const offset = params.rotationOffset || 0;
  const primarySlice = candidates.slice(0, Math.min(candidates.length, 6));
  const rotated = [
    ...primarySlice.slice(offset % primarySlice.length),
    ...primarySlice.slice(0, offset % primarySlice.length),
    ...candidates.slice(primarySlice.length),
  ];

  let lastError = "All AI providers failed.";
  const deadKeysInAttempt = new Set<string>();
  let liveRequestsTried = 0;

  for (const slot of rotated) {
    if (liveRequestsTried >= 10) break;
    const keyUid = getKeyUid(slot.provider, slot.apiKey);
    if (deadKeysInAttempt.has(keyUid)) continue;
    liveRequestsTried++;

    const started = Date.now();
    const isReasoningComplete =
      slot.provider === "gemini" ||
      (slot.provider === "groq" && /(?:qwen|gpt-oss)/i.test(slot.model));
    const body: Record<string, unknown> = {
      model: slot.model,
      temperature: params.temperature ?? 0.25,
      max_tokens: isReasoningComplete
        ? Math.max(params.maxTokens ?? 1200, 1200)
        : params.maxTokens ?? 900,
      messages: params.messages,
    };
    if (isReasoningComplete) {
      body.reasoning_effort = "low";
    }
    if (params.jsonMode && slot.provider !== "zai") {
      body.response_format = { type: "json_object" };
    }

    try {
      const res = await fetch(slot.endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: {
          Authorization: `Bearer ${slot.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        lastError = `${slot.provider} HTTP ${res.status} (${slot.model}): ${text.slice(0, 140)}`;
        const kind = recordSlotFailure(
          slot,
          res.status,
          text,
          res.headers.get("retry-after")
        );
        if (kind === "dead_key") {
          deadKeysInAttempt.add(keyUid);
        }
        continue;
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content?.trim() || "";
      if (!content) {
        lastError = `${slot.provider} (${slot.model}) returned empty content.`;
        continue;
      }

      recordSlotSuccess(slot.id, Date.now() - started);
      return {
        provider: slot.provider,
        modelUsed: `${slot.provider}:${slot.model}`,
        content,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Request failed";
      lastError = `${slot.provider} (${slot.model}): ${msg}`;
      recordSlotFailure(slot, 503, msg);
    }
  }

  throw new Error(lastError);
}

export async function verifyProviderKey(params: {
  provider: AiProviderId;
  apiKey: string;
}): Promise<{ ok: boolean; detail: string }> {
  const key = params.apiKey.trim();
  if (!key) return { ok: false, detail: "API key is empty." };

  try {
    if (params.provider === "groq") {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { ok: false, detail: `Groq rejected key (HTTP ${res.status}).` };
      const json = (await res.json()) as { data?: Array<{ id: string }> };
      return {
        ok: true,
        detail: `Groq key valid (${(json.data || []).length} models accessible).`,
      };
    }

    if (params.provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { ok: false, detail: `OpenAI rejected key (HTTP ${res.status}).` };
      return { ok: true, detail: "OpenAI API key verified." };
    }

    if (params.provider === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) return { ok: false, detail: `Gemini rejected key (HTTP ${res.status}).` };
      const json = (await res.json()) as { models?: unknown[] };
      return {
        ok: true,
        detail: `Gemini key verified (${(json.models || []).length} models).`,
      };
    }

    // Z.ai models list probe (does not consume balance)
    const zaiModelsUrl = "https://api.z.ai/api/paas/v4/models";
    const res = await fetch(zaiModelsUrl, {
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${key}`,
      },
    });
    if (!res.ok) {
      return { ok: false, detail: `Z.ai rejected key (HTTP ${res.status}).` };
    }
    const json = (await res.json()) as { data?: unknown[] };
    return {
      ok: true,
      detail: `Z.ai API key verified (${(json.data || []).length} models visible).`,
    };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "Verification failed.",
    };
  }
}
