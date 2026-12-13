import {
  buildProviderCandidates,
  completeAutoRouted,
} from "./ai/provider-router";
import { getAvailableGroqModels } from "./groq-models";
import { PERSONAS } from "./personas";
import {
  AiRoastPayloadSchema,
  type AiRoastPayload,
  type PersonaId,
  type ScrapedSite,
} from "./types";

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

function extractJsonBlock(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function buildRoastPrompt(site: ScrapedSite, personaId: PersonaId): string {
  const persona = PERSONAS[personaId];
  return `${persona.systemTone}

You are auditing this live website for "RIAS — Roast It & Ship".
Your output MUST be sharp, specific to what is actually on this site (quote or reference real text/visuals), entertaining enough to screenshot and share on X/WhatsApp, AND genuinely actionable so the builder can ship fixes in 10 minutes.

WEBSITE DATA:
- Domain: ${site.domain}
- URL: ${site.finalUrl}
- Page Title: ${site.title}
- Meta Description: ${site.description || "(missing)"}
- H1 Headings: ${site.h1s.length ? site.h1s.join(" | ") : "(none found)"}
- H2 Headings: ${site.h2s.length ? site.h2s.join(" | ") : "(none found)"}
- Detected CTAs / Buttons: ${site.ctas.length ? site.ctas.join(" | ") : "(none detected)"}
- Metrics: ${site.wordCount} words, ${site.linkCount} links, ${site.imageCount} images (${site.missingAltCount} missing alt), viewport meta=${site.hasViewportMeta}, fetch=${site.loadTimeMs}ms
- Visible Page Excerpt:
"""
${site.bodyExcerpt.slice(0, 2400)}
"""
${
  site.screenshotDataUrl
    ? "\nA desktop screenshot (1280x800) is attached. Critique visual hierarchy, contrast, clutter, above-the-fold clarity, and layout based on what you actually SEE in the image."
    : "\nNo screenshot was attached. Focus on copy, structure, and conversion hierarchy."
}

Return ONLY valid JSON matching this exact shape (no markdown fences, no commentary):
{
  "overallScore": <integer 0-100, calibrated honestly—most landing pages score 42-78, exceptional ones 82+>,
  "subScores": {
    "clarity": <integer 0-100>,
    "trust": <integer 0-100>,
    "hierarchy": <integer 0-100>,
    "ctaPunch": <integer 0-100>
  },
  "oneLineVerdict": "<Punchy, quotable 1-sentence roast under 140 chars>",
  "badgeTitle": "<2-4 word funny archetype badge, e.g. 'Buzzword Soup Enjoyer' or 'Buried CTA Minimalist'>",
  "critiques": [
    {
      "area": "<e.g. 'Above the Fold', 'Hero Headline', 'Primary CTA', 'Trust Signals', 'Visual Clutter'>",
      "severity": "<'critical' | 'warning' | 'nit'>",
      "roast": "<2-3 sentences referencing exact site copy or visual layout>",
      "fix": "<Concrete 1-2 sentence instruction to fix it today>"
    }
  ],
  "heroRewrite": {
    "beforeHeadline": "<Actual H1 or main hero headline from the site>",
    "afterHeadline": "<High-converting, concrete replacement headline under 12 words>",
    "beforeSubhead": "<Actual subheadline or meta description>",
    "afterSubhead": "<Crisp 1-2 sentence value-prop subheadline naming the target user & outcome>",
    "beforeCta": "<Actual main CTA button text or '(missing)'>",
    "afterCta": "<Action-oriented CTA button text, e.g. 'Roast My Page Free ->'>",
    "rationale": "<1-2 sentences explaining why this rewrite converts better>"
  },
  "quickFixes": [
    {
      "title": "<Short fix title, e.g. 'Conversion Hero Replacement'>",
      "impact": "<Expected lift, e.g. '+Clarity & First-Fold Conversion'>",
      "codeSnippet": "<Clean, drop-in Tailwind CSS HTML snippet tailored to this exact brand/domain>",
      "language": "html"
    }
  ]
}

Rules:
- Provide 4 items in "critiques" and 2 or 3 items in "quickFixes".
- Make sure "quickFixes[0].codeSnippet" is ready to copy-paste Tailwind HTML implementing your heroRewrite for ${site.domain}.
- Keep strings crisp and punchy; never fabricate fake metrics about their company.`;
}

async function callGroqChat(
  apiKey: string,
  model: string,
  prompt: string,
  screenshotDataUrl?: string
): Promise<AiRoastPayload> {
  const userContent = screenshotDataUrl
    ? [
        { type: "text", text: prompt },
        { type: "image_url", image_url: { url: screenshotDataUrl } },
      ]
    : prompt;

  const res = await fetch(GROQ_ENDPOINT, {
    method: "POST",
    signal: AbortSignal.timeout(25000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      max_tokens: 2048,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You are RIAS, an elite landing-page conversion critic. Always reply with strict JSON only.",
        },
        {
          role: "user",
          content: userContent,
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Groq API ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data.choices?.[0]?.message?.content;
  if (!rawText) {
    throw new Error("Empty completion returned from Groq.");
  }

  const parsedJson = JSON.parse(extractJsonBlock(rawText));
  return AiRoastPayloadSchema.parse(parsedJson);
}

function buildDomGroundedFallbackRoast(
  site: ScrapedSite,
  personaId: PersonaId
): AiRoastPayload {
  const persona = PERSONAS[personaId];
  const currentH1 = site.h1s[0] || site.title || site.domain;
  const currentSub =
    site.description ||
    site.bodyExcerpt.slice(0, 140) ||
    "No clear subheadline found above the fold.";
  const currentCta = site.ctas[0] || "Learn More";

  const hasWeakH1 =
    !site.h1s.length ||
    currentH1.split(/\s+/).length < 3 ||
    /welcome|home|ai-powered|revolution|next-gen/i.test(currentH1);
  const hasWeakCta =
    !site.ctas.length ||
    /learn more|read more|submit|click here/i.test(currentCta);
  const isWordy = site.wordCount > 1100;
  const hasThinCopy = site.wordCount < 120;

  const clarity = Math.max(
    28,
    Math.min(
      86,
      72 -
        (hasWeakH1 ? 18 : 0) -
        (hasThinCopy ? 14 : 0) -
        (site.description ? 0 : 10)
    )
  );
  const trust = Math.max(
    30,
    Math.min(
      85,
      68 - (site.missingAltCount > 2 ? 8 : 0) - (site.loadTimeMs > 2500 ? 10 : 0)
    )
  );
  const hierarchy = Math.max(
    32,
    Math.min(
      88,
      74 -
        (isWordy ? 16 : 0) -
        (site.h1s.length > 1 ? 10 : 0) -
        (site.hasViewportMeta ? 0 : 15)
    )
  );
  const ctaPunch = Math.max(
    25,
    Math.min(84, 70 - (hasWeakCta ? 22 : 0) - (site.ctas.length > 6 ? 8 : 0))
  );
  const overallScore = Math.round((clarity + trust + hierarchy + ctaPunch) / 4);

  const afterHeadline = `Ship faster with ${site.domain} — built for teams who hate friction`;
  const afterSubhead = `Stop guessing what works. ${site.domain} gives your visitors one clear reason to act in under 5 seconds.`;
  const afterCta =
    personaId === "holiday_shopper"
      ? "Claim Holiday Offer →"
      : "Try Free in 30 Seconds →";

  const verdictByPersona: Record<PersonaId, string> = {
    yc_partner: `"${currentH1.slice(0, 52)}" sounds like a pitch deck slide, not something a user buys today.`,
    genz_scroller: `Opened ${site.domain}, read "${currentH1.slice(0, 42)}", and my thumb already hit Cmd+W.`,
    cro_copywriter: `Your headline "${currentH1.slice(0, 45)}" buries the outcome—and "${currentCta}" doesn't earn the click.`,
    holiday_shopper: `I came to ${site.domain} ready to check out, not decode ${site.wordCount} words of mystery copy.`,
  };

  return {
    overallScore,
    subScores: { clarity, trust, hierarchy, ctaPunch },
    oneLineVerdict: verdictByPersona[personaId],
    badgeTitle: hasWeakCta
      ? "Mystery CTA Architect"
      : isWordy
      ? "Wall-of-Text Enthusiast"
      : `${persona.shortName} Survivor`,
    critiques: [
      {
        area: "Hero Headline",
        severity: hasWeakH1 ? "critical" : "warning",
        roast: `Right now ${site.domain} leads with "${currentH1}". A first-time visitor scanning for 3 seconds still has to guess the concrete outcome or who this is built for.`,
        fix: "Lead with the specific customer outcome in <=10 words, and move clever branding or generic taglines out of the H1.",
      },
      {
        area: "Primary CTA",
        severity: hasWeakCta ? "critical" : "warning",
        roast: site.ctas.length
          ? `Detected ${site.ctas.length} button/CTA labels starting with "${currentCta}". Passive or competing CTAs bleed momentum right before conversion.`
          : `Zero obvious high-contrast action buttons were detected in the markup. Visitors don't hunt for the next step—they bounce.`,
        fix: "Use one dominant high-contrast primary CTA above the fold with verb + payoff copy (e.g., 'Generate Free Audit ->').",
      },
      {
        area: "Content Density & Structure",
        severity: isWordy || hasThinCopy ? "warning" : "nit",
        roast: `Page scans at ${site.wordCount} words across ${site.linkCount} links (${site.h1s.length} H1, ${site.h2s.length} H2 tags). ${
          isWordy
            ? "That's a lot of reading before proving value."
            : hasThinCopy
            ? "Too sparse to overcome buyer skepticism."
            : "Heading hierarchy can work harder to tell a skimmable story."
        }`,
        fix: "Structure the first 3 sections as: 1) Outcome + Proof, 2) Before/After visual, 3) Social proof + single CTA.",
      },
      {
        area: "Technical & Trust Hygiene",
        severity:
          !site.hasViewportMeta || site.missingAltCount > 0 ? "warning" : "nit",
        roast: `Fetched in ${site.loadTimeMs}ms with ${site.imageCount} images (${site.missingAltCount} missing alt text) and viewport meta=${site.hasViewportMeta}. Small hygiene gaps chip away at credibility.`,
        fix: "Add descriptive alt attributes, tighten meta description to 140-155 chars, and place real user logos or metrics directly below the hero.",
      },
    ],
    heroRewrite: {
      beforeHeadline: currentH1,
      afterHeadline,
      beforeSubhead: currentSub,
      afterSubhead,
      beforeCta: currentCta,
      afterCta,
      rationale:
        "Pairs a concrete outcome-first headline with a single zero-friction CTA so cold traffic from X or WhatsApp immediately gets it.",
    },
    quickFixes: [
      {
        title: "Drop-in High-Converting Hero Section",
        impact: "+Clarity & Above-the-Fold Clicks",
        language: "html",
        codeSnippet: `<section class="mx-auto max-w-4xl px-6 py-20 text-center">
  <span class="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
    Trusted by early adopters • Instant setup
  </span>
  <h1 class="mt-5 text-4xl font-bold tracking-tight text-white sm:text-6xl">
    ${afterHeadline}
  </h1>
  <p class="mx-auto mt-5 max-w-2xl text-lg text-zinc-300">
    ${afterSubhead}
  </p>
  <div class="mt-8 flex flex-wrap items-center justify-center gap-4">
    <a href="#start" class="rounded-xl bg-cyan-400 px-6 py-3.5 text-sm font-semibold text-zinc-950 shadow-lg hover:bg-cyan-300">
      ${afterCta}
    </a>
    <a href="#demo" class="rounded-xl border border-zinc-700 px-6 py-3.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-800">
      See Live Example
    </a>
  </div>
</section>`,
      },
      {
        title: "Social Proof Strip Directly Below Fold",
        impact: "+Trust & Reduced Bounce",
        language: "html",
        codeSnippet: `<div class="mx-auto max-w-3xl rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 text-center">
  <p class="text-xs font-medium uppercase tracking-widest text-zinc-400">
    Real results from real users this week
  </p>
  <p class="mt-2 text-sm text-zinc-200">
    "Switched our hero copy with ${site.domain} and doubled signups in 48 hours." — Early Customer
  </p>
</div>`,
      },
    ],
  };
}

export async function generateRoastWithAI(
  site: ScrapedSite,
  personaId: PersonaId,
  overrideApiKey?: string
): Promise<{
  payload: AiRoastPayload;
  modelUsed: string;
  isDemoFallback: boolean;
}> {
  const apiKey = overrideApiKey?.trim() || process.env.GROQ_API_KEY?.trim();
  const anyProviders = await buildProviderCandidates({
    overrideGroqKey: overrideApiKey?.trim(),
  });
  if (!apiKey && anyProviders.length === 0) {
    return {
      payload: buildDomGroundedFallbackRoast(site, personaId),
      modelUsed: "dom-heuristic-fallback",
      isDemoFallback: true,
    };
  }

  const prompt = buildRoastPrompt(site, personaId);

  if (apiKey && site.screenshotDataUrl) {
    const { visionModels } = await getAvailableGroqModels(apiKey);
    const preferredVision =
      process.env.GROQ_VISION_MODEL?.trim() || visionModels[0];
    if (preferredVision) {
      try {
        const payload = await callGroqChat(
          apiKey,
          preferredVision,
          prompt,
          site.screenshotDataUrl
        );
        return {
          payload,
          modelUsed: `groq:${preferredVision}`,
          isDemoFallback: false,
        };
      } catch (visionErr) {
        console.warn(
          "Groq vision model failed, auto-routing text models:",
          visionErr
        );
      }
    }
  }

  try {
    const routed = await completeAutoRouted({
      jsonMode: true,
      temperature: 0.4,
      maxTokens: 1600,
      overrideKeys: { groq: overrideApiKey?.trim() },
      messages: [
        {
          role: "system",
          content:
            "You output strict valid JSON only. Quote real issues from the target website.",
        },
        { role: "user", content: prompt },
      ],
    });
    const cleanedJson = routed.content
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    return {
      payload: JSON.parse(cleanedJson) as AiRoastPayload,
      modelUsed: routed.modelUsed,
      isDemoFallback: false,
    };
  } catch (err) {
    console.warn("All AI providers failed for roast, falling back:", err);
  }

  return {
    payload: buildDomGroundedFallbackRoast(site, personaId),
    modelUsed: "dom-heuristic-fallback",
    isDemoFallback: true,
  };
}
