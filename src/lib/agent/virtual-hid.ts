import type { BrowserContext, Page } from "playwright-core";

function isTransientNavError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /Execution context was destroyed|Cannot find context|frame was detached|Execution context is not available|Target closed|most likely because of a navigation/i.test(
    msg
  );
}

export async function waitForPageStable(
  page: Page,
  timeoutMs = 8000
): Promise<void> {
  if (page.isClosed()) return;
  await page
    .waitForLoadState("domcontentloaded", { timeout: timeoutMs })
    .catch(() => {});
  await page.waitForTimeout(400).catch(() => {});
}

export async function safeEvaluate<R, Arg = undefined>(
  page: Page,
  fn: (arg: Arg) => R | Promise<R>,
  arg?: Arg,
  retries = 3
): Promise<R> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return await page.evaluate(fn as (a: unknown) => R, arg);
    } catch (err) {
      lastErr = err;
      if (!isTransientNavError(err) || attempt === retries - 1) {
        throw err;
      }
      await waitForPageStable(page, 6000);
    }
  }
  throw lastErr;
}

export async function ensureClipboardPermissions(
  context: BrowserContext,
  pageUrl: string
): Promise<void> {
  try {
    const parsed = new URL(pageUrl);
    if (parsed.protocol === "https:" || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      await context
        .grantPermissions(["clipboard-read", "clipboard-write"], {
          origin: parsed.origin,
        })
        .catch(() => {});
    }
  } catch {
    // Non-HTTP origins (data:, about:blank) skip origin grant safely
  }
}

async function updateVirtualCursorOverlay(
  page: Page,
  x: number,
  y: number,
  pulseClick = false
): Promise<void> {
  try {
    await safeEvaluate(
      page,
      ({ px, py, pulse }: { px: number; py: number; pulse: boolean }) => {
        if (!document.body) return;

        let cursor = document.getElementById("__rias_virtual_cursor");
        if (!cursor) {
          cursor = document.createElement("div");
          cursor.id = "__rias_virtual_cursor";
          cursor.style.cssText = [
            "position:fixed",
            "width:18px",
            "height:18px",
            "margin-left:-9px",
            "margin-top:-9px",
            "border-radius:9999px",
            "border:2px solid #dc143c",
            "background:rgba(220,20,60,0.28)",
            "box-shadow:0 0 14px rgba(220,20,60,0.95)",
            "pointer-events:none",
            "z-index:2147483647",
            "transition:left 45ms linear,top 45ms linear",
          ].join(";");

          const dot = document.createElement("div");
          dot.style.cssText =
            "position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:9999px;background:#fff;";
          cursor.appendChild(dot);
          document.body.appendChild(cursor);
        }

        cursor.style.left = `${Math.round(px)}px`;
        cursor.style.top = `${Math.round(py)}px`;

        if (pulse) {
          const ripple = document.createElement("div");
          ripple.style.cssText = [
            "position:fixed",
            `left:${Math.round(px) - 16}px`,
            `top:${Math.round(py) - 16}px`,
            "width:32px",
            "height:32px",
            "border:2px solid #ff2a4b",
            "border-radius:9999px",
            "background:rgba(255,42,75,0.22)",
            "pointer-events:none",
            "z-index:2147483647",
          ].join(";");
          document.body.appendChild(ripple);
          setTimeout(() => ripple.remove(), 350);
        }
      },
      { px: x, py: y, pulse: pulseClick },
      2
    );
  } catch {
    // Overlay is visual feedback only; never block input
  }
}

export async function hidMove(page: Page, x: number, y: number): Promise<void> {
  await updateVirtualCursorOverlay(page, x, y, false);
  await page.mouse.move(x, y, { steps: 12 });
}

