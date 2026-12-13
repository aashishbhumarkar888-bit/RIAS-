const PREFERRED_AGENT_MODELS = [
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "qwen/qwen3-32b",
  "moonshotai/kimi-k2-instruct",
];

const PREFERRED_VISION_MODELS = [
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "meta-llama/llama-4-scout-17b-16e-instruct",
];

const NON_CHAT_PATTERNS = [
  /whisper/i,
  /tts/i,
  /guard/i,
  /orpheus/i,
  /embed/i,
  /moderation/i,
  /allam/i,
  /compound/i,
  /gpt-oss-20b/i,
  /-8b-instant/i,
];

const cache = new Map<
  string,
  { expiresAt: number; chatModels: string[]; visionModels: string[] }
>();

export async function getAvailableGroqModels(apiKey: string): Promise<{
  chatModels: string[];
  visionModels: string[];
}> {
  const keySig = apiKey.slice(-8);
  const hit = cache.get(keySig);
  if (hit && Date.now() < hit.expiresAt) {
    return { chatModels: hit.chatModels, visionModels: hit.visionModels };
  }

  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        chatModels: PREFERRED_AGENT_MODELS,
        visionModels: PREFERRED_VISION_MODELS,
      };
    }

    const json = (await res.json()) as {
      data?: Array<{ id: string; active?: boolean }>;
    };
    const allIds = (json.data || [])
      .filter((m) => m.active !== false)
      .map((m) => m.id)
      .filter((id) => !NON_CHAT_PATTERNS.some((re) => re.test(id)));

    const chatModels: string[] = [];
    for (const pref of PREFERRED_AGENT_MODELS) {
      if (allIds.includes(pref)) chatModels.push(pref);
    }
    for (const id of allIds) {
      if (!chatModels.includes(id)) chatModels.push(id);
    }

    const visionModels: string[] = [];
    for (const pref of PREFERRED_VISION_MODELS) {
      if (allIds.includes(pref)) visionModels.push(pref);
    }
    for (const id of allIds) {
      if (
        (id.includes("llama-4") || id.includes("vision")) &&
        !visionModels.includes(id)
      ) {
        visionModels.push(id);
      }
    }

    const resolved = {
      chatModels: chatModels.length ? chatModels : PREFERRED_AGENT_MODELS,
      visionModels,
    };

    cache.set(keySig, {
      expiresAt: Date.now() + 10 * 60 * 1000,
      ...resolved,
    });
    return resolved;
  } catch {
    return {
      chatModels: PREFERRED_AGENT_MODELS,
      visionModels: PREFERRED_VISION_MODELS,
    };
  }
}
