import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { ensureClipboardPermissions, safeEvaluate } from "./virtual-hid";

export const CHROME_CDP_PORT = 9222;
export const CHROME_CDP_URL = `http://127.0.0.1:${CHROME_CDP_PORT}`;
export const CHROME_CDP_PROFILE_DIR = path.join(
  process.cwd(),
  ".rias-data",
  "chrome-cdp-profile"
);

export interface ComputerControlState {
  paused: boolean;
  aborted: boolean;
  checkpointReason: string | null;
  statusLabel: string;
  lastFrameAt: string | null;
}

declare global {
  var _riasCdpBrowser: Browser | undefined;
  var _riasCdpActivePage: Page | undefined;
  var _riasComputerState: ComputerControlState | undefined;
  var _riasLatestFrameDataUrl: string | undefined;
}

function getDefaultComputerState(): ComputerControlState {
  if (!globalThis._riasComputerState) {
    globalThis._riasComputerState = {
      paused: false,
      aborted: false,
      checkpointReason: null,
      statusLabel: "Idle",
      lastFrameAt: null,
    };
  }
  return globalThis._riasComputerState;
}

export function getComputerControlState(): ComputerControlState {
  return { ...getDefaultComputerState() };
}

export function resetMissionControlFlags(statusLabel = "Mission running") {
  const s = getDefaultComputerState();
  s.paused = false;
  s.aborted = false;
  s.checkpointReason = null;
  s.statusLabel = statusLabel;
}

export function setComputerStatusLabel(label: string) {
  getDefaultComputerState().statusLabel = label;
}

export function setComputerCheckpoint(reason: string | null) {
  const s = getDefaultComputerState();
  s.checkpointReason = reason;
  if (reason) s.statusLabel = `Checkpoint: ${reason}`;
}

export async function setComputerControl(
  action: "focus" | "pause" | "resume" | "abort"
): Promise<ComputerControlState> {
  const s = getDefaultComputerState();
  if (action === "pause") {
    s.paused = true;
    s.statusLabel = "Paused by user (Take Over)";
  } else if (action === "resume") {
    s.paused = false;
    s.checkpointReason = null;
    s.statusLabel = "Resumed by user";
  } else if (action === "abort") {
    s.aborted = true;
    s.paused = false;
    s.checkpointReason = null;
    s.statusLabel = "Aborted by user";
  } else if (action === "focus") {
    if (globalThis._riasCdpActivePage && !globalThis._riasCdpActivePage.isClosed()) {
      await globalThis._riasCdpActivePage.bringToFront().catch(() => {});
    } else if (await isCdpListening()) {
      const { page } = await ensureChromeCdp({ focus: true });
      await page.bringToFront().catch(() => {});
    }
  }
  return { ...s };
}

export async function captureCdpScreenshotFrame(): Promise<{
  connected: boolean;
  url?: string;
  title?: string;
  dataUrl?: string;
  state: ComputerControlState;
}> {
  const state = getComputerControlState();
  const listening =
    Boolean(globalThis._riasCdpBrowser?.isConnected()) || (await isCdpListening());
  if (!listening) {
    return { connected: false, state };
  }

  try {
    const { context, page } = await ensureChromeCdp({ focus: false });
    if (page.isClosed()) return { connected: false, state };
    const title = await safeEvaluate(page, () => document.title || location.href, undefined, 2).catch(() => page.url());
    const url = page.url();

    let dataUrl = "";
    try {
      const cdp = await context.newCDPSession(page);
      const res = (await cdp.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 52,
      })) as { data?: string };
      await cdp.detach().catch(() => {});
      if (res?.data) {
        dataUrl = `data:image/jpeg;base64,${res.data}`;
      }
    } catch {
      const buf = await page.screenshot({ type: "jpeg", quality: 52 });
      dataUrl = `data:image/jpeg;base64,${buf.toString("base64")}`;
    }

    if (dataUrl) {
      globalThis._riasLatestFrameDataUrl = dataUrl;
      getDefaultComputerState().lastFrameAt = new Date().toISOString();
    }

    return {
      connected: true,
      url,
      title,
      dataUrl: dataUrl || globalThis._riasLatestFrameDataUrl,
      state: getComputerControlState(),
    };
  } catch {
    return {
      connected: false,
      dataUrl: globalThis._riasLatestFrameDataUrl,
      state,
    };
  }
}

