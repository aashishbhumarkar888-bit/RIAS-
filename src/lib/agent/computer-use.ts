import { GoogleGenAI } from "@google/genai";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";
import { completeAutoRouted } from "@/lib/ai/provider-router";
import { getActiveChromePage } from "./chrome-cdp";
import { completeVisualComputerStep } from "./model-router";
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

export interface RichBoundingElement {
  id: number;
  tag: string;
  role?: string;
  type?: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  inShadowDom?: boolean;
  inIframe?: boolean;
  disabled?: boolean;
}

const SENSITIVE_CUE =
  /\b(send|submit|publish|delete|remove|trash|share|purchase|buy\s*now|pay|checkout|place\s*order|transfer|confirm\s*order|sign\s*up|create\s*account)\b/i;

function readEnvSecret(name: string): string {
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (existsSync(envPath)) {
      const raw = readFileSync(envPath, "utf8");
      const m = raw.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`, "m"));
      if (m?.[1]?.trim()) {
        return m[1].trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // Ignore
  }
  return process.env[name]?.trim() || "";
}

/**
 * Recursively collects interactive DOM elements + bounding-box (x, y) centers
 * across the main document, open Shadow DOM roots, and same-origin iframes.
 */
export async function extractRichDomElements(
  page: Page,
  drawVisualBadges = false
): Promise<{
  elements: RichBoundingElement[];
  visibleText: string;
}> {
  return safeEvaluate(
    page,
    (draw: boolean) => {
      const selector = [
        "a[href]",
        "button",
        'input:not([type="hidden"])',
        "textarea",
        "select",
        '[role="button"]',
        '[role="link"]',
        '[role="textbox"]',
        '[role="combobox"]',
        '[role="option"]',
        '[role="menuitem"]',
        '[role="tab"]',
        '[contenteditable="true"]',
      ].join(", ");

      document.querySelectorAll("[data-rias-id]").forEach((el) => {
        el.removeAttribute("data-rias-id");
      });
      document.getElementById("__rias_som_layer")?.remove();

      const somLayer = draw ? document.createElement("div") : null;
      if (somLayer) {
        somLayer.id = "__rias_som_layer";
        somLayer.style.cssText =
          "position:fixed;inset:0;pointer-events:none;z-index:2147483646;";
      }

      const out: RichBoundingElement[] = [];
      const seen = new Set<Element>();
      let nextId = 1;

      function scanRoot(
        root: Document | ShadowRoot,
        offsetX: number,
        offsetY: number,
        inShadow: boolean,
        inIframe: boolean
      ) {
        if (out.length >= 90) return;

        // Interactive candidates inside this root
        const nodes = Array.from(root.querySelectorAll(selector));
        for (const el of nodes) {
          if (out.length >= 90 || seen.has(el)) continue;
          seen.add(el);

          const rect = el.getBoundingClientRect();
          if (rect.width < 4 || rect.height < 4) continue;
          const style = window.getComputedStyle(el);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            Number(style.opacity || "1") === 0
          ) {
            continue;
          }

          const vx = rect.left + offsetX;
          const vy = rect.top + offsetY;
          const cx = Math.round(vx + rect.width / 2);
          const cy = Math.round(vy + rect.height / 2);

          const aria = el.getAttribute("aria-label") || "";
          const placeholder = el.getAttribute("placeholder") || "";
          const titleAttr = el.getAttribute("title") || "";
          const alt = el.getAttribute("alt") || "";
          const text = (el as HTMLElement).innerText || el.textContent || "";
          const val =
            el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
              ? el.value
              : "";
          const label = (aria || text || placeholder || titleAttr || alt || val)
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 72);

          if (!label && el.tagName !== "INPUT" && el.tagName !== "TEXTAREA") {
            continue;
          }

          const id = nextId++;
          el.setAttribute("data-rias-id", String(id));

          if (
            somLayer &&
            vy >= -10 &&
            vx >= -10 &&
            vy <= window.innerHeight &&
            vx <= window.innerWidth
          ) {
            const box = document.createElement("div");
            box.style.cssText = [
              "position:fixed",
              `left:${Math.max(0, vx)}px`,
              `top:${Math.max(0, vy)}px`,
              `width:${rect.width}px`,
              `height:${rect.height}px`,
              "border:1.5px solid #dc143c",
              "border-radius:4px",
              "box-sizing:border-box",
            ].join(";");
            const tag = document.createElement("span");
            tag.textContent = String(id);
            tag.style.cssText =
              "position:absolute;top:-10px;left:-2px;background:#dc143c;color:#fff;font:bold 10px/1 monospace;padding:1px 4px;border-radius:3px;";
            box.appendChild(tag);
            somLayer.appendChild(box);
          }

          out.push({
            id,
            tag: el.tagName.toLowerCase(),
            role: el.getAttribute("role") || undefined,
            type: el.getAttribute("type") || undefined,
            label: label || `(${el.tagName.toLowerCase()})`,
            x: cx,
            y: cy,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            ...(inShadow ? { inShadowDom: true } : {}),
            ...(inIframe ? { inIframe: true } : {}),
            disabled: (el as HTMLButtonElement).disabled || undefined,
          });
        }

        // Recurse open Shadow DOMs
        const allElems = Array.from(root.querySelectorAll("*"));
        for (const host of allElems) {
          if (out.length >= 90) break;
          if (host.shadowRoot) {
            scanRoot(host.shadowRoot, offsetX, offsetY, true, inIframe);
          }
        }

        // Recurse same-origin visible iframes
        const iframes = Array.from(root.querySelectorAll("iframe"));
        for (const frame of iframes) {
          if (out.length >= 90) break;
          try {
            const fRect = frame.getBoundingClientRect();
            if (fRect.width < 20 || fRect.height < 20) continue;
            if (frame.contentDocument) {
              scanRoot(
                frame.contentDocument,
                offsetX + fRect.left,
                offsetY + fRect.top,
                inShadow,
                true
              );
            }
          } catch {
            // Cross-origin iframe safely skipped
          }
        }
      }

      scanRoot(document, 0, 0, false, false);
      if (somLayer && document.body) {
        document.body.appendChild(somLayer);
      }

      const rootMain =
        document.querySelector("main, article, [role='main']") || document.body;
      const visibleText = ((rootMain as HTMLElement)?.innerText || "")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/[ \t]+/g, " ")
        .trim()
        .slice(0, 800);

      return { elements: out, visibleText };
    },
    drawVisualBadges,
    3
  );
}

interface ComputerUseStepOutcome {
  ok: boolean;
  requiresConfirmation?: boolean;
  yieldToUser?: boolean;
  visualChanged?: boolean;
  modelUsed: string;
  actionTaken: string;
  url: string;
  title: string;
  elementsCount: number;
}

declare global {
  var _riasCuModelCooldown: Map<string, number> | undefined;
}

function getCuCooldownMap(): Map<string, number> {
  if (!globalThis._riasCuModelCooldown) {
    globalThis._riasCuModelCooldown = new Map();
  }
  return globalThis._riasCuModelCooldown;
}

function denormCoord(val: number, maxPx: number): number {
  return Math.max(2, Math.min(maxPx - 2, Math.round((val / 1000) * maxPx)));
}

/**
 * Dual-Engine Screenshot-to-HID Computer-Use Brain:
 * Engine A: Official `@google/genai` SDK (`interactions.create` with `gemini-3.8-flash` / `GEMINI_COMPUTER_USE_MODEL`)
 *           when `GEMINI_API_KEY` is configured (with `1280x800` computer-use denormalization & safety checks).
 * Engine B: Groq Multimodal Vision (`qwen/qwen3.8-27b`) with Set-of-Mark `[1]..[35]` numbered crimson badges
 *           on a single `1024x640` JPEG screenshot + post-HID visual delta check.
 */
export async function runComputerUseStep(
  goal: string
): Promise<ComputerUseStepOutcome> {
  const page = await getActiveChromePage();
  const geminiKey = readEnvSecret("GEMINI_API_KEY").split(",")[0]?.trim();
  const targetWidth = geminiKey ? 1280 : 1024;
  const targetHeight = geminiKey ? 800 : 640;

  await page.setViewportSize({ width: targetWidth, height: targetHeight }).catch(() => {});
  await page.bringToFront().catch(() => {});
  await waitForPageStable(page, 6000);

  const url = page.url();
  const title = await safeEvaluate(page, () => document.title || location.href, undefined, 2).catch(
    () => url
  );

  // Stamp Set-of-Mark badges for Groq Engine B (and element fallback)
  const { elements, visibleText } = await extractRichDomElements(page, !geminiKey);
  const cappedElements = elements.slice(0, 35);

  let screenshotB64 = "";
  try {
    const buf = await page.screenshot({
      type: "jpeg",
      quality: 65,
      clip: { x: 0, y: 0, width: targetWidth, height: targetHeight },
    });
    screenshotB64 = buf.toString("base64");
  } finally {
    await safeEvaluate(
      page,
      () => document.getElementById("__rias_som_layer")?.remove(),
      undefined,
      2
    ).catch(() => {});
  }

  // Engine A: Native Gemini Computer Use via @google/genai interactions.create
  if (geminiKey && screenshotB64) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const cuModels = Array.from(
      new Set([
        process.env.GEMINI_COMPUTER_USE_MODEL?.trim() || "gemini-3.8-flash",
        "gemini-2.5-computer-use-preview-10-2025",
      ])
    );

    const cuCooldowns = getCuCooldownMap();
    for (const modelName of cuModels) {
      const blockedUntil = cuCooldowns.get(modelName) || 0;
      if (blockedUntil > Date.now()) continue;
      try {
        const interaction = await Promise.race([
          ai.interactions.create({
            model: modelName as never,
            tools: [
              {
                type: "computer_use",
                environment: "browser",
                enable_prompt_injection_detection: true,
              },
            ],
            input: [
              {
                type: "text",
                text: `Goal: ${goal}\nCurrent URL: ${url} (${title}). Viewport: ${targetWidth}x${targetHeight}.`,
              },
              {
                type: "image",
                data: screenshotB64,
                mime_type: "image/jpeg",
              },
            ],
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Gemini CU timeout")), 15_000)
          ),
        ]);

        const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
        const callOut = steps.find((s) => s.type === "function_call") as
          | {
              id?: string;
              name?: string;
              arguments?: Record<string, unknown>;
            }
          | undefined;

        if (callOut?.name) {
          const a = callOut.arguments || {};
          const safety = (a.safety_decision || {}) as {
            decision?: string;
            explanation?: string;
          };
          if (
            safety.decision === "require_confirmation" ||
            safety.decision === "yield_to_user"
          ) {
            return {
              ok: false,
              requiresConfirmation: safety.decision === "require_confirmation",
              yieldToUser: safety.decision === "yield_to_user",
              modelUsed: `gemini:${modelName}`,
              actionTaken:
                safety.explanation ||
                `Safety pause requested by Gemini Computer Use before ${callOut.name}`,
              url,
              title,
              elementsCount: cappedElements.length,
            };
          }

          const nx = Number(a.x ?? 500);
          const ny = Number(a.y ?? 400);
          const px = denormCoord(nx, targetWidth);
          const py = denormCoord(ny, targetHeight);

          if (callOut.name === "click" || callOut.name === "click_at") {
            const targetEl = cappedElements.find(
              (el) => Math.abs(el.x - px) < 40 && Math.abs(el.y - py) < 25
            );
            if (targetEl && SENSITIVE_CUE.test(targetEl.label)) {
              await hidMove(page, px, py);
              return {
                ok: false,
                requiresConfirmation: true,
                modelUsed: `gemini:${modelName}`,
                actionTaken: `Highlighted sensitive "${targetEl.label}" at (${px}, ${py})`,
                url,
                title,
                elementsCount: cappedElements.length,
              };
            }
            const delta = await verifyPostHidVisualDelta(page, () => hidClick(page, px, py));
            return {
              ok: true,
              visualChanged: delta.changed,
              modelUsed: `gemini:${modelName}`,
              actionTaken: `${callOut.name}(${px}, ${py}) [changed=${delta.changed}]`,
              url: delta.url,
              title,
              elementsCount: cappedElements.length,
            };
          }

          if (callOut.name === "double_click") {
            const delta = await verifyPostHidVisualDelta(page, () =>
              hidDoubleClick(page, px, py)
            );
            return {
              ok: true,
              visualChanged: delta.changed,
              modelUsed: `gemini:${modelName}`,
              actionTaken: `double_click(${px}, ${py}) [changed=${delta.changed}]`,
              url: delta.url,
              title,
              elementsCount: cappedElements.length,
            };
          }

          if (callOut.name === "type" || callOut.name === "type_text_at") {
            const txt = String(a.text || "");
            const delta = await verifyPostHidVisualDelta(page, async () => {
              await hidClick(page, px, py);
              if (a.clear_before_typing) {
                await hidHotkey(page, "Control+A");
                await hidHotkey(page, "Backspace");
              }
              await hidType(page, txt, 16);
              if (a.press_enter) await hidHotkey(page, "Enter");
            });
            return {
              ok: true,
              visualChanged: delta.changed,
              modelUsed: `gemini:${modelName}`,
              actionTaken: `${callOut.name}(${px}, ${py}, "${txt.slice(0, 40)}")`,
              url: delta.url,
              title,
              elementsCount: cappedElements.length,
            };
          }

          if (
            callOut.name === "scroll" ||
            callOut.name === "scroll_document" ||
            callOut.name === "scroll_at"
          ) {
            const dir = String(a.direction || "down").toLowerCase();
            const delta = await verifyPostHidVisualDelta(page, () =>
              hidScroll(page, 0, dir === "up" ? -500 : 500)
            );
            return {
              ok: true,
              visualChanged: delta.changed,
              modelUsed: `gemini:${modelName}`,
              actionTaken: `scroll(${dir})`,
              url: delta.url,
              title,
              elementsCount: cappedElements.length,
            };
          }

          if (callOut.name === "key_combination") {
            const keys = String(a.keys || "Enter");
            const delta = await verifyPostHidVisualDelta(page, () => hidHotkey(page, keys));
            return {
              ok: true,
              visualChanged: delta.changed,
              modelUsed: `gemini:${modelName}`,
              actionTaken: `key_combination(${keys})`,
              url: delta.url,
              title,
              elementsCount: cappedElements.length,
            };
          }

          if (callOut.name === "navigate" && a.url) {
            await page
              .goto(String(a.url), { waitUntil: "domcontentloaded", timeout: 20_000 })
              .catch(() => {});
            await waitForPageStable(page);
            return {
              ok: true,
              visualChanged: true,
              modelUsed: `gemini:${modelName}`,
              actionTaken: `navigate(${String(a.url)})`,
              url: page.url(),
              title,
              elementsCount: cappedElements.length,
            };
          }

          if (callOut.name === "wait") {
            await page.waitForTimeout(1000).catch(() => {});
            return {
              ok: true,
              visualChanged: false,
              modelUsed: `gemini:${modelName}`,
              actionTaken: "wait(1000ms)",
              url: page.url(),
              title,
              elementsCount: cappedElements.length,
            };
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/limit:\s*0|429|404|not found|quota/i.test(msg)) {
          cuCooldowns.set(modelName, Date.now() + 30 * 60_000);
        }
        // Try next Gemini model or fall through to Set-of-Mark Engine B
      }
    }
  }

  // Engine B: Groq Multimodal Vision (qwen/qwen3.8-27b) + Set-of-Mark [1..35] screenshot
  const elLines = cappedElements
    .map(
      (el) =>
        `[${el.id}] (${el.x},${el.y}) <${el.tag}${el.role ? ` role=${el.role}` : ""}> "${el.label}"`
    )
    .join("\n");

  if (screenshotB64) {
    try {
      const vRes = await completeVisualComputerStep({
        goal,
        url,
        title,
        elementsSummary: elLines,
        visibleText: visibleText.slice(0, 800),
        screenshotDataUrl: `data:image/jpeg;base64,${screenshotB64}`,
      });

      const targetEl = vRes.elementId
        ? cappedElements.find((e) => e.id === vRes.elementId)
        : undefined;
      const cx = vRes.x ?? targetEl?.x ?? 512;
      const cy = vRes.y ?? targetEl?.y ?? 320;

      if (
        (vRes.action === "click_id" || vRes.action === "click_xy") &&
        targetEl &&
        SENSITIVE_CUE.test(targetEl.label)
      ) {
        await hidMove(page, cx, cy);
        return {
          ok: false,
          requiresConfirmation: true,
          modelUsed: vRes.modelUsed,
          actionTaken: `Highlighted sensitive "${targetEl.label}" at (${cx}, ${cy}) — confirmation required`,
          url,
          title,
          elementsCount: cappedElements.length,
        };
      }

      if (vRes.action === "click_id" || vRes.action === "click_xy") {
        const delta = await verifyPostHidVisualDelta(page, () => hidClick(page, cx, cy));
        return {
          ok: true,
          visualChanged: delta.changed,
          modelUsed: vRes.modelUsed,
          actionTaken: `${vRes.summary} [changed=${delta.changed}]`,
          url: delta.url,
          title,
          elementsCount: cappedElements.length,
        };
      }

      if (vRes.action === "type_id" && vRes.text) {
        const delta = await verifyPostHidVisualDelta(page, async () => {
          await hidClick(page, cx, cy);
          await hidHotkey(page, "Control+A");
          await hidHotkey(page, "Backspace");
          await hidType(page, vRes.text || "", 18);
          if (vRes.pressEnter) await hidHotkey(page, "Enter");
        });
        return {
          ok: true,
          visualChanged: delta.changed,
          modelUsed: vRes.modelUsed,
          actionTaken: `${vRes.summary} [changed=${delta.changed}]`,
          url: delta.url,
          title,
          elementsCount: cappedElements.length,
        };
      }

      if (vRes.action === "scroll") {
        const dy = vRes.direction === "up" ? -500 : 500;
        const delta = await verifyPostHidVisualDelta(page, () => hidScroll(page, 0, dy));
        return {
          ok: true,
          visualChanged: delta.changed,
          modelUsed: vRes.modelUsed,
          actionTaken: vRes.summary,
          url: delta.url,
          title,
          elementsCount: cappedElements.length,
        };
      }

      if (vRes.action === "press_key" && vRes.keys) {
        const delta = await verifyPostHidVisualDelta(page, () =>
          hidHotkey(page, vRes.keys || "Enter")
        );
        return {
          ok: true,
          visualChanged: delta.changed,
          modelUsed: vRes.modelUsed,
          actionTaken: vRes.summary,
          url: delta.url,
          title,
          elementsCount: cappedElements.length,
        };
      }

      if (vRes.action === "done") {
        return {
          ok: true,
          visualChanged: false,
          modelUsed: vRes.modelUsed,
          actionTaken: vRes.summary,
          url,
          title,
          elementsCount: cappedElements.length,
        };
      }
    } catch {
      // Fall through cleanly to DOM reasoning fallback below
    }
  }

  // Fallback C: Enhanced DOM + Shadow DOM + Iframe Bounding-Box (x, y) Operator
  const routed = await completeAutoRouted({
    jsonMode: true,
    maxTokens: 900,
    temperature: 0.15,
    messages: [
      {
        role: "system",
        content:
          'You control Chrome via virtual mouse & keyboard. Pick an element id or exact (x,y) pixel coordinates. Reply STRICT JSON: {"action":"click"|"double_click"|"type"|"scroll"|"hotkey"|"done","elementId":number,"x":number,"y":number,"text":string,"pressEnter":boolean,"dy":number,"keys":string,"summary":string}',
      },
      {
        role: "user",
        content: `Goal: ${goal}\nURL: ${url} (${title})\n\nInteractive Elements:\n${elLines}\n\nVisible text:\n${visibleText.slice(0, 800)}`,
      },
    ],
  });

  const decision = JSON.parse(
    routed.content
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim()
  ) as {
    action: string;
    elementId?: number;
    x?: number;
    y?: number;
    text?: string;
    pressEnter?: boolean;
    dy?: number;
    keys?: string;
    summary?: string;
  };

  const targetEl = decision.elementId
    ? cappedElements.find((e) => e.id === decision.elementId)
    : undefined;
  const cx = decision.x ?? targetEl?.x ?? 512;
  const cy = decision.y ?? targetEl?.y ?? 320;

  if (
    (decision.action === "click" || decision.action === "double_click") &&
    targetEl &&
    SENSITIVE_CUE.test(targetEl.label)
  ) {
    await hidMove(page, cx, cy);
    return {
      ok: false,
      requiresConfirmation: true,
      modelUsed: routed.modelUsed,
      actionTaken: `Highlighted sensitive "${targetEl.label}" at (${cx}, ${cy}) — confirmation required`,
      url,
      title,
      elementsCount: cappedElements.length,
    };
  }

  let visualChanged = false;
  if (decision.action === "click") {
    const d = await verifyPostHidVisualDelta(page, () => hidClick(page, cx, cy));
    visualChanged = d.changed;
  } else if (decision.action === "double_click") {
    const d = await verifyPostHidVisualDelta(page, () => hidDoubleClick(page, cx, cy));
    visualChanged = d.changed;
  } else if (decision.action === "type") {
    const d = await verifyPostHidVisualDelta(page, async () => {
      await hidClick(page, cx, cy);
      await hidHotkey(page, "Control+A");
      await hidHotkey(page, "Backspace");
      if (decision.text) await hidType(page, decision.text, 18);
      if (decision.pressEnter) await hidHotkey(page, "Enter");
    });
    visualChanged = d.changed;
  } else if (decision.action === "scroll") {
    const d = await verifyPostHidVisualDelta(page, () => hidScroll(page, 0, decision.dy ?? 550));
    visualChanged = d.changed;
  } else if (decision.action === "hotkey" && decision.keys) {
    const d = await verifyPostHidVisualDelta(page, () => hidHotkey(page, decision.keys || "Enter"));
    visualChanged = d.changed;
  }

  await waitForPageStable(page, 4000);
  return {
    ok: true,
    visualChanged,
    modelUsed: routed.modelUsed,
    actionTaken: decision.summary || `${decision.action}(${cx}, ${cy}) [changed=${visualChanged}]`,
    url: page.url(),
    title,
    elementsCount: cappedElements.length,
  };
}
