import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { z } from "zod";
import { generateRoastWithAI } from "@/lib/ai-roaster";
import { scrapeTargetSite } from "@/lib/scraper";
import { saveRoast } from "@/lib/storage";
import { PersonaIdSchema, type RoastRecord } from "@/lib/types";
import { domainSlugPrefix, scoreToGrade } from "@/lib/utils";

const RoastRequestSchema = z.object({
  url: z.string().min(1, "Enter a URL to roast.").max(500),
  persona: PersonaIdSchema.default("yc_partner"),
});

// Lightweight in-memory rate limit: 15 roasts per 10 min per IP
const ipBucket = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipBucket.get(ip);
  if (!entry || now > entry.resetAt) {
    ipBucket.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) {
    return false;
  }
  entry.count += 1;
  return true;
}

export async function POST(request: Request) {
  try {
    const forwardedFor = request.headers.get("x-forwarded-for");
    const clientIp = forwardedFor?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(clientIp)) {
      return NextResponse.json(
        { error: "Rate limit reached. Cool down the core for a few minutes." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = RoastRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request payload." },
        { status: 400 }
      );
    }

    const { url, persona } = parsed.data;
    const overrideKey = request.headers.get("x-groq-api-key") || undefined;

    const scraped = await scrapeTargetSite(url);
    const { payload, modelUsed, isDemoFallback } = await generateRoastWithAI(
      scraped,
      persona,
      overrideKey
    );

    const slug = `${domainSlugPrefix(scraped.domain) || "site"}-${nanoid(5).toLowerCase()}`;
    const { bodyExcerpt: _excerpt, screenshotDataUrl, ...scrapedMeta } = scraped;

    const record: RoastRecord = {
      slug,
      url: scraped.finalUrl,
      domain: scraped.domain,
      persona,
      overallScore: Math.round(payload.overallScore),
      grade: scoreToGrade(payload.overallScore),
      subScores: {
        clarity: Math.round(payload.subScores.clarity),
        trust: Math.round(payload.subScores.trust),
        hierarchy: Math.round(payload.subScores.hierarchy),
        ctaPunch: Math.round(payload.subScores.ctaPunch),
      },
      oneLineVerdict: payload.oneLineVerdict,
      badgeTitle: payload.badgeTitle,
      critiques: payload.critiques,
      heroRewrite: payload.heroRewrite,
      quickFixes: payload.quickFixes,
      scraped: scrapedMeta,
      screenshotDataUrl,
      modelUsed,
      isDemoFallback,
      createdAt: new Date().toISOString(),
      views: 1,
    };

    await saveRoast(record);

    return NextResponse.json({ slug: record.slug, roast: record }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to roast that URL.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
