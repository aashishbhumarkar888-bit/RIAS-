export type ToolPackId = "core" | "browser" | "coding" | "comms" | "ops";

export interface OpenAiToolSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
}

function fn(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required?: string[]
): OpenAiToolSchema {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties,
        ...(required && required.length > 0 ? { required } : {}),
      },
    },
  };
}

/**
 * Deterministic, byte-identical tool schemas with concise <=15-word descriptions
 * organized into fixed packs to maximize Groq / OpenAI prompt prefix caching.
 */
export const TOOL_PACK_DEFINITIONS: Record<ToolPackId, OpenAiToolSchema[]> = {
  core: [
    fn(
      "set_visual_mode",
      "Control RIAS 3D core animation, color, or hollow circle count.",
      {
        mode: {
          type: "string",
          enum: ["hollow_purple", "color", "multiply", "reset"],
        },
        color: { type: "string", description: "Hex or color name." },
        circleCount: { type: "number", description: "Rings count 1 to 8." },
      },
      ["mode"]
    ),
    fn(
      "memory_add",
      "Save a durable fact to Chronicles memory.",
      {
        category: {
          type: "string",
          enum: [
            "identity",
            "preference",
            "project",
            "goal",
            "relationship",
            "internship",
          ],
        },
        content: { type: "string", description: "Concise durable fact." },
        pinned: { type: "boolean", description: "Pin in prompt context." },
      },
      ["category", "content"]
    ),
    fn(
      "search_past_sessions",
      "Search older past conversations by keyword.",
      {
        query: { type: "string", description: "Search keyword or phrase." },
        limit: { type: "number", description: "Max matches (default 6)." },
      },
      ["query"]
    ),
    fn(
      "load_skill",
      "Load full workflow instructions for a named skill.",
      {
        name: { type: "string", description: "Exact skill name." },
      },
      ["name"]
    ),
  ],

  browser: [
    fn(
      "open_chrome",
      "Open or focus persistent real Chrome and optionally navigate.",
      {
        url: { type: "string", description: "Optional destination URL." },
      }
    ),
    fn(
      "browser_snapshot",
      "Capture compact viewport element map with (x, y) coordinates.",
      {}
    ),
    fn(
      "browser_navigate",
      "Navigate active Chrome tab to a URL.",
      {
        url: { type: "string", description: "Destination URL." },
      },
      ["url"]
    ),
    fn(
      "browser_tabs",
      "List, open, switch, or close Chrome tabs.",
      {
        action: { type: "string", enum: ["list", "new", "switch", "close"] },
        target: { type: "string", description: "URL, index, or title match." },
      },
      ["action"]
    ),
    fn(
      "mouse_click",
      "Move virtual cursor and click elementId or (x, y).",
      {
        elementId: { type: "number", description: "Tag ID from browser_snapshot." },
        x: { type: "number", description: "Viewport X coordinate." },
        y: { type: "number", description: "Viewport Y coordinate." },
        description: { type: "string", description: "Target element label." },
      }
    ),
    fn(
      "keyboard_type",
      "Type text into focused input or elementId.",
      {
        text: { type: "string", description: "Text to type." },
        elementId: { type: "number", description: "Optional target elementId." },
        pressEnter: { type: "boolean", description: "Press Enter afterward." },
        clearFirst: { type: "boolean", description: "Clear field before typing." },
      },
      ["text"]
    ),
    fn(
      "keyboard_hotkey",
      "Send keyboard shortcut like Control+A, Enter, Escape.",
      {
        keys: { type: "string", description: "Shortcut key combo." },
      },
      ["keys"]
    ),
    fn(
      "keyboard_paste",
      "Paste multiline text via clipboard without auto-indent glitches.",
      {
        text: { type: "string", description: "Text or code to paste." },
      },
      ["text"]
    ),
    fn(
      "browser_scroll",
      "Scroll page up, down, top, or bottom.",
      {
        direction: { type: "string", enum: ["up", "down", "top", "bottom"] },
        amount: { type: "number", description: "Pixel scroll distance." },
      },
      ["direction"]
    ),
    fn(
      "browser_read_page",
      "Extract full article text from the active Chrome tab.",
      {}
    ),
    fn(
      "create_google_doc",
      "Create and populate a live Google Doc via docs.new.",
      {
        title: { type: "string", description: "Document title." },
        content: { type: "string", description: "Markdown or plain body." },
      },
      ["title", "content"]
    ),
    fn(
      "edit_active_google_doc",
      "Append or replace content in the open Google Doc.",
      {
        instruction_or_text: { type: "string", description: "New content text." },
        mode: { type: "string", enum: ["append", "replace_all"] },
      },
      ["instruction_or_text"]
    ),
    fn(
      "computer_use_step",
      "Run Gemini Computer Use or Groq Set-of-Mark visual step on Chrome.",
      {
        goal: { type: "string", description: "Visual step objective." },
      },
      ["goal"]
    ),
    fn(
      "screen_vision_inspect",
      "Inspect live Chrome screen image + delta watcher when visually blocked.",
      {
        question: { type: "string", description: "What to check on screen." },
      }
    ),
    fn(
      "open_desktop_app",
      "Launch an allowlisted Windows desktop app.",
      {
        app: {
          type: "string",
          enum: [
            "chrome",
            "vscode",
            "terminal",
            "powershell",
            "explorer",
            "notepad",
            "calculator",
            "spotify",
          ],
        },
        target: { type: "string", description: "Optional path or URL." },
      },
      ["app"]
    ),
  ],

  coding: [
    fn(
      "solve_and_submit_potd",
      "End-to-end verified POTD pipeline: login -> C++17 compile -> inject Monaco -> Run tests -> confirm Submit.",
      {
        platform: { type: "string", enum: ["leetcode", "gfg"] },
        problemUrl: { type: "string", description: "Optional problem URL; defaults to today POTD." },
        title: { type: "string", description: "Problem title." },
        code: { type: "string", description: "Full C++17 STL solution with assert() main()." },
        autoSubmitIfConfirmed: { type: "boolean" },
      },
      ["platform", "code"]
    ),
    fn(
      "login_coding_platform",
      "Ensure logged-in Chrome session for GFG, LeetCode, or CodeChef.",
      {
        platform: { type: "string", enum: ["gfg", "leetcode", "codechef"] },
        targetUrl: { type: "string", description: "Optional landing URL." },
      },
      ["platform"]
    ),
    fn(
      "fetch_coding_problem",
      "Fetch today's LeetCode POTD or specific problem details.",
      {
        platform: {
          type: "string",
          enum: ["leetcode", "gfg", "codechef", "hackerrank"],
        },
        slug: { type: "string", description: "Optional problem slug or URL." },
      },
      ["platform"]
    ),
    fn(
      "fetch_gfg_problem",
      "Fetch GFG POTD or problem URL with C++ Solution signature.",
      {
        problemUrlOrQuery: {
          type: "string",
          description: "Optional GFG URL or name; empty = POTD.",
        },
      }
    ),
    fn(
      "run_and_verify_solution",
      "Compile and run local C++17 STL or Python solution tests.",
      {
        language: { type: "string", enum: ["cpp17", "python", "javascript"] },
        code: { type: "string", description: "Source code with main() tests." },
        stdin: { type: "string", description: "Optional stdin input." },
      },
      ["language", "code"]
    ),
    fn(
      "request_coding_submit_confirmation",
      "Inject code into LeetCode/GFG, run tests, and queue Submit gate.",
      {
        platform: { type: "string", enum: ["leetcode", "gfg"] },
        title: { type: "string", description: "Problem title." },
        problemUrl: { type: "string", description: "Problem URL." },
        language: { type: "string", enum: ["cpp17", "python"] },
        code: { type: "string", description: "Verified solution code only." },
      },
      ["platform", "title", "problemUrl", "code"]
    ),
    fn(
      "pull_coding_stats",
      "Fetch live stats across LeetCode, GFG, CodeChef, and HackerRank.",
      {
        leetcode: { type: "string" },
        gfg: { type: "string" },
        codechef: { type: "string" },
        hackerrank: { type: "string" },
      }
    ),
    fn(
      "get_streak_status",
      "Get Aashish's current daily streak and agent notes.",
      {}
    ),
  ],

  comms: [
    fn(
      "check_inbox_emails",
      "Read recent Gmail inbox threads via IMAP.",
      {
        limit: { type: "number", description: "Emails to fetch (default 8)." },
      }
    ),
    fn(
      "gmail_wait_for_verification",
      "Poll Gmail IMAP for OTP code or verification link.",
      {
        senderOrDomain: { type: "string", description: "Sender or domain." },
        timeoutSec: { type: "number", description: "Wait seconds (max 120)." },
      },
      ["senderOrDomain"]
    ),
    fn(
      "request_send_gmail_confirmation",
      "Queue an outbound Gmail draft for explicit user confirmation.",
      {
        to: { type: "string", description: "Recipient email." },
        subject: { type: "string", description: "Email subject." },
        body: { type: "string", description: "Email body." },
      },
      ["to", "subject", "body"]
    ),
  ],

  ops: [
    fn(
      "vault_list_accounts",
      "List stored domain accounts in encrypted vault (no passwords).",
      {}
    ),
    fn(
      "vault_prepare_credentials",
      "Prepare or create encrypted login credentials for a domain.",
      {
        domain: { type: "string", description: "Domain like github.com." },
        email: { type: "string" },
        username: { type: "string" },
        generatePasswordIfMissing: { type: "boolean" },
      },
      ["domain"]
    ),
    fn(
      "browser_fill_vault_field",
      "Fill email, username, or password directly from vault into elementId.",
      {
        elementId: { type: "number", description: "Input tag ID." },
        domain: { type: "string", description: "Vault domain." },
        field: { type: "string", enum: ["email", "username", "password"] },
      },
      ["elementId", "domain", "field"]
    ),
    fn(
      "wait_for_human_checkpoint",
      "Pause for CAPTCHA, OAuth, or 2FA completion in Chrome.",
      {
        reason: { type: "string", description: "What user must complete." },
        timeoutSec: { type: "number", description: "Max wait seconds." },
      },
      ["reason"]
    ),
    fn(
      "schedule_recurring_task",
      "Create a recurring cron or interval job in scheduler.",
      {
        name: { type: "string" },
        description: { type: "string" },
        kind: { type: "string", enum: ["cron_daily", "interval", "event_poller"] },
        scheduleLabel: { type: "string" },
        hourIst: { type: "number" },
        minuteIst: { type: "number" },
        intervalMinutes: { type: "number" },
        customPrompt: { type: "string" },
      },
      ["name", "description", "kind", "scheduleLabel"]
    ),
    fn(
      "trigger_n8n_workflow",
      "Trigger a named external n8n webhook workflow.",
      {
        workflowSlugOrUrl: { type: "string" },
        payload: { type: "object" },
      },
      ["workflowSlugOrUrl"]
    ),
    fn(
      "delegate_parallel_tasks",
      "Run up to 4 specialist sub-agents concurrently.",
      {
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              role: {
                type: "string",
                enum: ["researcher", "coder", "comms", "ops"],
              },
              objective: { type: "string" },
            },
            required: ["role", "objective"],
          },
        },
      },
      ["tasks"]
    ),
    fn(
      "run_powershell",
      "Execute a safe PowerShell command in local workspace.",
      {
        command: { type: "string" },
      },
      ["command"]
    ),
    fn(
      "read_workspace_file",
      "Read a text file from local workspace.",
      {
        relativePath: { type: "string" },
      },
      ["relativePath"]
    ),
    fn(
      "write_workspace_file",
      "Write or update a file inside local workspace.",
      {
        relativePath: { type: "string" },
        content: { type: "string" },
      },
      ["relativePath", "content"]
    ),
    fn(
      "list_workspace_files",
      "List files inside a workspace directory.",
      {
        relativePath: { type: "string" },
      }
    ),
    fn(
      "memory_update",
      "Update an existing Chronicles fact by ID.",
      {
        id: { type: "string" },
        content: { type: "string" },
        pinned: { type: "boolean" },
      },
      ["id"]
    ),
    fn(
      "memory_forget",
      "Delete a Chronicles memory fact by ID or text.",
      {
        idOrMatch: { type: "string" },
      },
      ["idOrMatch"]
    ),
    fn(
      "create_or_refine_skill",
      "Save or patch a reusable procedural skill in registry.",
      {
        name: { type: "string" },
        description: { type: "string" },
        instructions: { type: "string" },
        changelogNote: { type: "string" },
      },
      ["name", "instructions"]
    ),
  ],
};

