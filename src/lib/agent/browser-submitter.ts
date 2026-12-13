import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "playwright-core";
import { vaultGetSecretForBrowser } from "@/lib/security/vault";
import {
  captureCdpScreenshotFrame,
  getChromeCdpContext,
  listChromeTabs,
  setComputerCheckpoint,
  setComputerStatusLabel,
  switchChromeTab,
} from "./chrome-cdp";
import { fetchGfgDailyProblem, fetchLeetCodeProblem, runAndVerifyCodingSolution } from "./coding-tools";
import { captureAndCompareFrame } from "./screen-watcher";
import { recordSolvedChallenge } from "./streak-store";
import {
  hidClick,
  hidHotkey,
  hidPasteText,
  hidReadClipboard,
  hidType,
  safeEvaluate,
  waitForPageStable,
} from "./virtual-hid";

export type CodingPlatformId = "leetcode" | "gfg" | "codechef" | "hackerrank";

const PLATFORM_LOGIN_URLS: Record<CodingPlatformId, string> = {
  leetcode: "https://leetcode.com/accounts/login/",
  gfg: "https://auth.geeksforgeeks.org/",
  codechef: "https://www.codechef.com/login",
  hackerrank: "https://www.hackerrank.com/auth/login",
};

const PLATFORM_HOME_URLS: Record<CodingPlatformId, string> = {
  leetcode: "https://leetcode.com/problemset/",
  gfg: "https://www.geeksforgeeks.org/problem-of-the-day",
  codechef: "https://www.codechef.com/dashboard",
  hackerrank: "https://www.hackerrank.com/dashboard",
};

const PLATFORM_DOMAINS: Record<CodingPlatformId, string> = {
  leetcode: "leetcode.com",
  gfg: "geeksforgeeks.org",
  codechef: "codechef.com",
  hackerrank: "hackerrank.com",
};

