import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "./db/mongodb";
import type { RoastRecord, RoastSummary } from "./types";

const DATA_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data", "roasts")
    : path.join(process.cwd(), ".rias-data", "roasts");

const SEED_ROASTS: RoastRecord[] = [
  {
    slug: "demo-nexusflow-yc",
    url: "https://nexusflow.example",
    domain: "nexusflow.example",
    persona: "yc_partner",
    overallScore: 54,
    grade: "D",
    subScores: { clarity: 42, trust: 58, hierarchy: 64, ctaPunch: 52 },
    oneLineVerdict:
      "\"AI-Powered Workflow Synergy\" tells me 0% about what breaks if I don't buy this today.",
    badgeTitle: "Buzzword Bingo Champion",
    critiques: [
      {
        area: "Hero Headline",
        severity: "critical",
        roast:
          "Leading with 'Revolutionizing Next-Gen Enterprise Synergy' could describe a toaster, a CRM, or a crypto scam. A busy founder bounces in 2.5 seconds.",
        fix: "State the concrete user and time-saved in 8 words: 'Automate SaaS invoice reconciliation in 90 seconds.'",
      },
      {
        area: "Primary CTA",
        severity: "critical",
        roast:
          "'Request Demo' + 'Learn More' side by side creates double friction with zero instant gratification.",
        fix: "Replace with one high-contrast 'Run Free 1-Click Check →' button that shows value before asking for a work email.",
      },
      {
        area: "Trust Signals",
        severity: "warning",
        roast:
          "Grayscale placeholder logos and '100+ happy teams' with zero names or metrics scream template site.",
        fix: "Add 1 specific customer quote with a real face, role, and measurable outcome directly under the fold.",
      },
      {
        area: "Visual Hierarchy",
        severity: "nit",
        roast:
          "Four competing gradient badges in the hero steal attention away from the single action button.",
        fix: "Cut decorative pills by 75% and leave whitespace around the primary CTA.",
      },
    ],
    heroRewrite: {
      beforeHeadline: "Revolutionizing Next-Gen AI Workflow Synergy",
      afterHeadline: "Cut SaaS finance close from 4 days to 20 minutes",
      beforeSubhead:
        "Leverage autonomous enterprise intelligence to streamline cross-functional operational excellence at scale.",
      afterSubhead:
        "Connect Stripe and Razorpay in 2 clicks. Spot mismatched invoices and export GST-ready books before your coffee cools.",
      beforeCta: "Request Enterprise Demo",
      afterCta: "Audit My Last Month Free →",
      rationale:
        "Replaces hollow enterprise adjectives with specific tools (Stripe/Razorpay), concrete time savings, and a zero-risk try-it CTA.",
    },
    quickFixes: [
      {
        title: "Outcome-First Hero Replacement",
        impact: "+2.4x Clarity & Demo Clicks",
        language: "html",
        codeSnippet: `<section class="mx-auto max-w-4xl px-6 py-20 text-center">
  <h1 class="text-4xl font-bold tracking-tight text-white sm:text-6xl">
    Cut SaaS finance close from 4 days to 20 minutes
  </h1>
  <p class="mx-auto mt-4 max-w-2xl text-lg text-zinc-300">
    Connect Stripe & Razorpay in 2 clicks. Spot mismatched invoices automatically.
  </p>
  <a href="/audit" class="mt-8 inline-block rounded-xl bg-orange-500 px-6 py-3.5 font-semibold text-white">
    Audit My Last Month Free →
  </a>
</section>`,
      },
    ],
    scraped: {
      url: "https://nexusflow.example",
      finalUrl: "https://nexusflow.example",
      domain: "nexusflow.example",
      title: "NexusFlow — AI Workflow Synergy",
      description: "Next-gen autonomous operational intelligence.",
      h1s: ["Revolutionizing Next-Gen AI Workflow Synergy"],
      h2s: ["Seamless Integration", "Enterprise Grade"],
      ctas: ["Request Enterprise Demo", "Learn More"],
      wordCount: 640,
      linkCount: 18,
      imageCount: 6,
      missingAltCount: 3,
      hasViewportMeta: true,
      loadTimeMs: 420,
      screenshotSource: "none",
    },
    modelUsed: "showcase-seed",
    isDemoFallback: false,
    createdAt: new Date(Date.now() - 1000 * 60 * 48).toISOString(),
    views: 128,
  },
  {
    slug: "demo-thirdwave-roast-holiday",
    url: "https://indiranagar-beans.example",
    domain: "indiranagar-beans.example",
    persona: "holiday_shopper",
    overallScore: 68,
    grade: "C",
    subScores: { clarity: 74, trust: 72, hierarchy: 61, ctaPunch: 65 },
    oneLineVerdict:
      "Gorgeous coffee photos, zero gift-box price until click #4—Santa moved on.",
    badgeTitle: "Hidden Checkout Bandit",
    critiques: [
      {
        area: "Holiday Offer Visibility",
        severity: "critical",
        roast:
          "Your Christmas sampler is buried in a dropdown menu under 'Seasonal'. Impatient December buyers won't hunt for it.",
        fix: "Pin a 1-line holiday gift box banner with flat pricing and Bengaluru same-day delivery cutoff above the fold.",
      },
      {
        area: "Mobile Fold",
        severity: "warning",
        roast:
          "Giant 900px lifestyle banner pushes the actual 'Shop Roasts' button completely off mobile screens.",
        fix: "Cap hero image height at 60vh on mobile and float the primary 'Order Gift Box' CTA inside the first viewport.",
      },
      {
        area: "Checkout Friction",
        severity: "warning",
        roast:
          "Forcing account creation before seeing shipping fees kills impulse gift orders.",
        fix: "Enable 1-tap guest UPI / WhatsApp order confirmation with upfront shipping transparency.",
      },
    ],
    heroRewrite: {
      beforeHeadline: "Crafted Small-Batch Single Origin Coffee",
      afterHeadline: "Bengaluru's Freshly Roasted Christmas Gift Box — ₹799",
      beforeSubhead:
        "Explore our curated estate harvests roasted weekly in Indiranagar.",
      afterSubhead:
        "3 Chikmagalur micro-lots roasted to order. Delivered across Bengaluru in 24 hours—no account needed.",
      beforeCta: "Explore Estates",
      afterCta: "Send a Gift Box Now →",
      rationale:
        "Anchors the exact price, local origin story, and 24-hour delivery guarantee right in the first 3 seconds.",
    },
    quickFixes: [
      {
        title: "Holiday Same-Day Delivery Banner",
        impact: "+Immediate Gift Conversions",
        language: "html",
        codeSnippet: `<div class="bg-emerald-600 px-4 py-2 text-center text-xs font-semibold text-white">
  🎄 Christmas Gift Boxes: Order before 2 PM IST for same-day Bengaluru delivery • Free UPI Checkout
</div>`,
      },
    ],
    scraped: {
      url: "https://indiranagar-beans.example",
      finalUrl: "https://indiranagar-beans.example",
      domain: "indiranagar-beans.example",
      title: "Indiranagar Beans — Specialty Roastery",
      description: "Small-batch single origin coffee from Chikmagalur.",
      h1s: ["Crafted Small-Batch Single Origin Coffee"],
      h2s: ["Our Story", "Brew Guides"],
      ctas: ["Explore Estates", "Sign In"],
      wordCount: 410,
      linkCount: 14,
      imageCount: 9,
      missingAltCount: 2,
      hasViewportMeta: true,
      loadTimeMs: 530,
      screenshotSource: "none",
    },
    modelUsed: "showcase-seed",
    isDemoFallback: false,
    createdAt: new Date(Date.now() - 1000 * 60 * 110).toISOString(),
    views: 94,
  },
  {
    slug: "demo-shipfast-dev-cro",
    url: "https://devpulse.example",
    domain: "devpulse.example",
    persona: "cro_copywriter",
    overallScore: 84,
    grade: "A",
    subScores: { clarity: 88, trust: 82, hierarchy: 86, ctaPunch: 80 },
    oneLineVerdict:
      "Clean dev aesthetic and sharp H1—just fix that sleepy 'Get Started' button.",
    badgeTitle: "Almost-Viral Indie Kit",
    critiques: [
      {
        area: "CTA Specificity",
        severity: "warning",
        roast:
          "'Get Started' is the beige wallpaper of SaaS buttons. Tell developers what happens when they click.",
        fix: "Change to 'Paste GitHub Repo →' or 'Run Free 10s Scan →' to eliminate signup anxiety.",
      },
      {
        area: "Above-the-Fold Proof",
        severity: "nit",
        roast:
          "Good interactive code preview, but adding 'Used by 1,200+ devs this month' right beside the CTA will lift clicks immediately.",
        fix: "Add a subtle live counter or avatar stack beside the hero button.",
      },
      {
        area: "Pricing Anchor",
        severity: "nit",
        roast:
          "Free tier limits aren't clear until scrolling down 3 sections.",
        fix: "Add 'No credit card • Free tier included' in 12px muted text right under the primary button.",
      },
    ],
    heroRewrite: {
      beforeHeadline: "Catch flaky CI builds before your team merges",
      afterHeadline: "Spot flaky CI tests before they block Friday deploys",
      beforeSubhead:
        "DevPulse monitors GitHub Actions and surfaces root causes automatically.",
      afterSubhead:
        "Connect any GitHub repo in 15 seconds. Pinpoints flaky tests, PR bottlenecks, and slow runners with zero YAML edits.",
      beforeCta: "Get Started",
      afterCta: "Scan a Repo Free →",
      rationale:
        "Keeps the strong existing clarity while adding zero-YAML reassurance and a concrete action button.",
    },
    quickFixes: [
      {
        title: "Friction-Killer Microcopy Under CTA",
        impact: "+12-18% Trial Click-Through",
        language: "html",
        codeSnippet: `<div class="mt-6 flex flex-col items-center gap-2">
  <a href="/scan" class="rounded-xl bg-emerald-500 px-6 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400">
    Scan a Repo Free →
  </a>
  <span class="text-xs text-zinc-400">No credit card • Works with public & private repos in 15s</span>
</div>`,
      },
    ],
    scraped: {
      url: "https://devpulse.example",
      finalUrl: "https://devpulse.example",
      domain: "devpulse.example",
      title: "DevPulse — CI Diagnostics for GitHub",
      description: "Catch flaky CI builds automatically.",
      h1s: ["Catch flaky CI builds before your team merges"],
      h2s: ["Zero Config", "Built for GitHub Actions"],
      ctas: ["Get Started", "Docs"],
      wordCount: 520,
      linkCount: 11,
      imageCount: 4,
      missingAltCount: 0,
      hasViewportMeta: true,
      loadTimeMs: 280,
      screenshotSource: "none",
    },
    modelUsed: "showcase-seed",
    isDemoFallback: false,
    createdAt: new Date(Date.now() - 1000 * 60 * 195).toISOString(),
    views: 215,
  },
];

function getUpstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url && token) return { url, token };
  return null;
}

async function upstashCommand<T>(command: unknown[]): Promise<T | null> {
  const cfg = getUpstashConfig();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: T };
  return data.result ?? null;
}

async function ensureDir(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
}

export async function saveRoast(record: RoastRecord): Promise<void> {
  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection<RoastRecord>("roasts")
        .updateOne({ slug: record.slug }, { $set: record }, { upsert: true });
    }
  } catch (err) {
    console.warn("Mongo saveRoast fallback:", err);
  }

  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(["SET", `rias:roast:${record.slug}`, JSON.stringify(record)]);
    await upstashCommand(["LPUSH", "rias:recent", record.slug]);
    await upstashCommand(["LTRIM", "rias:recent", "0", "39"]);
    return;
  }

  await ensureDir();
  const filePath = path.join(DATA_DIR, `${record.slug}.json`);
  await writeFile(filePath, JSON.stringify(record, null, 2), "utf8");
}

export async function getRoastBySlug(
  slug: string,
  incrementView = false
): Promise<RoastRecord | null> {
  const safeSlug = slug.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeSlug) return null;

  const seed = SEED_ROASTS.find((item) => item.slug === safeSlug);

  try {
    const db = await getMongoDb();
    if (db) {
      const col = db.collection<RoastRecord>("roasts");
      const doc = await col.findOne(
        { slug: safeSlug },
        { projection: { _id: 0 } }
      );
      if (doc) {
        if (incrementView) {
          doc.views = (doc.views || 0) + 1;
          await col.updateOne({ slug: safeSlug }, { $inc: { views: 1 } });
        }
        return doc;
      }
    }
  } catch (err) {
    console.warn("Mongo getRoastBySlug fallback:", err);
  }

  const upstash = getUpstashConfig();
  if (upstash) {
    const raw = await upstashCommand<string>(["GET", `rias:roast:${safeSlug}`]);
    if (raw) {
      const parsed = JSON.parse(raw) as RoastRecord;
      if (incrementView) {
        parsed.views = (parsed.views || 0) + 1;
        await upstashCommand(["SET", `rias:roast:${safeSlug}`, JSON.stringify(parsed)]);
      }
      return parsed;
    }
    return seed ?? null;
  }

  try {
    const filePath = path.join(DATA_DIR, `${safeSlug}.json`);
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as RoastRecord;
    if (incrementView) {
      parsed.views = (parsed.views || 0) + 1;
      await writeFile(filePath, JSON.stringify(parsed, null, 2), "utf8");
    }
    return parsed;
  } catch {
    return seed ?? null;
  }
}