declare global {
  var _riasSessionStickyPacks:
    | { packs: ToolPackId[]; updatedAt: number }
    | undefined;
}

const STICKY_TTL_MS = 10 * 60_000;

function scoreIntentPacks(text: string): Record<Exclude<ToolPackId, "core">, number> {
  const s = text.toLowerCase();
  const scores: Record<Exclude<ToolPackId, "core">, number> = {
    browser: 0,
    coding: 0,
    comms: 0,
    ops: 0,
  };

  if (
    /\b(chrome|browser|tab|tabs|click|type|scroll|navigate|website|webpage|page|url|google\s+doc|docs\.new|workspace|sheets|slides|drive|youtube|desktop|vscode|terminal|app|sign\s*up|signup|register|create\s+account)\b/.test(
      s
    )
  ) {
    scores.browser += 3;
  }

  if (
    /\b(leetcode|gfg|geeksforgeeks|codechef|hackerrank|potd|daily\s+challenge|streak|c\+\+|cpp|stl|compile|submit|coding\s+stat|problem|solution|algorithm|dsa)\b/.test(
      s
    )
  ) {
    scores.coding += 4;
  }

  if (
    /\b(gmail|mail|email|inbox|unread|recruiter|send\s+email|draft|reply|otp|verification\s+code|magic\s+link)\b/.test(
      s
    )
  ) {
    scores.comms += 4;
  }

  if (
    /\b(vault|password|credential|account|sign\s*up|signup|schedule|cron|daemon|n8n|webhook|mcp|subagent|delegate|parallel|briefing|powershell|terminal|workspace|file|skill|forget\s+memory|update\s+memory)\b/.test(
      s
    )
  ) {
    scores.ops += 3;
  }

  return scores;
}

