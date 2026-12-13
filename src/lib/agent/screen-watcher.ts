import type { BrowserContext, Page } from "playwright-core";
import { getComputerControlState } from "./chrome-cdp";
import { safeEvaluate } from "./virtual-hid";

export interface ScreenWatcherSnapshot {
  enabled: boolean;
  connected: boolean;
  url: string;
  title: string;
  frameHash: string;
  screenChanged: boolean;
  byteLength: number;
  lastCapturedAt: number;
  lastChangedAt: number;
  lastChangeAgoSec: number;
  idleTokensUsed: 0;
  dataUrl?: string;
}

interface WatcherInternalState {
  enabled: boolean;
  loopRunning: boolean;
  connected: boolean;
  url: string;
  title: string;
  frameHash: string;
  screenChanged: boolean;
  byteLength: number;
  lastCapturedAt: number;
  lastChangedAt: number;
  dataUrl?: string;
}

declare global {
  var _riasScreenWatcher: WatcherInternalState | undefined;
  var _riasScreenWatcherTimer: ReturnType<typeof setTimeout> | undefined;
}

function getInternalState(): WatcherInternalState {
  if (!globalThis._riasScreenWatcher) {
    const now = Date.now();
    globalThis._riasScreenWatcher = {
      enabled: true,
      loopRunning: false,
      connected: false,
      url: "",
      title: "",
      frameHash: "",
      screenChanged: false,
      byteLength: 0,
      lastCapturedAt: 0,
      lastChangedAt: now,
      dataUrl: undefined,
    };
  }
  return globalThis._riasScreenWatcher;
}

/**
 * Fast sampled-byte FNV-1a fingerprint combined with length + URL + title.
 */
export function computeFrameFingerprint(
  base64: string,
  url: string,
  title: string
): string {
  let hash = 2166136261;
  const len = base64.length;
  const samples = 28;
  const step = Math.max(1, Math.floor(len / samples));
  for (let i = 0; i < len; i += step) {
    hash ^= base64.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const meta = `${len}|${url}|${title}`;
  for (let i = 0; i < meta.length; i++) {
    hash ^= meta.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function getAttachedActivePage(): {
  context: BrowserContext;
  page: Page;
} | null {
  const browser = globalThis._riasCdpBrowser;
  if (!browser || !browser.isConnected()) return null;
  const context = browser.contexts()[0];
  if (!context) return null;
  const usable = context
    .pages()
    .filter((p) => !p.isClosed() && !p.url().startsWith("devtools://"));
  const page =
    globalThis._riasCdpActivePage &&
    !globalThis._riasCdpActivePage.isClosed() &&
    usable.includes(globalThis._riasCdpActivePage)
      ? globalThis._riasCdpActivePage
      : usable[usable.length - 1];
  if (!page || page.isClosed()) return null;
  return { context, page };
}

export function getLatestScreenState(): ScreenWatcherSnapshot {
  const s = getInternalState();
  const agoSec = s.lastChangedAt
    ? Math.max(0, Math.round((Date.now() - s.lastChangedAt) / 1000))
    : 0;
  return {
    enabled: s.enabled,
    connected: s.connected,
    url: s.url,
    title: s.title,
    frameHash: s.frameHash,
    screenChanged: s.screenChanged,
    byteLength: s.byteLength,
    lastCapturedAt: s.lastCapturedAt,
    lastChangedAt: s.lastChangedAt,
    lastChangeAgoSec: agoSec,
    idleTokensUsed: 0,
    dataUrl: s.dataUrl || globalThis._riasLatestFrameDataUrl,
  };
}

export function setVisionWatchEnabled(enabled: boolean): ScreenWatcherSnapshot {
  const s = getInternalState();
  s.enabled = enabled;
  if (enabled) {
    startScreenWatcherLoop();
  }
  return getLatestScreenState();
}

/**
 * Captures a low-cost viewport frame (1024x640, JPEG quality 60) via CDP
 * and compares its fast fingerprint against the previous frame with 0 LLM tokens.
 */
export async function captureAndCompareFrame(
  opts?: { forceEvenIfDisabled?: boolean; targetPage?: Page }
): Promise<
  ScreenWatcherSnapshot & {
    changed: boolean;
    prevHash: string;
  }
> {
  const s = getInternalState();
  const prevHash = s.frameHash;

  if (!s.enabled && !opts?.forceEvenIfDisabled) {
    return {
      ...getLatestScreenState(),
      changed: false,
      prevHash,
    };
  }

  let page = opts?.targetPage;
  let context = page?.context();
  if (!page || page.isClosed()) {
    const attached = getAttachedActivePage();
    if (!attached) {
      s.connected = false;
      s.screenChanged = false;
      return {
        ...getLatestScreenState(),
        changed: false,
        prevHash,
      };
    }
    page = attached.page;
    context = attached.context;
  }

  try {
    const url = page.url();
    const title = await safeEvaluate(
      page,
      () => document.title || location.href,
      undefined,
      1
    ).catch(() => url);

    let base64 = "";
    try {
      if (context) {
        const cdp = await context.newCDPSession(page);
        const res = (await cdp.send("Page.captureScreenshot", {
          format: "jpeg",
          quality: 60,
          clip: {
            x: 0,
            y: 0,
            width: 1024,
            height: 640,
            scale: 1,
          },
        })) as { data?: string };
        await cdp.detach().catch(() => {});
        base64 = res?.data || "";
      }
    } catch {
      const vp = page.viewportSize() || { width: 1024, height: 640 };
      const buf = await page.screenshot({
        type: "jpeg",
        quality: 60,
        clip: {
          x: 0,
          y: 0,
          width: Math.min(vp.width, 1024),
          height: Math.min(vp.height, 640),
        },
      });
      base64 = buf.toString("base64");
    }

    if (!base64) {
      return { ...getLatestScreenState(), changed: false, prevHash };
    }

    const nextHash = computeFrameFingerprint(base64, url, title);
    const changed = nextHash !== prevHash || url !== s.url;
    const now = Date.now();

    s.connected = true;
    s.url = url;
    s.title = title;
    s.byteLength = base64.length;
    s.lastCapturedAt = now;
    s.screenChanged = changed;

    if (changed || !s.dataUrl) {
      s.frameHash = nextHash;
      s.lastChangedAt = now;
      s.dataUrl = `data:image/jpeg;base64,${base64}`;
      globalThis._riasLatestFrameDataUrl = s.dataUrl;
      getComputerControlState(); // touch initialized state cleanly
    }

    return {
      ...getLatestScreenState(),
      changed,
      prevHash,
    };
  } catch {
    s.connected = Boolean(globalThis._riasCdpBrowser?.isConnected());
    s.screenChanged = false;
    return {
      ...getLatestScreenState(),
      changed: false,
      prevHash,
    };
  }
}

export function startScreenWatcherLoop(): void {
  const s = getInternalState();
  if (s.loopRunning) return;
  s.loopRunning = true;

  const tick = async () => {
    const state = getInternalState();
    try {
      if (state.enabled && globalThis._riasCdpBrowser?.isConnected()) {
        await captureAndCompareFrame();
      } else {
        state.connected = Boolean(globalThis._riasCdpBrowser?.isConnected());
      }
    } catch {
      // Non-fatal background polling
    } finally {
      if (state.loopRunning) {
        globalThis._riasScreenWatcherTimer = setTimeout(() => {
          void tick();
        }, 700);
      }
    }
  };

  void tick();
}