export async function listRecentRoasts(limit = 9): Promise<RoastSummary[]> {
  const records: RoastRecord[] = [];
  const upstash = getUpstashConfig();

  try {
    const db = await getMongoDb();
    if (db) {
      const docs = await db
        .collection<RoastRecord>("roasts")
        .find({}, { projection: { _id: 0, screenshotDataUrl: 0 } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      for (const doc of docs) records.push(doc);
    }
  } catch (err) {
    console.warn("Mongo listRecentRoasts fallback:", err);
  }

  if (records.length === 0 && upstash) {
    const slugs =
      (await upstashCommand<string[]>(["LRANGE", "rias:recent", "0", String(limit - 1)])) ||
      [];
    for (const slug of slugs) {
      const item = await getRoastBySlug(slug, false);
      if (item) records.push(item);
    }
  } else if (records.length === 0) {
    try {
      await ensureDir();
      const files = await readdir(DATA_DIR);
      const jsonFiles = files.filter((f) => f.endsWith(".json"));
      const loaded = await Promise.all(
        jsonFiles.map(async (file) => {
          try {
            const raw = await readFile(path.join(DATA_DIR, file), "utf8");
            return JSON.parse(raw) as RoastRecord;
          } catch {
            return null;
          }
        })
      );
      for (const item of loaded) {
        if (item) records.push(item);
      }
    } catch {
      // Ignore empty dir
    }
  }

  const seen = new Set(records.map((r) => r.slug));
  for (const seed of SEED_ROASTS) {
    if (!seen.has(seed.slug)) records.push(seed);
  }

  return records
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
    .slice(0, limit)
    .map((r) => ({
      slug: r.slug,
      url: r.url,
      domain: r.domain,
      persona: r.persona,
      overallScore: r.overallScore,
      grade: r.grade,
      oneLineVerdict: r.oneLineVerdict,
      badgeTitle: r.badgeTitle,
      createdAt: r.createdAt,
      views: r.views,
    }));
}