function readServerEnvSecret(name: string): string {
  const fromProc = process.env[name]?.trim();
  if (fromProc) return fromProc;
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (!existsSync(envPath)) return "";
    const raw = readFileSync(envPath, "utf8");
    const m = raw.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`, "m"));
    if (!m) return "";
    let val = m[1].trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    return val.trim();
  } catch {
    return "";
  }
}

export function stripCppTestDriver(code: string): string {
  if (!/class\s+Solution\b/.test(code)) return code;
  const mainIdx = code.search(/\n\s*int\s+main\s*\(/);
  let trimmed = mainIdx !== -1 ? code.slice(0, mainIdx) : code;
  trimmed = trimmed
    .replace(/^\s*#include\s*<[^>]+>\s*\r?\n/gm, "")
    .replace(/^\s*using\s+namespace\s+std;\s*\r?\n/gm, "")
    .trim();
  return trimmed || code;
}

async function detectPlatformAuth(
  page: Page,
  platform: CodingPlatformId
): Promise<{
  authenticated: boolean;
  username?: string;
  challengeDetected: boolean;
}> {
  const url = page.url().toLowerCase();

  // Fast live cookie/GraphQL check on LeetCode origins
  if (platform === "leetcode" && url.includes("leetcode.com")) {
    const lcStatus = await safeEvaluate(
      page,
      async () => {
        try {
          const res = await fetch("/graphql", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: "{ userStatus { isSignedIn username } }",
            }),
          });
          if (res.ok) {
            const j = (await res.json()) as {
              data?: { userStatus?: { isSignedIn?: boolean; username?: string } };
            };
            if (j?.data?.userStatus) {
              return {
                checked: true,
                signedIn: Boolean(j.data.userStatus.isSignedIn),
                username: j.data.userStatus.username || "",
              };
            }
          }
        } catch {
          // Fallback to DOM check
        }
        return { checked: false, signedIn: false, username: "" };
      },
      undefined,
      2
    ).catch(() => ({ checked: false, signedIn: false, username: "" }));

    if (lcStatus.checked && !url.includes("/accounts/login")) {
      const challenge = await safeEvaluate(
        page,
        () => {
          const txt = (document.body?.innerText || "").toLowerCase();
          return (
            txt.includes("verify you are human") ||
            txt.includes("cloudflare") ||
            Boolean(
              document.querySelector(
                'iframe[src*="recaptcha"], iframe[src*="turnstile"], iframe[src*="hcaptcha"]'
              )
            )
          );
        },
        undefined,
        2
      ).catch(() => false);

      return {
        authenticated: lcStatus.signedIn,
        username: lcStatus.username || undefined,
        challengeDetected: challenge,
      };
    }
  }

  const domState = await safeEvaluate(
    page,
    (plat: CodingPlatformId) => {
      const bodyText = (document.body?.innerText || "").toLowerCase();
      const challenge =
        bodyText.includes("verify you are human") ||
        bodyText.includes("checking your browser") ||
        bodyText.includes("cloudflare") ||
        Boolean(
          document.querySelector(
            'iframe[src*="recaptcha"], iframe[src*="turnstile"], iframe[src*="hcaptcha"], .g-recaptcha'
          )
        );

      if (plat === "gfg") {
        const hasProfile = Boolean(
          document.querySelector(
            'a[href*="/user/"], [class*="profile-pic"], [class*="header_user"], [class*="userProfile"], img[alt*="profile" i]'
          )
        );
        const hasSignInBtn = Boolean(
          Array.from(document.querySelectorAll("a, button")).find((el) =>
            /^(sign\s*in|login|log\s*in)$/i.test((el.textContent || "").trim())
          )
        );
        const hasLogout =
          bodyText.includes("logout") || bodyText.includes("sign out");
        return {
          authenticated: hasProfile || (hasLogout && !hasSignInBtn),
          challenge,
        };
      }

      if (plat === "leetcode") {
        const hasAvatar = Boolean(
          document.querySelector(
            '#navbar_user_avatar, [data-cy="user-avatar"], img[alt*="avatar" i], a[href^="/u/"]'
          )
        );
        const hasSignIn = Boolean(
          Array.from(document.querySelectorAll("a, button")).find((el) =>
            /^(sign\s*in|log\s*in)$/i.test((el.textContent || "").trim())
          )
        );
        return {
          authenticated: hasAvatar && !hasSignIn,
          challenge,
        };
      }

      if (plat === "codechef") {
        const hasUser = Boolean(
          document.querySelector('.m-username--link, a[href*="/users/"]')
        );
        return { authenticated: hasUser, challenge };
      }

      const hasHrProfile = Boolean(
        document.querySelector('[data-analytics="NavBarProfile"], .profile-menu')
      );
      return { authenticated: hasHrProfile, challenge };
    },
    platform,
    3
  ).catch(() => ({ authenticated: false, challenge: false }));

  if (
    url.includes("auth.geeksforgeeks.org") ||
    url.includes("/accounts/login") ||
    url.includes("/login")
  ) {
    return { authenticated: false, challengeDetected: domState.challenge };
  }

  return {
    authenticated: domState.authenticated,
    challengeDetected: domState.challenge,
  };
}

async function resolvePlatformCredentials(platform: CodingPlatformId): Promise<{
  user: string;
  pass: string;
  source: "vault" | "env" | "none";
}> {
  const domain = PLATFORM_DOMAINS[platform];
  const vEmail =
    (await vaultGetSecretForBrowser(domain, "email")) ||
    (await vaultGetSecretForBrowser(domain, "username")) ||
    "";
  const vPass = (await vaultGetSecretForBrowser(domain, "password")) || "";
  if (vEmail && vPass) {
    return { user: vEmail, pass: vPass, source: "vault" };
  }

  let user = "";
  let pass = "";
  if (platform === "gfg") {
    user = readServerEnvSecret("GFG_EMAIL");
    pass = readServerEnvSecret("GFG_PASSWORD");
  } else if (platform === "leetcode") {
    user = readServerEnvSecret("LEETCODE_EMAIL");
    pass = readServerEnvSecret("LEETCODE_PASSWORD");
  } else if (platform === "codechef") {
    user = readServerEnvSecret("CODECHEF_USERNAME");
    pass = readServerEnvSecret("CODECHEF_PASSWORD");
  }
  if (user && pass) {
    return { user, pass, source: "env" };
  }
  return { user: "", pass: "", source: "none" };
}

async function tryVirtualHidCredentialLogin(
  page: Page,
  platform: CodingPlatformId
): Promise<{ attempted: boolean; authenticated: boolean }> {
  const creds = await resolvePlatformCredentials(platform);
  if (!creds.user || !creds.pass) {
    return { attempted: false, authenticated: false };
  }

  await page
    .goto(PLATFORM_LOGIN_URLS[platform], {
      waitUntil: "domcontentloaded",
      timeout: 25_000,
    })
    .catch(() => {});
  await waitForPageStable(page, 8000);

  const emailBox = await page
    .locator(
      'input[type="email"], input[name="login"], input[name*="email" i], input[name*="user" i], input[id*="login" i], input[id*="email" i], input[placeholder*="email" i], input[placeholder*="username" i], input[type="text"]'
    )
    .first()
    .boundingBox()
    .catch(() => null);

  const passBox = await page
    .locator('input[type="password"]')
    .first()
    .boundingBox()
    .catch(() => null);

  if (!emailBox || !passBox) {
    return { attempted: false, authenticated: false };
  }

  // Click and type credentials purely through virtual-hid (never echoing raw password)
  await hidClick(
    page,
    Math.round(emailBox.x + emailBox.width / 2),
    Math.round(emailBox.y + emailBox.height / 2)
  );
  await hidHotkey(page, "Control+A");
  await hidType(page, creds.user, 16);

  await hidClick(
    page,
    Math.round(passBox.x + passBox.width / 2),
    Math.round(passBox.y + passBox.height / 2)
  );
  await hidHotkey(page, "Control+A");
  await hidType(page, creds.pass, 16);

  const submitBox = await page
    .locator(
      'button[type="submit"], button:has-text("Sign In"), button:has-text("Log In"), button:has-text("Login"), #signin_btn'
    )
    .first()
    .boundingBox()
    .catch(() => null);

  if (submitBox) {
    await hidClick(
      page,
      Math.round(submitBox.x + submitBox.width / 2),
      Math.round(submitBox.y + submitBox.height / 2)
    );
  } else {
    await hidHotkey(page, "Enter");
  }

  await page.waitForTimeout(3500);
  await waitForPageStable(page, 8000);
  const check = await detectPlatformAuth(page, platform);
  return { attempted: true, authenticated: check.authenticated };
}

async function ensureAuthenticatedOnContext(
  context: BrowserContext,
  platform: CodingPlatformId,
  opts?: {
    targetUrl?: string;
    onStatus?: (msg: string) => void;
    waitTimeoutMs?: number;
  }
): Promise<{
  page: Page;
  authenticated: boolean;
  status:
    | "session_reused"
    | "logged_in_credentials"
    | "logged_in_checkpoint"
    | "checkpoint_timeout";
  message: string;
}> {
  if (platform === "leetcode") {
    const lcSession = readServerEnvSecret("LEETCODE_SESSION");
    const lcCsrf = readServerEnvSecret("LEETCODE_CSRFTOKEN");
    if (lcSession) {
      await context.addCookies([
        {
          name: "LEETCODE_SESSION",
          value: lcSession,
          domain: ".leetcode.com",
          path: "/",
        },
        ...(lcCsrf
          ? [
              {
                name: "csrftoken",
                value: lcCsrf,
                domain: ".leetcode.com",
                path: "/",
              },
            ]
          : []),
      ]);
    }
  }

  const page =
    context.pages().find((p) => !p.isClosed() && !p.url().startsWith("devtools://")) ||
    (await context.newPage());
  await page.bringToFront().catch(() => {});

  const checkUrl = opts?.targetUrl || PLATFORM_HOME_URLS[platform];
  await page
    .goto(checkUrl, { waitUntil: "domcontentloaded", timeout: 25_000 })
    .catch(() => {});
  await waitForPageStable(page, 8000);

  // 1. Check active authenticated session first
  const initial = await detectPlatformAuth(page, platform);
  if (initial.authenticated && !initial.challengeDetected) {
    setComputerStatusLabel(`${platform.toUpperCase()} authenticated`);
    return {
      page,
      authenticated: true,
      status: "session_reused",
      message: `Authenticated on ${platform.toUpperCase()}${
        initial.username ? ` as ${initial.username}` : ""
      } via Chrome CDP session.`,
    };
  }

  // 2. Credential login using virtual HID + Vault / .env.local
  if (!initial.challengeDetected) {
    opts?.onStatus?.(`Signing into ${platform.toUpperCase()} via virtual keyboard & mouse...`);
    const credAttempt = await tryVirtualHidCredentialLogin(page, platform);
    if (credAttempt.authenticated) {
      if (opts?.targetUrl) {
        await page
          .goto(opts.targetUrl, { waitUntil: "domcontentloaded", timeout: 25_000 })
          .catch(() => {});
        await waitForPageStable(page, 8000);
      }
      return {
        page,
        authenticated: true,
        status: "logged_in_credentials",
        message: `Signed into ${platform.toUpperCase()} via Vault/.env credentials; persistent Chrome CDP session saved.`,
      };
    }
  }

  // 3. CAPTCHA / Cloudflare Turnstile / 2FA / Manual OAuth Checkpoint (up to 120s)
  const loginUrl = PLATFORM_LOGIN_URLS[platform];
  if (
    !page.url().toLowerCase().includes("login") &&
    !page.url().toLowerCase().includes("auth")
  ) {
    await page
      .goto(loginUrl, { waitUntil: "domcontentloaded", timeout: 25_000 })
      .catch(() => {});
    await waitForPageStable(page, 6000);
  }

  await page.bringToFront().catch(() => {});
  const notice = `Captcha detected on ${platform.toUpperCase()}—clear it in Chrome and I'll continue immediately`;
  setComputerCheckpoint(notice);
  opts?.onStatus?.(notice);

  const deadline = Date.now() + (opts?.waitTimeoutMs ?? 120_000);
  while (Date.now() < deadline) {
    await page.waitForTimeout(1500);
    const poll = await detectPlatformAuth(page, platform);
    if (poll.authenticated && !poll.challengeDetected) {
      setComputerCheckpoint(null);
      if (opts?.targetUrl) {
        await page
          .goto(opts.targetUrl, { waitUntil: "domcontentloaded", timeout: 25_000 })
          .catch(() => {});
        await waitForPageStable(page, 8000);
      }
      return {
        page,
        authenticated: true,
        status: "logged_in_checkpoint",
        message: `${platform.toUpperCase()} checkpoint cleared—session saved and mission resumed.`,
      };
    }
  }

  setComputerCheckpoint(null);
  return {
    page,
    authenticated: false,
    status: "checkpoint_timeout",
    message: `Authentication/CAPTCHA pending on ${platform.toUpperCase()}. Save credentials in Vault/.env.local or sign in inside Chrome and retry.`,
  };
}