export async function hidClick(
  page: Page,
  x: number,
  y: number,
  options?: {
    button?: "left" | "right" | "middle";
    clickCount?: number;
  }
): Promise<void> {
  await hidMove(page, x, y);
  await updateVirtualCursorOverlay(page, x, y, true);
  await page.mouse.click(x, y, {
    button: options?.button || "left",
    clickCount: options?.clickCount || 1,
  });
  await page.waitForTimeout(220).catch(() => {});
}

export async function hidDoubleClick(
  page: Page,
  x: number,
  y: number
): Promise<void> {
  await hidClick(page, x, y, { clickCount: 2 });
}

export async function hidDrag(
  page: Page,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): Promise<void> {
  await hidMove(page, x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 14 });
  await updateVirtualCursorOverlay(page, x2, y2, true);
  await page.mouse.up();
  await page.waitForTimeout(200).catch(() => {});
}

export async function hidScroll(
  page: Page,
  dx: number,
  dy: number
): Promise<void> {
  await page.mouse.wheel(dx, dy);
  await page.waitForTimeout(450).catch(() => {});
}

export async function hidType(
  page: Page,
  text: string,
  delayMs = 18
): Promise<void> {
  await page.keyboard.type(text, { delay: delayMs });
}

export async function hidHotkey(page: Page, combo: string): Promise<void> {
  await page.keyboard.press(combo);
  await page.waitForTimeout(120).catch(() => {});
}

export async function hidPasteText(
  page: Page,
  text: string
): Promise<"clipboard_paste" | "cdp_insert"> {
  const ctx = page.context();
  await ensureClipboardPermissions(ctx, page.url());

  const wroteClipboard = await safeEvaluate(
    page,
    async (value: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
          return true;
        }
      } catch {
        // Fallback to CDP Input.insertText
      }
      return false;
    },
    text,
    2
  ).catch(() => false);

  if (wroteClipboard) {
    await page.waitForTimeout(70).catch(() => {});
    await page.keyboard.press("Control+V");
    await page.waitForTimeout(250).catch(() => {});
    return "clipboard_paste";
  }

  try {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Input.insertText", { text });
    await cdp.detach().catch(() => {});
    return "cdp_insert";
  } catch {
    await page.keyboard.insertText(text);
    return "cdp_insert";
  }
}

export async function hidReadClipboard(page: Page): Promise<string | null> {
  await ensureClipboardPermissions(page.context(), page.url());
  return safeEvaluate(
    page,
    async () => {
      try {
        if (navigator.clipboard?.readText) {
          return await navigator.clipboard.readText();
        }
      } catch {
        // Ignore clipboard read failure
      }
      return null;
    },
    undefined,
    2
  ).catch(() => null);
}

/**
 * Computes a lightweight before/after visual verification delta on the active page
 * after an HID action (click, type, paste, navigate), using zero LLM tokens.
 */
export async function verifyPostHidVisualDelta(
  page: Page,
  actionFn: () => Promise<void>
): Promise<{
  changed: boolean;
  beforeHash: string;
  afterHash: string;
  urlChanged: boolean;
  url: string;
}> {
  const samplePageHash = async (): Promise<{ hash: string; url: string }> => {
    const url = page.url();
    try {
      const buf = await page.screenshot({
        type: "jpeg",
        quality: 45,
        clip: { x: 0, y: 0, width: 1024, height: 640 },
      });
      let h = 2166136261;
      const step = Math.max(1, Math.floor(buf.length / 24));
      for (let i = 0; i < buf.length; i += step) {
        h ^= buf[i];
        h = Math.imul(h, 16777619);
      }
      h ^= buf.length;
      return { hash: `${(h >>> 0).toString(16)}:${url}`, url };
    } catch {
      return { hash: `err:${url}`, url };
    }
  };

  const before = await samplePageHash();
  await actionFn();
  await waitForPageStable(page, 2500);
  const after = await samplePageHash();

  return {
    changed: after.hash !== before.hash,
    beforeHash: before.hash,
    afterHash: after.hash,
    urlChanged: after.url !== before.url,
    url: after.url,
  };
}