/**
 * Selects `core` plus relevant packs deterministically.
 * Coding/POTD/submit/login tasks always unify `core + browser + coding` together.
 */
export function resolveToolPacks(params: {
  goal: string;
  historyText?: string;
}): {
  packs: ToolPackId[];
  tools: OpenAiToolSchema[];
} {
  const goalLower = params.goal.toLowerCase();
  const isUnifiedCodingMission =
    /\b(leetcode|gfg|geeksforgeeks|codechef|hackerrank|potd|daily|submit|login|coding|problem)\b/i.test(
      goalLower
    );

  if (isUnifiedCodingMission) {
    const unifiedPacks: ToolPackId[] = ["core", "browser", "coding"];
    if (/\b(vault|password|gmail|otp|verification)\b/i.test(goalLower)) {
      unifiedPacks.push(/\b(gmail|otp)\b/i.test(goalLower) ? "comms" : "ops");
    }
    globalThis._riasSessionStickyPacks = {
      packs: unifiedPacks,
      updatedAt: Date.now(),
    };
    const seen = new Set<string>();
    const tools: OpenAiToolSchema[] = [];
    for (const packId of unifiedPacks) {
      for (const schema of TOOL_PACK_DEFINITIONS[packId]) {
        if (!seen.has(schema.function.name)) {
          seen.add(schema.function.name);
          tools.push(schema);
        }
      }
    }
    return { packs: unifiedPacks, tools };
  }

  const goalScores = scoreIntentPacks(params.goal);
  const selectedOptional: Array<Exclude<ToolPackId, "core">> = [];

  const ranked = (
    Object.entries(goalScores) as Array<[Exclude<ToolPackId, "core">, number]>
  )
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1]);

  for (const [pack] of ranked.slice(0, 2)) {
    selectedOptional.push(pack);
  }

  // If ambiguous follow-up (e.g. "now click submit" or "try again"), preserve sticky packs
  if (
    selectedOptional.length === 0 &&
    globalThis._riasSessionStickyPacks &&
    Date.now() - globalThis._riasSessionStickyPacks.updatedAt < STICKY_TTL_MS
  ) {
    for (const p of globalThis._riasSessionStickyPacks.packs) {
      if (p !== "core" && !selectedOptional.includes(p)) {
        selectedOptional.push(p);
      }
    }
  } else if (selectedOptional.length === 0 && params.historyText) {
    const histScores = scoreIntentPacks(params.historyText);
    const histTop = (
      Object.entries(histScores) as Array<[Exclude<ToolPackId, "core">, number]>
    )
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1]);
    if (histTop[0]) {
      selectedOptional.push(histTop[0][0]);
    }
  }

  // Canonical pack ordering guarantees identical JSON schemas whenever the same packs apply
  const canonicalOrder: ToolPackId[] = ["core", "browser", "coding", "comms", "ops"];
  const packs = canonicalOrder.filter(
    (id) => id === "core" || selectedOptional.slice(0, 2).includes(id)
  );

  if (packs.length > 1) {
    globalThis._riasSessionStickyPacks = {
      packs,
      updatedAt: Date.now(),
    };
  }

  const seenNames = new Set<string>();
  const tools: OpenAiToolSchema[] = [];
  for (const packId of packs) {
    for (const schema of TOOL_PACK_DEFINITIONS[packId]) {
      if (!seenNames.has(schema.function.name)) {
        seenNames.add(schema.function.name);
        tools.push(schema);
      }
    }
  }

  return { packs, tools };
}