export async function ensureAuthenticated(
  platform: CodingPlatformId,
  opts?: {
    targetUrl?: string;
    onStatus?: (msg: string) => void;
    waitTimeoutMs?: number;
  }
): Promise<{
  authenticated: boolean;
  status: string;
  message: string;
}> {
  const { context } = await getChromeCdpContext();
  const res = await ensureAuthenticatedOnContext(context, platform, opts);
  return {
    authenticated: res.authenticated,
    status: res.status,
    message: res.message,
  };
}

export const ensurePlatformSession = ensureAuthenticated;

export async function openPersistentCodingSession(
  platform: CodingPlatformId
): Promise<{ ok: boolean; message: string; url: string }> {
  const url = PLATFORM_LOGIN_URLS[platform];
  const res = await ensureAuthenticated(platform, { waitTimeoutMs: 20_000 });
  return {
    ok: res.authenticated,
    url,
    message: res.message,
  };
}

async function resolveProblemUrl(
  platform: CodingPlatformId,
  explicitUrl?: string
): Promise<string> {
  // 1. Check if target problem URL is already open on the active Chrome tab
  const tabs = await listChromeTabs().catch(() => []);
  const activeTab = tabs.find((t) => t.active);
  const hostHint = PLATFORM_DOMAINS[platform];
  if (
    activeTab &&
    activeTab.url.includes(hostHint) &&
    activeTab.url.includes("/problems/")
  ) {
    return activeTab.url;
  }

  if (explicitUrl && /^https?:\/\//i.test(explicitUrl.trim())) {
    return explicitUrl.trim();
  }

  if (platform === "leetcode") {
    const potd = await fetchLeetCodeProblem();
    return potd.url;
  }
  if (platform === "gfg") {
    const potd = await fetchGfgDailyProblem();
    return potd.url;
  }
  return PLATFORM_HOME_URLS[platform];
}

