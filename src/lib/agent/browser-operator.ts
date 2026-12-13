import type { Page } from "playwright-core";
import {
  closeChromeTab,
  ensureChromeCdp,
  getActiveChromePage,
  listChromeTabs,
  openChromeTab,
  setComputerStatusLabel,
  switchChromeTab,
  type ChromeTabInfo,
} from "./chrome-cdp";
import { extractRichDomElements, type RichBoundingElement } from "./computer-use";
import { formatCompactBrowserSnapshot } from "./context-compactor";
import { completeVisualComputerStep } from "./model-router";
import { captureAndCompareFrame } from "./screen-watcher";
import {
  hidClick,
  hidDoubleClick,
  hidHotkey,
  hidMove,
  hidScroll,
  hidType,
  safeEvaluate,
  verifyPostHidVisualDelta,
  waitForPageStable,
} from "./virtual-hid";

export type ObservedDomElement = RichBoundingElement;

export interface PageObservation {
  url: string;
  title: string;
  tabs: ChromeTabInfo[];
  elements: ObservedDomElement[];
  visibleText: string;
  annotatedScreenshotDataUrl?: string;
}

const SENSITIVE_ACTION_PATTERN =
  /\b(send|submit|publish|delete|remove|trash|share|purchase|buy\s*now|pay|checkout|place\s*order|transfer|confirm\s*order|post\s*reply)\b/i;

export function isSensitiveBrowserAction(labelOrDesc: string): boolean {
  return SENSITIVE_ACTION_PATTERN.test(labelOrDesc);
}

export async function observePageWithMarks(
  targetPage?: Page,
  withVision = false
): Promise<PageObservation> {
  const page = targetPage || (await getActiveChromePage());
  await waitForPageStable(page, 6000);
  const tabs = await listChromeTabs();
  const title = await safeEvaluate(
    page,
    () => document.title || location.href,
    undefined,
    2
  ).catch(() => page.url());
  const url = page.url();
  setComputerStatusLabel(`Observing: ${title.slice(0, 40)}`);

  const snapshot = await extractRichDomElements(page, withVision).catch(() => ({
    elements: [] as RichBoundingElement[],
    visibleText: "",
  }));

  let annotatedScreenshotDataUrl: string | undefined;
  if (withVision) {
    try {
      const vp = page.viewportSize() || { width: 1024, height: 640 };
      const buf = await page.screenshot({
        type: "jpeg",
        quality: 65,
        clip: {
          x: 0,
          y: 0,
          width: Math.min(vp.width, 1024),
          height: Math.min(vp.height, 640),
        },
      });
      annotatedScreenshotDataUrl = `data:image/jpeg;base64,${buf.toString("base64")}`;
    } finally {
      await safeEvaluate(
        page,
        () => document.getElementById("__rias_som_layer")?.remove(),
        undefined,
        2
      ).catch(() => {});
    }
  }

  return {
    url,
    title,
    tabs,
    elements: snapshot.elements,
    visibleText: snapshot.visibleText,
    ...(annotatedScreenshotDataUrl ? { annotatedScreenshotDataUrl } : {}),
  };
}

export function toCompactSnapshotText(obs: PageObservation): string {
  return formatCompactBrowserSnapshot({
    url: obs.url,
    title: obs.title,
    tabs: obs.tabs,
    elements: obs.elements,
    visibleText: obs.visibleText,
  });
}

export async function observePage(targetPage?: Page): Promise<PageObservation> {
  return observePageWithMarks(targetPage, false);
}

export async function browserObserve(
  withVision = false
): Promise<PageObservation> {
  return observePageWithMarks(undefined, withVision);
}