export function findRealChromeExecutable(): {
  executablePath: string | undefined;
  label: string;
} {
  const localAppData = process.env.LOCALAPPDATA || "";
  const chromeCandidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    localAppData
      ? path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe")
      : undefined,
  ].filter((p): p is string => Boolean(p));

  const realChrome = chromeCandidates.find((p) => existsSync(p));
  if (realChrome) return { executablePath: realChrome, label: "Google Chrome" };

  const edgeCandidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  const fallbackEdge = edgeCandidates.find((p) => existsSync(p));
  if (fallbackEdge) return { executablePath: fallbackEdge, label: "Microsoft Edge" };

  return { executablePath: undefined, label: "Playwright Chromium" };
}

async function isCdpListening(): Promise<boolean> {
  try {
    const res = await fetch(`${CHROME_CDP_URL}/json/version`, {
      signal: AbortSignal.timeout(1200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function ensureChromeCdp(opts?: {
  url?: string;
  focus?: boolean;
}): Promise<{
  browser: Browser;
  context: BrowserContext;
  page: Page;
  browserLabel: string;
  launchedNew: boolean;
}> {
  const { chromium } = await import("playwright-core");
  const { executablePath, label } = findRealChromeExecutable();
  let launchedNew = false;

  if (globalThis._riasCdpBrowser?.isConnected()) {
    const ctx = globalThis._riasCdpBrowser.contexts()[0];
    if (ctx) {
      const page = await resolveActivePage(ctx, opts?.url, opts?.focus);
      return {
        browser: globalThis._riasCdpBrowser,
        context: ctx,
        page,
        browserLabel: label,
        launchedNew: false,
      };
    }
  }

  let listening = await isCdpListening();

  if (!listening) {
    await mkdir(CHROME_CDP_PROFILE_DIR, { recursive: true });
    const bin = executablePath || chromium.executablePath();
    if (!bin || !existsSync(bin)) {
      throw new Error(
        "No Google Chrome, Microsoft Edge, or Chromium binary found on this machine."
      );
    }

    const launchArgs = [
      `--remote-debugging-port=${CHROME_CDP_PORT}`,
      `--user-data-dir=${CHROME_CDP_PROFILE_DIR}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--start-maximized",
      opts?.url && /^https?:\/\//i.test(opts.url) ? opts.url : "about:blank",
    ];

    const child = spawn(bin, launchArgs, {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
    child.unref();
    launchedNew = true;

    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 400));
      if (await isCdpListening()) {
        listening = true;
        break;
      }
    }

    if (!listening) {
      throw new Error(
        `Timed out waiting for ${label} remote debugging on port ${CHROME_CDP_PORT}.`
      );
    }
  }

  const browser = await chromium.connectOverCDP(CHROME_CDP_URL);
  browser.on("disconnected", () => {
    globalThis._riasCdpBrowser = undefined;
    globalThis._riasCdpActivePage = undefined;
  });
  globalThis._riasCdpBrowser = browser;

  const context = browser.contexts()[0];
  if (!context) {
    throw new Error("Attached Chrome CDP has no active browser context.");
  }

  const page = await resolveActivePage(context, opts?.url, opts?.focus);
  await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
  await ensureClipboardPermissions(context, page.url());
  return { browser, context, page, browserLabel: label, launchedNew };
}

async function resolveActivePage(
  context: BrowserContext,
  targetUrl?: string,
  focus = true
): Promise<Page> {
  const usablePages = context
    .pages()
    .filter((p) => !p.isClosed() && !p.url().startsWith("devtools://"));

  let page =
    globalThis._riasCdpActivePage &&
    !globalThis._riasCdpActivePage.isClosed() &&
    usablePages.includes(globalThis._riasCdpActivePage)
      ? globalThis._riasCdpActivePage
      : usablePages[usablePages.length - 1] || (await context.newPage());

  globalThis._riasCdpActivePage = page;

  if (focus) {
    await page.bringToFront().catch(() => {});
  }

  if (targetUrl && targetUrl.trim() && targetUrl !== "about:blank") {
    const normalized = /^https?:\/\//i.test(targetUrl.trim())
      ? targetUrl.trim()
      : `https://${targetUrl.trim()}`;
    if (page.url() !== normalized) {
      await page
        .goto(normalized, { waitUntil: "domcontentloaded", timeout: 25_000 })
        .catch(() => {});
      await ensureClipboardPermissions(context, page.url());
    }
  }

  return page;
}

export async function getChromeCdpContext(): Promise<{
  browser: Browser;
  context: BrowserContext;
}> {
  const { browser, context } = await ensureChromeCdp({ focus: false });
  return { browser, context };
}

export async function getActiveChromePage(): Promise<Page> {
  const { page } = await ensureChromeCdp({ focus: false });
  return page;
}

export interface ChromeTabInfo {
  index: number;
  title: string;
  url: string;
  active: boolean;
}

export async function listChromeTabs(): Promise<ChromeTabInfo[]> {
  const { context, page: active } = await ensureChromeCdp({ focus: false });
  const pages = context
    .pages()
    .filter((p) => !p.isClosed() && !p.url().startsWith("devtools://"));

  const tabs: ChromeTabInfo[] = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const title = await p.title().catch(() => p.url());
    tabs.push({
      index: i,
      title: title || "Untitled Tab",
      url: p.url(),
      active: p === active,
    });
  }
  return tabs;
}

export async function openChromeTab(url?: string): Promise<Page> {
  const { context } = await ensureChromeCdp({ focus: true });
  const page = await context.newPage();
  globalThis._riasCdpActivePage = page;
  await page.bringToFront().catch(() => {});
  if (url && url.trim()) {
    const normalized = /^https?:\/\//i.test(url.trim())
      ? url.trim()
      : `https://${url.trim()}`;
    await page
      .goto(normalized, { waitUntil: "domcontentloaded", timeout: 25_000 })
      .catch(() => {});
  }
  return page;
}

export async function switchChromeTab(target: string | number): Promise<{
  ok: boolean;
  message: string;
  url?: string;
  title?: string;
}> {
  const { context } = await ensureChromeCdp({ focus: true });
  const pages = context
    .pages()
    .filter((p) => !p.isClosed() && !p.url().startsWith("devtools://"));

  let chosen: Page | undefined;
  const idxNum = typeof target === "number" ? target : Number(target);
  if (Number.isInteger(idxNum) && idxNum >= 0 && idxNum < pages.length) {
    chosen = pages[idxNum];
  } else {
    const needle = String(target).toLowerCase().trim();
    for (const p of pages) {
      const t = (await p.title().catch(() => "")).toLowerCase();
      if (t.includes(needle) || p.url().toLowerCase().includes(needle)) {
        chosen = p;
        break;
      }
    }
  }

  if (!chosen) {
    return { ok: false, message: `No Chrome tab matching "${target}".` };
  }

  globalThis._riasCdpActivePage = chosen;
  await chosen.bringToFront().catch(() => {});
  const title = await chosen.title().catch(() => chosen.url());
  return {
    ok: true,
    url: chosen.url(),
    title,
    message: `Switched to tab "${title}" (${chosen.url()})`,
  };
}

export async function closeChromeTab(target?: string | number): Promise<{
  ok: boolean;
  message: string;
}> {
  const { context, page: active } = await ensureChromeCdp({ focus: false });
  const pages = context
    .pages()
    .filter((p) => !p.isClosed() && !p.url().startsWith("devtools://"));

  let toClose: Page | undefined = active;
  if (target !== undefined && String(target).trim() !== "") {
    const idxNum = typeof target === "number" ? target : Number(target);
    if (Number.isInteger(idxNum) && idxNum >= 0 && idxNum < pages.length) {
      toClose = pages[idxNum];
    } else {
      const needle = String(target).toLowerCase().trim();
      for (const p of pages) {
        const t = (await p.title().catch(() => "")).toLowerCase();
        if (t.includes(needle) || p.url().toLowerCase().includes(needle)) {
          toClose = p;
          break;
        }
      }
    }
  }

  if (!toClose) {
    return { ok: false, message: `Could not find tab "${target}" to close.` };
  }

  const closedTitle = await toClose.title().catch(() => toClose.url());
  await toClose.close().catch(() => {});

  const remaining = context
    .pages()
    .filter((p) => !p.isClosed() && !p.url().startsWith("devtools://"));
  globalThis._riasCdpActivePage = remaining[remaining.length - 1];
  if (globalThis._riasCdpActivePage) {
    await globalThis._riasCdpActivePage.bringToFront().catch(() => {});
  }

  return { ok: true, message: `Closed tab "${closedTitle}".` };
}

/**
 * Returns the cached active Chrome tab URL synchronously without launching Chrome.
 */
export function getCachedActiveChromeUrl(): string | null {
  const page = globalThis._riasCdpActivePage;
  if (!page || page.isClosed()) return null;
  try {
    return page.url() || null;
  } catch {
    return null;
  }
}