async function readEditorCode(page: Page): Promise<string> {
  const viaApi = await safeEvaluate(
    page,
    () => {
      const mWin = window as unknown as {
        monaco?: {
          editor?: { getModels?: () => Array<{ getValue?: () => string }> };
        };
      };
      const models = mWin.monaco?.editor?.getModels?.();
      if (models && models.length > 0 && models[0].getValue) {
        return models[0].getValue() || "";
      }

      const aceWin = window as unknown as {
        ace?: { edit?: (el: Element) => { getValue?: () => string } };
      };
      const aceEl = document.querySelector(".ace_editor");
      if (aceEl && aceWin.ace?.edit) {
        try {
          const val = aceWin.ace.edit(aceEl).getValue?.();
          if (typeof val === "string") return val;
        } catch {
          // Ignore
        }
      }

      const cmEl = document.querySelector(".CodeMirror") as unknown as {
        CodeMirror?: { getValue?: () => string };
      } | null;
      if (cmEl?.CodeMirror?.getValue) {
        return cmEl.CodeMirror.getValue() || "";
      }

      const viewLines = document.querySelector(".monaco-editor .view-lines") as HTMLElement | null;
      if (viewLines?.innerText) {
        return viewLines.innerText;
      }
      return "";
    },
    undefined,
    3
  ).catch(() => "");

  if (viaApi && viaApi.trim().length > 20) {
    return viaApi;
  }

  // Fallback clipboard read after focusing editor
  const surfaceBox = await page
    .locator(".monaco-editor .view-lines, .ace_editor, .CodeMirror")
    .first()
    .boundingBox()
    .catch(() => null);
  if (surfaceBox) {
    await hidClick(
      page,
      Math.round(surfaceBox.x + surfaceBox.width / 2),
      Math.round(surfaceBox.y + Math.min(80, surfaceBox.height / 2))
    );
    await hidHotkey(page, "Control+A");
    await hidHotkey(page, "Control+C");
    const clip = await hidReadClipboard(page);
    if (clip) return clip;
  }

  return viaApi || "";
}

