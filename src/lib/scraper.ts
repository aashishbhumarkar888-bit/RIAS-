import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import * as cheerio from "cheerio";
import type { ScrapedSite } from "./types";
import { normalizeTargetUrl } from "./utils";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter((p): p is string => Boolean(p));

function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip === "::" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) {
    return true;
  }
  const normalized = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const parts = normalized.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

async function assertSafePublicUrl(url: URL): Promise<void> {
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames cannot be roasted.");
  }

  if (isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error("Private IP addresses cannot be roasted.");
    }
    return;
  }

  try {
    const resolved = await lookup(host, { all: true });
    if (!resolved.length || resolved.some((entry) => isPrivateIp(entry.address))) {
      throw new Error("Target host resolves to a restricted network address.");
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("restricted")) {
      throw err;
    }
    throw new Error(`Could not resolve domain "${host}". Check the URL and try again.`);
  }
}

function cleanText(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function findLocalBrowserPath(): string | undefined {
  return CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
}

async function capturePlaywrightScreenshot(
  targetUrl: string
): Promise<string | undefined> {
  const browserlessUrl = process.env.BROWSERLESS_WS_URL;
  const executablePath = findLocalBrowserPath();

  if (!browserlessUrl && !executablePath) {
    return undefined;
  }

  try {
    const { chromium } = await import("playwright-core");
    const browser = browserlessUrl
      ? await chromium.connectOverCDP(browserlessUrl, { timeout: 8000 })
      : await chromium.launch({
          executablePath,
          headless: true,
          args: [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
          ],
        });

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 1,
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      });
      const page = await context.newPage();
      await page.goto(targetUrl, {
        waitUntil: "domcontentloaded",
        timeout: 10000,
      });
      await page.waitForTimeout(1100);
      const buffer = await page.screenshot({
        type: "jpeg",
        quality: 76,
        fullPage: false,
      });
      await context.close();
      return `data:image/jpeg;base64,${buffer.toString("base64")}`;
    } finally {
      await browser.close();
    }
  } catch {
    return undefined;
  }
}

async function captureMicrolinkScreenshot(
  targetUrl: string
): Promise<string | undefined> {
  try {
    const endpoint = new URL("https://api.microlink.io/");
    endpoint.searchParams.set("url", targetUrl);
    endpoint.searchParams.set("screenshot", "true");
    endpoint.searchParams.set("meta", "false");
    endpoint.searchParams.set("viewport.width", "1280");
    endpoint.searchParams.set("viewport.height", "800");

    const res = await fetch(endpoint.toString(), {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return undefined;
    const json = (await res.json()) as {
      data?: { screenshot?: { url?: string } };
    };
    const shotUrl = json?.data?.screenshot?.url;
    if (!shotUrl) return undefined;

    const imgRes = await fetch(shotUrl, { signal: AbortSignal.timeout(6000) });
    if (!imgRes.ok) return undefined;
    const contentType = imgRes.headers.get("content-type") || "image/png";
    const buf = Buffer.from(await imgRes.arrayBuffer());
    return `data:${contentType};base64,${buf.toString("base64")}`;
  } catch {
    return undefined;
  }
}

export async function scrapeTargetSite(rawUrl: string): Promise<ScrapedSite> {
  const parsedUrl = normalizeTargetUrl(rawUrl);
  await assertSafePublicUrl(parsedUrl);

  const startedAt = Date.now();
  const response = await fetch(parsedUrl.toString(), {
    redirect: "follow",
    signal: AbortSignal.timeout(12000),
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; RIASBot/1.0; +https://rias.dev)",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
  });

  if (!response.ok) {
    throw new Error(
      `Target site returned HTTP ${response.status}. Make sure the page is publicly accessible.`
    );
  }

  const finalUrlObj = new URL(response.url || parsedUrl.toString());
  await assertSafePublicUrl(finalUrlObj);

  const loadTimeMs = Date.now() - startedAt;
  const html = await response.text();
  const $ = cheerio.load(html);

  const title = cleanText($("title").first().text()) || finalUrlObj.hostname;
  const description =
    cleanText(
      $('meta[name="description"]').attr("content") ||
        $('meta[property="og:description"]').attr("content") ||
        ""
    ) || "";
  const hasViewportMeta = Boolean($('meta[name="viewport"]').attr("content"));

  const h1s = $("h1")
    .map((_, el) => cleanText($(el).text()))
    .get()
    .filter(Boolean)
    .slice(0, 4);

  const h2s = $("h2")
    .map((_, el) => cleanText($(el).text()))
    .get()
    .filter(Boolean)
    .slice(0, 8);

  const ctaSet = new Set<string>();
  $("button, a, input[type='submit']").each((_, el) => {
    const tag = el.tagName?.toLowerCase();
    const cls = ($(el).attr("class") || "").toLowerCase();
    const href = ($(el).attr("href") || "").toLowerCase();
    const role = ($(el).attr("role") || "").toLowerCase();
    const text = cleanText(
      tag === "input" ? $(el).attr("value") || "" : $(el).text()
    );
    if (!text || text.length > 48) return;
    if (
      tag === "button" ||
      tag === "input" ||
      role === "button" ||
      cls.includes("btn") ||
      cls.includes("button") ||
      cls.includes("cta") ||
      href.includes("signup") ||
      href.includes("sign-up") ||
      href.includes("register") ||
      href.includes("demo") ||
      href.includes("start") ||
      href.includes("pricing") ||
      href.includes("buy")
    ) {
      ctaSet.add(text);
    }
  });
  const ctas = Array.from(ctaSet).slice(0, 10);

  const linkCount = $("a").length;
  const images = $("img");
  const imageCount = images.length;
  let missingAltCount = 0;
  images.each((_, el) => {
    const alt = $(el).attr("alt");
    if (!alt || !alt.trim()) missingAltCount += 1;
  });

  $("script, style, noscript, svg, template").remove();
  const bodyText = cleanText($("body").text());
  const words = bodyText ? bodyText.split(/\s+/) : [];
  const wordCount = words.length;
  const bodyExcerpt = bodyText.slice(0, 3200);

  let screenshotDataUrl = await capturePlaywrightScreenshot(finalUrlObj.toString());
  let screenshotSource: ScrapedSite["screenshotSource"] = screenshotDataUrl
    ? "playwright"
    : "none";

  if (!screenshotDataUrl) {
    screenshotDataUrl = await captureMicrolinkScreenshot(finalUrlObj.toString());
    if (screenshotDataUrl) {
      screenshotSource = "microlink";
    }
  }

  return {
    url: parsedUrl.toString(),
    finalUrl: finalUrlObj.toString(),
    domain: finalUrlObj.hostname.replace(/^www\./i, ""),
    title,
    description,
    h1s,
    h2s,
    ctas,
    bodyExcerpt,
    wordCount,
    linkCount,
    imageCount,
    missingAltCount,
    hasViewportMeta,
    loadTimeMs,
    screenshotDataUrl,
    screenshotSource,
  };
}