export async function highlightRiasElement(
  page: Page,
  elementId: number,
  caption = "RIAS TARGET",
  durationMs = 600
): Promise<{ found: boolean; x?: number; y?: number }> {
  try {
    const res = await safeEvaluate(
      page,
      ({ id, cap, ms }: { id: number; cap: string; ms: number }) => {
        const el = document.querySelector(
          `[data-rias-id="${id}"]`
        ) as HTMLElement | null;
        if (!el) return { found: false };

        el.scrollIntoView({ behavior: "instant", block: "center" });
        const rect = el.getBoundingClientRect();

        const overlay = document.createElement("div");
        overlay.id = "__rias_highlight_box";
        overlay.style.cssText = [
          "position:fixed",
          `left:${Math.max(0, rect.left - 3)}px`,
          `top:${Math.max(0, rect.top - 3)}px`,
          `width:${rect.width + 6}px`,
          `height:${rect.height + 6}px`,
          "border:2px solid #dc143c",
          "box-shadow:0 0 18px rgba(220,20,60,0.85)",
          "border-radius:8px",
          "pointer-events:none",
          "z-index:2147483647",
        ].join(";");

        const badge = document.createElement("div");
        badge.textContent = `RIAS // ${cap.slice(0, 28)}`;
        badge.style.cssText = [
          "position:absolute",
          "top:-22px",
          "left:0",
          "background:#dc143c",
          "color:#fff",
          "font:bold 10px/1.2 monospace",
          "padding:2px 6px",
          "border-radius:4px",
          "white-space:nowrap",
        ].join(";");
        overlay.appendChild(badge);
        document.body.appendChild(overlay);

        window.setTimeout(() => overlay.remove(), ms);
        return {
          found: true,
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2),
        };
      },
      { id: elementId, cap: caption, ms: durationMs },
      2
    );
    if (res.found && res.x !== undefined && res.y !== undefined) {
      await hidMove(page, res.x, res.y);
      await page.waitForTimeout(Math.min(durationMs, 450)).catch(() => {});
    }
    return res;
  } catch {
    return { found: false };
  }
}

export async function openChrome(url?: string): Promise<{
  ok: boolean;
  browserLabel: string;
  launchedNew: boolean;
  observation: PageObservation;
}> {
  const { page, browserLabel, launchedNew } = await ensureChromeCdp({
    url,
    focus: true,
  });
  if (url) {
    await page.waitForTimeout(1200);
  }
  const observation = await observePage(page);
  return { ok: true, browserLabel, launchedNew, observation };
}

export async function browserNavigate(url: string): Promise<{
  ok: boolean;
  observation: PageObservation;
}> {
  const normalized = /^https?:\/\//i.test(url.trim())
    ? url.trim()
    : `https://${url.trim()}`;
  const { page } = await ensureChromeCdp({ url: normalized, focus: true });
  await page.waitForTimeout(1400);
  const observation = await observePage(page);
  return { ok: true, observation };
}

export async function browserTabs(
  action: "list" | "new" | "switch" | "close",
  target?: string
): Promise<{
  ok: boolean;
  message: string;
  tabs: ChromeTabInfo[];
  activeUrl?: string;
}> {
  if (action === "new") {
    const page = await openChromeTab(target);
    await page.waitForTimeout(1000);
    return {
      ok: true,
      message: `Opened new Chrome tab${target ? ` at ${target}` : ""}.`,
      tabs: await listChromeTabs(),
      activeUrl: page.url(),
    };
  }
  if (action === "switch") {
    const res = await switchChromeTab(target ?? "0");
    return {
      ok: res.ok,
      message: res.message,
      tabs: await listChromeTabs(),
      activeUrl: res.url,
    };
  }
  if (action === "close") {
    const res = await closeChromeTab(target);
    return {
      ok: res.ok,
      message: res.message,
      tabs: await listChromeTabs(),
    };
  }

  return {
    ok: true,
    message: "Listed open Chrome tabs.",
    tabs: await listChromeTabs(),
  };
}