function verifyInjectedReadBack(
  readBack: string,
  expectedCode: string
): {
  verified: boolean;
  readBackLength: number;
  expectedLength: number;
  reason?: string;
} {
  const cleanRead = readBack.trim();
  const normRead = cleanRead.replace(/\s+/g, " ");
  const normExpected = expectedCode.trim().replace(/\s+/g, " ");
  const hasSig = /class\s+Solution\b/.test(expectedCode)
    ? /class\s+Solution\b/.test(cleanRead)
    : cleanRead.length > 30;

  if (cleanRead.length <= 30) {
    return {
      verified: false,
      readBackLength: cleanRead.length,
      expectedLength: expectedCode.trim().length,
      reason: `Editor appears blank (${cleanRead.length} chars read back).`,
    };
  }
  if (!hasSig) {
    return {
      verified: false,
      readBackLength: cleanRead.length,
      expectedLength: expectedCode.trim().length,
      reason: "Read-back missing expected 'class Solution' signature.",
    };
  }
  if (normRead.length < Math.floor(normExpected.length * 0.8)) {
    return {
      verified: false,
      readBackLength: normRead.length,
      expectedLength: normExpected.length,
      reason: `Read-back truncated (${normRead.length} vs expected >= ${Math.floor(
        normExpected.length * 0.8
      )} normalized chars).`,
    };
  }
  return {
    verified: true,
    readBackLength: cleanRead.length,
    expectedLength: expectedCode.trim().length,
  };
}

/**
 * 3-Tier Editor Code Injection + Mandatory Hard Zero-Blank-Submit Gate.
 */
export async function injectAndVerifyCode(
  page: Page,
  code: string
): Promise<{
  verified: boolean;
  tierUsed: "tier_a_monaco_api" | "tier_b_hid_paste" | "tier_c_textarea_cdp" | "none";
  readBackLength: number;
  expectedLength: number;
  reason?: string;
}> {
  const expected = code.trim();

  // TIER A: Monaco Direct Model API (or Ace / CodeMirror JS API)
  const tierAApplied = await safeEvaluate(
    page,
    (solutionCode: string) => {
      const mWin = window as unknown as {
        monaco?: {
          editor?: { getModels?: () => Array<{ setValue?: (v: string) => void }> };
        };
      };
      const models = mWin.monaco?.editor?.getModels?.();
      if (models && models.length > 0 && models[0].setValue) {
        models[0].setValue(solutionCode);
        return true;
      }

      const aceWin = window as unknown as {
        ace?: { edit?: (el: Element) => { setValue?: (v: string, p?: number) => void } };
      };
      const aceEl = document.querySelector(".ace_editor");
      if (aceEl && aceWin.ace?.edit) {
        try {
          aceWin.ace.edit(aceEl).setValue?.(solutionCode, -1);
          return true;
        } catch {
          // Next tier
        }
      }

      const cmEl = document.querySelector(".CodeMirror") as unknown as {
        CodeMirror?: { setValue?: (v: string) => void };
      } | null;
      if (cmEl?.CodeMirror?.setValue) {
        cmEl.CodeMirror.setValue(solutionCode);
        return true;
      }
      return false;
    },
    expected,
    3
  ).catch(() => false);

  if (tierAApplied) {
    await page.waitForTimeout(250);
    const rb = await readEditorCode(page);
    const check = verifyInjectedReadBack(rb, expected);
    if (check.verified) {
      return { ...check, tierUsed: "tier_a_monaco_api" };
    }
  }

  // TIER B: Virtual Mouse Focus (.view-lines / .ace_editor / .CodeMirror) + Real Clipboard Paste
  const editorBox = await page
    .locator(".monaco-editor .view-lines, .ace_editor, .CodeMirror")
    .first()
    .boundingBox()
    .catch(() => null);

  if (editorBox) {
    await hidClick(
      page,
      Math.round(editorBox.x + editorBox.width / 2),
      Math.round(editorBox.y + Math.min(80, editorBox.height / 2))
    );
    await hidHotkey(page, "Control+A");
    await hidHotkey(page, "Backspace");
    await hidPasteText(page, expected);
    await page.waitForTimeout(300);
    const rb = await readEditorCode(page);
    const check = verifyInjectedReadBack(rb, expected);
    if (check.verified) {
      return { ...check, tierUsed: "tier_b_hid_paste" };
    }
  }

  // TIER C: Hidden Textarea CDP Input.insertText
  const textareaLoc = page
    .locator(".monaco-editor textarea.inputarea, .ace_text-input, textarea")
    .first();
  if ((await textareaLoc.count()) > 0) {
    await textareaLoc.focus().catch(() => {});
    await hidHotkey(page, "Control+A");
    await hidHotkey(page, "Backspace");
    try {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.insertText", { text: expected });
      await cdp.detach().catch(() => {});
    } catch {
      await page.keyboard.insertText(expected).catch(() => {});
    }
    await page.waitForTimeout(300);
    const rb = await readEditorCode(page);
    const check = verifyInjectedReadBack(rb, expected);
    if (check.verified) {
      return { ...check, tierUsed: "tier_c_textarea_cdp" };
    }
    await captureCdpScreenshotFrame().catch(() => {});
    return {
      ...check,
      tierUsed: "none",
      reason: `HARD ABORT: Code injection read-back failed after Tiers A/B/C (${check.reason}). Submit was NOT clicked.`,
    };
  }

  await captureCdpScreenshotFrame().catch(() => {});
  return {
    verified: false,
    tierUsed: "none",
    readBackLength: 0,
    expectedLength: expected.length,
    reason:
      "HARD ABORT: No Monaco, Ace, CodeMirror, or editor textarea found on page. Submit was NOT clicked.",
  };
}

