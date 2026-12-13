import type { Page } from "playwright-core";
import { observePage, type PageObservation } from "./browser-operator";
import {
  ensureChromeCdp,
  listChromeTabs,
  openChromeTab,
  switchChromeTab,
} from "./chrome-cdp";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function inlineMarkdownToHtml(line: string): string {
  let html = escapeHtml(line);
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  return html;
}

export function markdownToRichHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let inList = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inList) {
        blocks.push("</ul>");
        inList = false;
      }
      blocks.push("<p><br/></p>");
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        blocks.push("<ul>");
        inList = true;
      }
      blocks.push(`<li>${inlineMarkdownToHtml(line.replace(/^[-*]\s+/, ""))}</li>`);
      continue;
    }

    if (inList) {
      blocks.push("</ul>");
      inList = false;
    }

    if (line.startsWith("### ")) {
      blocks.push(`<h3>${inlineMarkdownToHtml(line.slice(4))}</h3>`);
    } else if (line.startsWith("## ")) {
      blocks.push(`<h2>${inlineMarkdownToHtml(line.slice(3))}</h2>`);
    } else if (line.startsWith("# ")) {
      blocks.push(`<h1>${inlineMarkdownToHtml(line.slice(2))}</h1>`);
    } else {
      blocks.push(`<p>${inlineMarkdownToHtml(line)}</p>`);
    }
  }

  if (inList) blocks.push("</ul>");
  return blocks.join("\n");
}

async function waitForGoogleDocsEditor(
  page: Page,
  onStatus?: (msg: string) => void
): Promise<{ ready: boolean; needsLogin: boolean }> {
  await page.waitForTimeout(1800);
  const url = page.url().toLowerCase();

  if (
    url.includes("accounts.google.com") ||
    (await page
      .locator('input[type="email"], #identifierId, a:has-text("Sign in")')
      .count()
      .catch(() => 0)) > 0
  ) {
    await page.bringToFront().catch(() => {});
    onStatus?.(
      "Please sign into your Google account once in the open Chrome window—I'll continue automatically as soon as Docs loads"
    );

    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      await page.waitForTimeout(1500);
      const curr = page.url().toLowerCase();
      const hasEditor =
        curr.includes("docs.google.com/document/d/") &&
        ((await page
          .locator(".docs-title-input, .kix-appview-editor")
          .count()
          .catch(() => 0)) > 0);
      if (hasEditor) {
        return { ready: true, needsLogin: true };
      }
    }
    return { ready: false, needsLogin: true };
  }

  for (let i = 0; i < 20; i++) {
    const hasEditor =
      (await page
        .locator(".docs-title-input, .kix-appview-editor, .kix-canvas-tile-content")
        .count()
        .catch(() => 0)) > 0;
    if (hasEditor && page.url().includes("docs.google.com/document/")) {
      return { ready: true, needsLogin: false };
    }
    await page.waitForTimeout(500);
  }

  return { ready: false, needsLogin: false };
}

async function pasteRichContentIntoDocs(
  page: Page,
  markdownContent: string
): Promise<"clipboard_html" | "keyboard_insert"> {
  const richHtml = markdownToRichHtml(markdownContent);

  // Focus Google Docs canvas surface cleanly
  const canvas = page
    .locator(".kix-appview-editor, .kix-canvas-tile-content, .kix-page-paginated")
    .first();
  if ((await canvas.count()) > 0) {
    await canvas.click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
  }

  // Attempt rich HTML clipboard write + Ctrl+V
  const copied = await page
    .evaluate(
      async ({ html, plain }: { html: string; plain: string }) => {
        try {
          if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
            const item = new ClipboardItem({
              "text/html": new Blob([html], { type: "text/html" }),
              "text/plain": new Blob([plain], { type: "text/plain" }),
            });
            await navigator.clipboard.write([item]);
            return true;
          }
        } catch {
          // Fallback below
        }
        return false;
      },
      { html: richHtml, plain: markdownContent }
    )
    .catch(() => false);

  if (copied) {
    await page.keyboard.press("Control+V").catch(() => {});
    await page.waitForTimeout(800);
    return "clipboard_html";
  }

  // Reliable fallback: direct keyboard insertion preserves full multi-line text in Google Docs
  await page.keyboard.insertText(markdownContent);
  await page.waitForTimeout(600);
  return "keyboard_insert";
}