export async function browserClick(
  elementId: number,
  description = "",
  opts?: { bypassGate?: boolean }
): Promise<{
  ok: boolean;
  requiresConfirmation?: boolean;
  elementLabel?: string;
  url?: string;
  message: string;
  observation?: PageObservation;
}> {
  const page = await getActiveChromePage();
  await page.bringToFront().catch(() => {});

  const meta = await safeEvaluate(
    page,
    (id: number) => {
      const el = document.querySelector(`[data-rias-id="${id}"]`);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const label = (
        el.getAttribute("aria-label") ||
        (el as HTMLElement).innerText ||
        el.textContent ||
        el.getAttribute("title") ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim();
      return {
        label,
        tag: el.tagName.toLowerCase(),
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
      };
    },
    elementId,
    3
  ).catch(() => null);

  const label = meta?.label || description || `Element #${elementId}`;
  const isSensitive =
    isSensitiveBrowserAction(label) || isSensitiveBrowserAction(description);

  if (isSensitive && !opts?.bypassGate) {
    await highlightRiasElement(page, elementId, "CONFIRM ACTION", 2500);
    return {
      ok: false,
      requiresConfirmation: true,
      elementLabel: label,
      url: page.url(),
      message: `I've highlighted "${label}" in Chrome. Say 'confirm' or click Confirm to proceed.`,
    };
  }

  const hl = await highlightRiasElement(page, elementId, label, 350);
  let clicked = false;
  let visualChanged = false;

  const execAndVerify = async (fn: () => Promise<void>) => {
    const delta = await verifyPostHidVisualDelta(page, fn);
    clicked = true;
    visualChanged = delta.changed;
  };

  if (hl.found && hl.x !== undefined && hl.y !== undefined) {
    await execAndVerify(() => hidClick(page, hl.x!, hl.y!));
  } else if (meta?.x !== undefined && meta?.y !== undefined) {
    await execAndVerify(() => hidClick(page, meta.x, meta.y));
  } else if (description) {
    const fallback = page.getByRole("button", { name: description }).first();
    const box = await fallback.boundingBox().catch(() => null);
    if (box) {
      await execAndVerify(() =>
        hidClick(page, Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
      );
    } else {
      const linkFallback = page.getByText(description).first();
      const lbox = await linkFallback.boundingBox().catch(() => null);
      if (lbox) {
        await execAndVerify(() =>
          hidClick(page, Math.round(lbox.x + lbox.width / 2), Math.round(lbox.y + lbox.height / 2))
        );
      }
    }
  }

  if (!clicked) {
    return {
      ok: false,
      message: `Element [${elementId}] ("${label}") was not found or DOM updated. Run browser_observe again.`,
    };
  }

  await waitForPageStable(page, 6000);
  const observation = await observePage(page);
  const deltaHint = visualChanged
    ? " [screen updated]"
    : " [⚠️ screen unchanged — overlay/modal/focus may have blocked click; consider screen_vision_inspect]";
  return {
    ok: true,
    elementLabel: label,
    url: observation.url,
    message: `Clicked [${elementId}] "${label}" -> "${observation.title}"${deltaHint}`,
    observation,
  };
}

export async function browserType(
  elementId: number,
  text: string,
  opts?: { pressEnter?: boolean; clearFirst?: boolean; bypassGate?: boolean }
): Promise<{
  ok: boolean;
  requiresConfirmation?: boolean;
  message: string;
  observation?: PageObservation;
}> {
  const page = await getActiveChromePage();
  await page.bringToFront().catch(() => {});

  const meta = await safeEvaluate(
    page,
    (id: number) => {
      const el = document.querySelector(`[data-rias-id="${id}"]`);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        label: (
          el.getAttribute("aria-label") ||
          el.getAttribute("placeholder") ||
          el.getAttribute("name") ||
          ""
        ).trim(),
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute("type") || "",
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
      };
    },
    elementId,
    3
  ).catch(() => null);

  if (
    opts?.pressEnter &&
    meta?.label &&
    isSensitiveBrowserAction(meta.label) &&
    !opts?.bypassGate
  ) {
    await highlightRiasElement(page, elementId, "CONFIRM SUBMIT", 2500);
    return {
      ok: false,
      requiresConfirmation: true,
      message: `Highlighted sensitive input "${meta.label}". Confirm before submitting.`,
    };
  }

  const hl = await highlightRiasElement(page, elementId, `TYPE: ${meta?.label || elementId}`, 350);
  if (!hl.found || hl.x === undefined || hl.y === undefined) {
    return {
      ok: false,
      message: `Input [${elementId}] is no longer present. Call browser_observe first.`,
    };
  }

  await hidClick(page, hl.x, hl.y);
  if (opts?.clearFirst !== false) {
    await hidHotkey(page, "Control+A");
    await hidHotkey(page, "Backspace");
  }
  await hidType(page, text, 16);

  if (opts?.pressEnter) {
    await hidHotkey(page, "Enter");
    await waitForPageStable(page, 6000);
  } else {
    await page.waitForTimeout(300);
  }

  const observation = await observePage(page);
  return {
    ok: true,
    message: `Typed into [${elementId}]${opts?.pressEnter ? " + pressed Enter" : ""}.`,
    observation,
  };
}

export async function browserPressKey(keys: string): Promise<{
  ok: boolean;
  message: string;
  observation: PageObservation;
}> {
  const page = await getActiveChromePage();
  await page.bringToFront().catch(() => {});
  await hidHotkey(page, keys);
  await waitForPageStable(page, 4000);
  const observation = await observePage(page);
  return { ok: true, message: `Pressed "${keys}".`, observation };
}

export async function browserScroll(
  direction: "up" | "down" | "top" | "bottom",
  amount = 650
): Promise<{
  ok: boolean;
  message: string;
  observation: PageObservation;
}> {
  const page = await getActiveChromePage();
  if (direction === "top" || direction === "bottom") {
    await safeEvaluate(
      page,
      (dir: string) => {
        window.scrollTo({
          top: dir === "top" ? 0 : document.body.scrollHeight,
          behavior: "smooth",
        });
      },
      direction,
      2
    );
    await page.waitForTimeout(500);
  } else {
    await hidScroll(page, 0, direction === "up" ? -amount : amount);
  }
  const observation = await observePage(page);
  return { ok: true, message: `Scrolled ${direction}.`, observation };
}

export async function browserReadPage(): Promise<{
  ok: boolean;
  url: string;
  title: string;
  content: string;
}> {
  const page = await getActiveChromePage();
  const title = await safeEvaluate(page, () => document.title || location.href, undefined, 2).catch(
    () => page.url()
  );
  const content = await safeEvaluate(
    page,
    () => {
      const root =
        document.querySelector("article") ||
        document.querySelector("main") ||
        document.querySelector('[role="main"]') ||
        document.body;
      return (root?.textContent || (root as HTMLElement)?.innerText || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 7500);
    },
    undefined,
    3
  );
  return { ok: true, url: page.url(), title, content };
}

export async function browserScreenshot(): Promise<{
  ok: boolean;
  url: string;
  title: string;
  mimeType: string;
  base64Length: number;
  dataUrl: string;
}> {
  const page = await getActiveChromePage();
  const title = await page.title().catch(() => page.url());
  const buf = await page.screenshot({ type: "jpeg", quality: 60 });
  const base64 = buf.toString("base64");
  return {
    ok: true,
    url: page.url(),
    title,
    mimeType: "image/jpeg",
    base64Length: base64.length,
    dataUrl: `data:image/jpeg;base64,${base64}`,
  };
}

export async function browserClickCoordinates(
  x: number,
  y: number,
  description = "",
  opts?: { bypassGate?: boolean; doubleClick?: boolean }
): Promise<{
  ok: boolean;
  requiresConfirmation?: boolean;
  message: string;
  observation?: PageObservation;
}> {
  if (description && isSensitiveBrowserAction(description) && !opts?.bypassGate) {
    return {
      ok: false,
      requiresConfirmation: true,
      message: `Visual coordinate click (${Math.round(x)}, ${Math.round(y)}) for "${description}" requires confirmation.`,
    };
  }

  const page = await getActiveChromePage();
  await page.bringToFront().catch(() => {});

  const delta = await verifyPostHidVisualDelta(page, async () => {
    if (opts?.doubleClick) {
      await hidDoubleClick(page, x, y);
    } else {
      await hidClick(page, x, y);
    }
  });
  await waitForPageStable(page, 5000);
  const observation = await observePageWithMarks(page, false);
  const deltaHint = delta.changed
    ? " [screen updated]"
    : " [⚠️ screen unchanged — consider screen_vision_inspect]";
  return {
    ok: true,
    message: `${opts?.doubleClick ? "Double-clicked" : "Clicked"} visual coordinates (${Math.round(x)}, ${Math.round(y)})${deltaHint}`,
    observation,
  };
}

export async function browserVisualStep(
  goal: string,
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  }
): Promise<{
  ok: boolean;
  requiresConfirmation?: boolean;
  decisionSummary: string;
  modelUsed: string;
  observation?: PageObservation;
}> {
  const obs = await observePageWithMarks(undefined, true);
  if (!obs.annotatedScreenshotDataUrl) {
    return {
      ok: false,
      decisionSummary: "Could not capture Chrome viewport screenshot.",
      modelUsed: "none",
      observation: obs,
    };
  }

  const elementsSummary = obs.elements
    .slice(0, 60)
    .map((e) => `[${e.id}] <${e.tag}${e.role ? ` role=${e.role}` : ""}> "${e.label}"`)
    .join("\n");

  const decision = await completeVisualComputerStep({
    goal,
    url: obs.url,
    title: obs.title,
    elementsSummary,
    visibleText: obs.visibleText,
    screenshotDataUrl: obs.annotatedScreenshotDataUrl,
    overrideKeys,
  });

  if (decision.action === "click_id" && decision.elementId) {
    const clickRes = await browserClick(decision.elementId, decision.summary);
    return {
      ok: clickRes.ok,
      requiresConfirmation: clickRes.requiresConfirmation,
      decisionSummary: `${decision.summary} (${clickRes.message})`,
      modelUsed: decision.modelUsed,
      observation: clickRes.observation,
    };
  }

  if (
    decision.action === "click_xy" &&
    decision.x !== undefined &&
    decision.y !== undefined
  ) {
    const xyRes = await browserClickCoordinates(
      decision.x,
      decision.y,
      decision.summary
    );
    return {
      ok: xyRes.ok,
      requiresConfirmation: xyRes.requiresConfirmation,
      decisionSummary: `${decision.summary} (${xyRes.message})`,
      modelUsed: decision.modelUsed,
      observation: xyRes.observation,
    };
  }

  if (decision.action === "type_id" && decision.elementId && decision.text) {
    const typeRes = await browserType(decision.elementId, decision.text, {
      pressEnter: Boolean(decision.pressEnter),
    });
    return {
      ok: typeRes.ok,
      requiresConfirmation: typeRes.requiresConfirmation,
      decisionSummary: `${decision.summary} (${typeRes.message})`,
      modelUsed: decision.modelUsed,
      observation: typeRes.observation,
    };
  }

  if (decision.action === "scroll") {
    const sRes = await browserScroll(decision.direction || "down");
    return {
      ok: sRes.ok,
      decisionSummary: decision.summary,
      modelUsed: decision.modelUsed,
      observation: sRes.observation,
    };
  }

  if (decision.action === "press_key" && decision.keys) {
    const kRes = await browserPressKey(decision.keys);
    return {
      ok: kRes.ok,
      decisionSummary: decision.summary,
      modelUsed: decision.modelUsed,
      observation: kRes.observation,
    };
  }

  return {
    ok: true,
    decisionSummary: decision.summary || "Visual step marked done.",
    modelUsed: decision.modelUsed,
    observation: {
      ...obs,
      annotatedScreenshotDataUrl: undefined,
    },
  };
}