async function selectCppLanguageViaHid(
  page: Page,
  platform: CodingPlatformId
): Promise<void> {
  try {
    const langBtn = page
      .locator(
        'button:has-text("C++"), button:has-text("Python"), button:has-text("Java"), .ui.selection.dropdown'
      )
      .first();
    const box = await langBtn.boundingBox().catch(() => null);
    if (!box) return;
    const current = (await langBtn.innerText().catch(() => "")).trim();
    if (/^C\+\+/i.test(current)) return;

    await hidClick(
      page,
      Math.round(box.x + box.width / 2),
      Math.round(box.y + box.height / 2)
    );
    await page.waitForTimeout(350);

    const optLocator =
      platform === "leetcode"
        ? page.locator('div:text-is("C++")').first()
        : page
            .locator('div:has-text("C++"), li:has-text("C++"), option:has-text("C++")')
            .first();
    const optBox = await optLocator.boundingBox().catch(() => null);
    if (optBox) {
      await hidClick(
        page,
        Math.round(optBox.x + optBox.width / 2),
        Math.round(optBox.y + optBox.height / 2)
      );
      await waitForPageStable(page, 4000);
    }
  } catch {
    // Non-fatal if dropdown markup differs
  }
}

export async function submitGfgSolution(
  problemUrl: string,
  cppCode: string,
  opts?: {
    title?: string;
    language?: "cpp17" | "python" | "javascript";
    autoClickSubmit?: boolean;
    onStatus?: (msg: string) => void;
  }
): Promise<{
  status:
    | "submitted_accepted"
    | "submitted_other"
    | "loaded_in_editor"
    | "blocked_login_or_captcha"
    | "injection_verification_failed"
    | "browser_unavailable";
  verdict?: string;
  compileOutput?: string;
  message: string;
}> {
  return assistBrowserSubmission({
    platform: "gfg",
    problemUrl,
    code: cppCode,
    title: opts?.title,
    language: opts?.language || "cpp17",
    autoClickSubmit: opts?.autoClickSubmit,
    onStatus: opts?.onStatus,
  });
}