export async function createGoogleDoc(
  title: string,
  content: string,
  openVisible = true,
  onStatus?: (msg: string) => void
): Promise<{
  ok: boolean;
  requiresGoogleLogin?: boolean;
  docUrl?: string;
  title: string;
  method?: string;
  message: string;
}> {
  await ensureChromeCdp({ focus: openVisible });
  onStatus?.("Opening https://docs.new in Chrome...");
  const page = await openChromeTab("https://docs.new");

  const check = await waitForGoogleDocsEditor(page, onStatus);
  if (!check.ready) {
    return {
      ok: false,
      requiresGoogleLogin: check.needsLogin,
      docUrl: page.url(),
      title,
      message: check.needsLogin
        ? "Please sign into your Google account once in the open Chrome window—I'll continue automatically as soon as Docs loads."
        : `Google Docs editor did not finish loading at ${page.url()}. Check Chrome tab.`,
    };
  }

  onStatus?.(`Setting Google Doc title: "${title}"...`);
  const titleInput = page.locator(".docs-title-input").first();
  if ((await titleInput.count()) > 0) {
    await titleInput.click().catch(() => {});
    await page.waitForTimeout(200);
    await page.keyboard.press("Control+A").catch(() => {});
    await titleInput.fill(title).catch(async () => {
      await page.keyboard.insertText(title);
    });
    await page.keyboard.press("Enter").catch(() => {});
    await page.waitForTimeout(500);
  }

  onStatus?.("Writing formatted content into Google Docs canvas...");
  const method = await pasteRichContentIntoDocs(page, content);
  await page.waitForTimeout(1200);

  return {
    ok: true,
    docUrl: page.url(),
    title,
    method,
    message: `Created Google Doc "${title}" live in Chrome (${page.url()}).`,
  };
}

export async function editActiveGoogleDoc(
  text: string,
  mode: "append" | "replace_all" = "append",
  onStatus?: (msg: string) => void
): Promise<{
  ok: boolean;
  docUrl?: string;
  mode: string;
  message: string;
}> {
  const tabs = await listChromeTabs();
  const activeOrDocTab =
    tabs.find((t) => t.active && t.url.includes("docs.google.com/document/")) ||
    tabs.find((t) => t.url.includes("docs.google.com/document/"));

  if (!activeOrDocTab) {
    return {
      ok: false,
      mode,
      message:
        "No open Google Doc tab found in Chrome. Call create_google_doc or open a Google Doc first.",
    };
  }

  await switchChromeTab(activeOrDocTab.index);
  const { page } = await ensureChromeCdp({ focus: true });

  const canvas = page
    .locator(".kix-appview-editor, .kix-canvas-tile-content")
    .first();
  if ((await canvas.count()) > 0) {
    await canvas.click({ force: true }).catch(() => {});
    await page.waitForTimeout(250);
  }

  if (mode === "replace_all") {
    onStatus?.("Selecting existing Google Doc content to replace...");
    await page.keyboard.press("Control+A").catch(() => {});
    await page.keyboard.press("Backspace").catch(() => {});
  } else {
    onStatus?.("Moving cursor to end of Google Doc to append...");
    await page.keyboard.press("Control+End").catch(() => {});
    await page.keyboard.press("Enter").catch(() => {});
  }

  const method = await pasteRichContentIntoDocs(page, text);
  await page.waitForTimeout(900);

  return {
    ok: true,
    docUrl: page.url(),
    mode,
    message: `Updated active Google Doc (${mode} via ${method}) at ${page.url()}.`,
  };
}

export async function openGoogleWorkspaceApp(
  app: "docs" | "sheets" | "slides" | "drive" | "calendar" | "gmail",
  query?: string
): Promise<{
  ok: boolean;
  app: string;
  url: string;
  observation: PageObservation;
}> {
  const q = query?.trim();
  const targetUrl =
    app === "docs"
      ? q
        ? `https://docs.google.com/document/u/0/?q=${encodeURIComponent(q)}`
        : "https://docs.new"
      : app === "sheets"
        ? q
          ? `https://docs.google.com/spreadsheets/u/0/?q=${encodeURIComponent(q)}`
          : "https://sheets.new"
        : app === "slides"
          ? q
            ? `https://docs.google.com/presentation/u/0/?q=${encodeURIComponent(q)}`
            : "https://slides.new"
          : app === "drive"
            ? q
              ? `https://drive.google.com/drive/search?q=${encodeURIComponent(q)}`
              : "https://drive.google.com/drive/my-drive"
            : app === "calendar"
              ? "https://calendar.google.com/"
              : q
                ? `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(q)}`
                : "https://mail.google.com/";

  await ensureChromeCdp({ focus: true });
  const page = await openChromeTab(targetUrl);
  await page.waitForTimeout(1800);
  const observation = await observePage(page);
  return {
    ok: true,
    app,
    url: observation.url,
    observation,
  };
}