/**
 * Inspects the active Chrome screen visually via `screen-watcher.ts` + multimodal brain
 * without adding bloated image arrays into persistent message history.
 */
export async function screenVisionInspect(
  question = "Describe what is currently visible on Chrome, including any popups, errors, buttons, or login prompts.",
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  }
): Promise<{
  ok: boolean;
  url: string;
  title: string;
  screenChanged: boolean;
  lastChangeAgoSec: number;
  summary: string;
  modelUsed: string;
  compactDom: string;
}> {
  const obs = await observePageWithMarks(undefined, true);
  const watch = await captureAndCompareFrame({ forceEvenIfDisabled: true });
  const screenshotDataUrl = obs.annotatedScreenshotDataUrl || watch.dataUrl || "";
  const compactDom = toCompactSnapshotText(obs);

  if (!screenshotDataUrl) {
    return {
      ok: true,
      url: obs.url,
      title: obs.title,
      screenChanged: watch.screenChanged,
      lastChangeAgoSec: watch.lastChangeAgoSec,
      summary: "No live Chrome frame available yet; returning compact DOM snapshot.",
      modelUsed: "dom-only",
      compactDom,
    };
  }

  try {
    const decision = await completeVisualComputerStep({
      goal: `Visual inspection only (answer in "summary", set action="done"): ${question}`,
      url: obs.url,
      title: obs.title,
      elementsSummary: obs.elements
        .slice(0, 35)
        .map((e) => `[${e.id}] <${e.tag}> "${e.label}" @(${e.x},${e.y})`)
        .join("\n"),
      visibleText: obs.visibleText.slice(0, 800),
      screenshotDataUrl,
      overrideKeys,
    });
    return {
      ok: true,
      url: obs.url,
      title: obs.title,
      screenChanged: watch.screenChanged,
      lastChangeAgoSec: watch.lastChangeAgoSec,
      summary: decision.summary || decision.reasoning,
      modelUsed: decision.modelUsed,
      compactDom,
    };
  } catch (err) {
    return {
      ok: false,
      url: obs.url,
      title: obs.title,
      screenChanged: watch.screenChanged,
      lastChangeAgoSec: watch.lastChangeAgoSec,
      summary: err instanceof Error ? err.message : "Vision inspect failed.",
      modelUsed: "dom-fallback",
      compactDom,
    };
  }
}