export async function assistBrowserSubmission(params: {
  platform: CodingPlatformId;
  problemUrl?: string;
  code: string;
  title?: string;
  language?: "cpp17" | "python" | "javascript";
  autoClickSubmit?: boolean;
  onStatus?: (msg: string) => void;
}): Promise<{
  status:
    | "submitted_accepted"
    | "submitted_other"
    | "loaded_in_editor"
    | "blocked_login_or_captcha"
    | "injection_verification_failed"
    | "browser_unavailable";
  verdict?: string;
  compileOutput?: string;
  runtime?: string;
  memory?: string;
  verified?: boolean;
  sampleProofAt?: number;
  message: string;
}> {
  const targetUrl = await resolveProblemUrl(params.platform, params.problemUrl);
  const { context } = await getChromeCdpContext();

  // Switch to existing matching tab if Aashish already has this problem open
  const tabs = await listChromeTabs().catch(() => []);
  const existingTab = tabs.find((t) =>
    t.url.includes(targetUrl.split("?")[0].replace(/\/$/, ""))
  );
  if (existingTab) {
    await switchChromeTab(existingTab.index);
  }

  const session = await ensureAuthenticatedOnContext(context, params.platform, {
    targetUrl,
    onStatus: params.onStatus,
  });

  if (!session.authenticated) {
    return {
      status: "blocked_login_or_captcha",
      message: session.message,
    };
  }

  const page = session.page;
  await page.bringToFront().catch(() => {});
  if (!page.url().includes(targetUrl.split("?")[0].replace(/\/$/, ""))) {
    await page
      .goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25_000 })
      .catch(() => {});
  }
  await waitForPageStable(page, 8000);
  await page.waitForTimeout(1200);

  const lang = params.language || "cpp17";
  if (lang === "cpp17") {
    await selectCppLanguageViaHid(page, params.platform);
  }

  const submissionCode =
    lang === "cpp17" ? stripCppTestDriver(params.code) : params.code;

  // MANDATORY 3-Tier Editor Injection + Hard Read-Back Verification
  const injectRes = await injectAndVerifyCode(page, submissionCode);
  if (!injectRes.verified) {
    return {
      status: "injection_verification_failed",
      message:
        injectRes.reason ||
        "HARD ABORT: Editor injection verification failed. Submit was NOT clicked.",
    };
  }

  // Step 4: Run Testcases First (Virtual Mouse Click)
  let sampleOutput = "";
  const runBtnSelector =
    params.platform === "leetcode"
      ? '[data-e2e-locator="console-run-button"], button:has-text("Run")'
      : 'button:has-text("Compile & Run"), button:has-text("Compile and Run"), button:has-text("Run")';

  const runBox = await page
    .locator(runBtnSelector)
    .first()
    .boundingBox()
    .catch(() => null);

  if (runBox) {
    await hidClick(
      page,
      Math.round(runBox.x + runBox.width / 2),
      Math.round(runBox.y + runBox.height / 2)
    );
    for (let i = 0; i < 18; i++) {
      await page.waitForTimeout(1000);
      const txt = await safeEvaluate(
        page,
        () => document.body?.innerText || "",
        undefined,
        2
      ).catch(() => "");
      if (
        /\b(Accepted|Wrong Answer|Compile Error|Compilation Error|Compilation Completed|Time Limit Exceeded|Runtime Error|Your Output)\b/i.test(
          txt
        )
      ) {
        const snip = txt.match(
          /(Accepted[\s\S]{0,220}|Compilation Completed[\s\S]{0,280}|Compile Error[\s\S]{0,280}|Compilation Error[\s\S]{0,280}|Wrong Answer[\s\S]{0,280})/i
        );
        sampleOutput = snip ? snip[1].trim() : "Sample run completed.";
        break;
      }
    }
  }

  if (!params.autoClickSubmit) {
    const proof = await captureAndCompareFrame({ forceEvenIfDisabled: true, targetPage: page });
    return {
      status: "loaded_in_editor",
      compileOutput: sampleOutput,
      verified: true,
      sampleProofAt: proof.lastCapturedAt,
      message: `Injected (${injectRes.tierUsed}, verified ${injectRes.readBackLength} chars) into ${params.platform.toUpperCase()} editor and ran sample testcases.${sampleOutput ? ` Sample result: ${sampleOutput.slice(0, 140)}` : ""}`,
    };
  }

  if (/Compile Error|Compilation Error/i.test(sampleOutput)) {
    return {
      status: "submitted_other",
      verdict: "Compile Error",
      compileOutput: sampleOutput,
      message: `Sample run reported Compile Error before final Submit:\n${sampleOutput}`,
    };
  }

  // Step 5: Click Submit via Virtual Mouse & Poll Up To 30s for Verdict
  const submitSelector =
    params.platform === "leetcode"
      ? '[data-e2e-locator="console-submit-button"], button:has-text("Submit")'
      : 'button:has-text("Submit")';

  const submitLoc =
    params.platform === "gfg"
      ? page.locator(submitSelector).last()
      : page.locator(submitSelector).first();
  const submitBox = await submitLoc.boundingBox().catch(() => null);

  if (!submitBox) {
    return {
      status: "loaded_in_editor",
      compileOutput: sampleOutput,
      message: `Verified code in ${params.platform.toUpperCase()} editor, but Submit button was not visible.`,
    };
  }

  await hidClick(
    page,
    Math.round(submitBox.x + submitBox.width / 2),
    Math.round(submitBox.y + submitBox.height / 2)
  );

  let finalVerdict = "Pending";
  let isAccepted = false;
  let runtime = "";
  let memory = "";

  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1000);
    const bodyTxt = await safeEvaluate(
      page,
      () => document.body?.innerText || "",
      undefined,
      2
    ).catch(() => "");

    if (
      /\bAccepted\b/.test(bodyTxt) ||
      /Problem Solved Successfully|All Test Cases Passed|Correct Answer/i.test(
        bodyTxt
      )
    ) {
      finalVerdict =
        params.platform === "gfg" ? "Problem Solved Successfully" : "Accepted";
      isAccepted = true;
      runtime = bodyTxt.match(/Runtime[:\s]+(\d+\s*ms)/i)?.[1] || "";
      memory = bodyTxt.match(/Memory[:\s]+([\d.]+\s*MB)/i)?.[1] || "";
      break;
    }

    const failMatch = bodyTxt.match(
      /\b(Wrong Answer|Time Limit Exceeded|Compile Error|Compilation Error|Runtime Error|Segmentation Fault|Memory Limit Exceeded)\b/i
    );
    if (failMatch) {
      finalVerdict = failMatch[1];
      break;
    }
  }

  const finalProof = await captureAndCompareFrame({ forceEvenIfDisabled: true, targetPage: page });
  await recordSolvedChallenge({
    platform: params.platform,
    title: params.title || `${params.platform.toUpperCase()} Challenge`,
    difficulty: "Daily/Practice",
    url: targetUrl,
    language: lang,
    solutionPath: `.rias-data/solutions/${params.platform}-browser-submit`,
    testsPassed: isAccepted,
    submittedViaBrowser: true,
  });

  const statsStr = [runtime && `Runtime: ${runtime}`, memory && `Memory: ${memory}`]
    .filter(Boolean)
    .join(", ");

  return {
    status: isAccepted ? "submitted_accepted" : "submitted_other",
    verdict: finalVerdict,
    compileOutput: sampleOutput,
    runtime: runtime || undefined,
    memory: memory || undefined,
    verified: true,
    sampleProofAt: finalProof.lastCapturedAt,
    message: isAccepted
      ? `${params.platform.toUpperCase()} Verdict: ${finalVerdict}!${statsStr ? ` (${statsStr})` : ""} Logged to MongoDB daily_history.`
      : `${params.platform.toUpperCase()} Verdict: ${finalVerdict}. Logged to daily_history.`,
  };
}

/**
 * Deterministic 6-step End-to-End LeetCode & GFG POTD pipeline:
 * 1. Attach real Chrome & ensure authenticated session
 * 2. Resolve POTD metadata & URL
 * 3. Compile & test C++17 STL locally (`g++ -std=c++17 -O2`)
 * 4. Inject into Monaco/Ace via 3-tier waterfall + hard read-back check
 * 5. Run sample testcases via virtual HID & capture visual proof
 * 6. Return Tier-3 confirmation gate (or click Submit if explicitly confirmed)
 */
export async function solveAndSubmitPotd(params: {
  platform: "leetcode" | "gfg";
  code: string;
  title?: string;
  problemUrl?: string;
  autoSubmitIfConfirmed?: boolean;
  onStatus?: (msg: string) => void;
}): Promise<{
  ok: boolean;
  status: string;
  authenticated: boolean;
  problemFetched: boolean;
  compiledLocally: boolean;
  verified: boolean;
  title: string;
  problemUrl: string;
  compileOutput?: string;
  verdict?: string;
  message: string;
}> {
  params.onStatus?.(`Step 1/6: Checking ${params.platform.toUpperCase()} login in Chrome...`);
  const session = await ensurePlatformSession(params.platform, {
    targetUrl: params.problemUrl,
    onStatus: params.onStatus,
  });
  if (!session.authenticated) {
    return {
      ok: false,
      status: session.status,
      authenticated: false,
      problemFetched: false,
      compiledLocally: false,
      verified: false,
      title: params.title || `${params.platform.toUpperCase()} POTD`,
      problemUrl: params.problemUrl || "",
      message: session.message,
    };
  }

  params.onStatus?.(`Step 2/6: Resolving ${params.platform.toUpperCase()} POTD challenge...`);
  const problem =
    params.platform === "leetcode"
      ? await fetchLeetCodeProblem(params.problemUrl)
      : await fetchGfgDailyProblem();
  const title = params.title || problem.title;
  const problemUrl = params.problemUrl || problem.url;

  params.onStatus?.(`Step 3/6: Compiling C++17 STL locally with g++ -std=c++17...`);
  const localRun = await runAndVerifyCodingSolution({
    platform: params.platform,
    title,
    difficulty: problem.difficulty || "Daily",
    problemUrl,
    language: "cpp17",
    code: params.code,
  });

  if (localRun.exitCode !== 0) {
    return {
      ok: false,
      status: "local_compile_failed",
      authenticated: true,
      problemFetched: true,
      compiledLocally: false,
      verified: false,
      title,
      problemUrl,
      message: `Local g++ -std=c++17 verification failed (exit ${localRun.exitCode}): ${localRun.stderr || localRun.stdout}`.slice(
        0,
        500
      ),
    };
  }

  params.onStatus?.(
    `Steps 4-5/6: Injecting verified C++17 code into ${params.platform.toUpperCase()} & running testcases...`
  );
  const sub = await assistBrowserSubmission({
    platform: params.platform,
    problemUrl,
    title,
    code: params.code,
    language: "cpp17",
    autoClickSubmit: Boolean(params.autoSubmitIfConfirmed),
    onStatus: params.onStatus,
  });

  if (
    sub.status === "injection_verification_failed" ||
    sub.status === "blocked_login_or_captcha" ||
    sub.status === "browser_unavailable"
  ) {
    return {
      ok: false,
      status: sub.status,
      authenticated: true,
      problemFetched: true,
      compiledLocally: true,
      verified: false,
      title,
      problemUrl,
      compileOutput: sub.compileOutput,
      message: sub.message,
    };
  }

  return {
    ok: true,
    status: params.autoSubmitIfConfirmed ? sub.status : "awaiting_user_confirmation",
    authenticated: true,
    problemFetched: true,
    compiledLocally: true,
    verified: Boolean(sub.verified),
    title,
    problemUrl,
    compileOutput: sub.compileOutput,
    verdict: sub.verdict,
    message: sub.message,
  };
}
