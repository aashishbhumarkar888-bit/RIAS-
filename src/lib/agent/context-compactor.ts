export interface CompactSnapshotElement {
  id: number;
  tag: string;
  role?: string;
  type?: string;
  label: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  disabled?: boolean;
}

export interface CompactSnapshotInput {
  url: string;
  title: string;
  tabs?: Array<{ index: number; title: string; url: string; active: boolean }>;
  elements: CompactSnapshotElement[];
  visibleText: string;
}

const NOISE_LINE_RE =
  /^(?:accept\s+(?:all\s+)?cookies?|cookie\s+policy|privacy\s+policy|terms\s+of\s+(?:use|service)|all\s+rights\s+reserved|copyright\s+©|skip\s+to\s+main\s+content|toggle\s+navigation|sign\s+in\s+to\s+continue)$/i;

/**
 * Strips cookie banners, repetitive boilerplate lines, and excess whitespace,
 * clamping visible text strictly to <= maxChars (default 800).
 */
export function compactVisiblePageText(raw: string, maxChars = 800): string {
  const cleanedLines: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of (raw || "").split(/\r?\n/)) {
    const line = rawLine.replace(/[ \t]+/g, " ").trim();
    if (!line || line.length < 2) continue;
    if (NOISE_LINE_RE.test(line)) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleanedLines.push(line);
    if (cleanedLines.join(" | ").length >= maxChars + 80) break;
  }
  return cleanedLines.join(" | ").slice(0, maxChars);
}

function formatTagKind(el: CompactSnapshotElement): string {
  if (el.tag === "button" || el.role === "button") return "btn";
  if (el.tag === "a" || el.role === "link") return "link";
  if (el.tag === "input") return el.type ? `input:${el.type}` : "input";
  if (el.tag === "textarea") return "textarea";
  if (el.tag === "select") return "select";
  return el.role || el.tag;
}

/**
 * Converts a verbose browser observation into a compact single-line DSL
 * capped at <=35 viewport elements, <=800 char text, and <1,800 chars total.
 */
export function formatCompactBrowserSnapshot(input: CompactSnapshotInput): string {
  // Prioritize visible interactive elements inside viewport & with readable labels
  const ranked = [...(input.elements || [])]
    .filter((el) => el.y >= 0 && el.x >= 0)
    .sort((a, b) => {
      const aPrimary =
        a.tag === "input" || a.tag === "textarea" || a.tag === "button" || a.role === "button"
          ? 0
          : 1;
      const bPrimary =
        b.tag === "input" || b.tag === "textarea" || b.tag === "button" || b.role === "button"
          ? 0
          : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;
      const aInFold = a.y <= 700 ? 0 : 1;
      const bInFold = b.y <= 700 ? 0 : 1;
      if (aInFold !== bInFold) return aInFold - bInFold;
      return a.id - b.id;
    })
    .slice(0, 35);

  const elLines = ranked.map((el) => {
    const label = el.label.replace(/"/g, "'").replace(/\s+/g, " ").trim().slice(0, 44);
    return `[${el.id}] ${formatTagKind(el)} "${label}" @(${el.x},${el.y})${
      el.disabled ? " [disabled]" : ""
    }`;
  });

  const tabsLine =
    input.tabs && input.tabs.length > 1
      ? `Tabs(${input.tabs.length}): ${input.tabs
          .slice(0, 5)
          .map((t) => `${t.active ? "*" : ""}[${t.index}] ${t.title.slice(0, 22)}`)
          .join(" | ")}`
      : "";

  const compactText = compactVisiblePageText(input.visibleText, 760);
  const header = `URL: ${input.url}\nTitle: ${(input.title || "").slice(0, 80)}${
    tabsLine ? `\n${tabsLine}` : ""
  }\nElements(${input.elements.length}, showing ${ranked.length}):\n${elLines.join("\n")}`;

  const remaining = Math.max(0, 1740 - header.length - 12);
  const textBlock =
    remaining > 60 && compactText
      ? `\nText: ${compactText.slice(0, remaining)}`
      : "";

  return clampToolOutput(`${header}${textBlock}`, 1800);
}

/**
 * Smart head+tail clamp ensuring single tool outputs stay strictly <= maxChars (1,800)
 * while preserving trailing error lines / verdicts.
 */
export function clampToolOutput(raw: string, maxChars = 1800): string {
  const str = (raw || "").trim();
  if (str.length <= maxChars) return str;
  const tailLen = Math.min(560, Math.floor(maxChars * 0.34));
  const headLen = maxChars - tailLen - 24;
  return `${str.slice(0, headLen)}\n...[truncated]...\n${str.slice(-tailLen)}`;
}

const PRUNABLE_LARGE_TOOLS = new Set([
  "browser_snapshot",
  "browser_observe",
  "browser_navigate",
  "browser_tabs",
  "browser_scroll",
  "browser_read_page",
  "mouse_click",
  "mouse_double_click",
  "mouse_scroll",
  "keyboard_type",
  "keyboard_hotkey",
  "keyboard_paste",
  "browser_click",
  "browser_type",
  "browser_press_key",
  "check_inbox_emails",
  "read_gmail",
  "fetch_coding_problem",
  "fetch_gfg_problem",
  "pull_coding_stats",
]);

function summarizeCollapsedTool(toolName: string, content: string): string {
  if (content.startsWith("[pruned ")) return content;
  const urlMatch = content.match(/(?:URL:|"url":\s*")([^\s"\n]+)/i);
  const elsMatch = content.match(/Elements\((\d+)/i);
  if (urlMatch || elsMatch || toolName.startsWith("browser_") || toolName.startsWith("mouse_")) {
    const shortUrl = (urlMatch?.[1] || "active-tab").replace(/^https?:\/\//, "").slice(0, 48);
    const els = elsMatch?.[1] ? ` (${elsMatch[1]} els)` : "";
    return `[pruned ${toolName}: ${shortUrl}${els}]`;
  }
  const firstLine = content.replace(/\s+/g, " ").trim().slice(0, 90);
  return `[pruned ${toolName}: ${firstLine}]`;
}

/**
 * Compacts agent message history before every LLM request:
 * - Preserves `messages[0]` (static system prompt) untouched byte-for-byte.
 * - Keeps ONLY the latest tool payload per large-observation tool; collapses older ones to 1-line digests.
 * - Clamps every tool payload to <= 1,800 chars.
 * - Strips stale base64 screenshots from older multimodal messages.
 */
export function compactMessages(messages: unknown[]): unknown[] {
  const toolNameByCallId = new Map<string, string>();
  const toolIndices: number[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i] as {
      role?: string;
      tool_call_id?: string;
      tool_calls?: Array<{ id?: string; function?: { name?: string } }>;
    };
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls) {
        if (tc.id && tc.function?.name) {
          toolNameByCallId.set(tc.id, tc.function.name);
        }
      }
    }
    if (msg.role === "tool") {
      toolIndices.push(i);
    }
  }

  // Keep only the latest tool result in full (plus any immediate non-large result right after it)
  const latestToolIdx = toolIndices.length > 0 ? toolIndices[toolIndices.length - 1] : -1;

  // Also track the last multi-modal image index so older screenshots are stripped
  let latestImageMsgIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as { content?: unknown };
    if (
      Array.isArray(msg.content) &&
      msg.content.some((p) => (p as { type?: string })?.type === "image_url")
    ) {
      latestImageMsgIdx = i;
      break;
    }
  }

  return messages.map((raw, idx) => {
    // Keep index 0 (static system prompt) completely untouched for prefix cache stability
    if (idx === 0) return raw;

    const msg = raw as {
      role?: string;
      tool_call_id?: string;
      content?: unknown;
    };

    if (msg.role === "tool") {
      const rawText =
        typeof msg.content === "string"
          ? msg.content
          : JSON.stringify(msg.content ?? "");
      const toolName = (msg.tool_call_id && toolNameByCallId.get(msg.tool_call_id)) || "tool";
      const isOlderTurn = idx < latestToolIdx;
      const shouldCollapse =
        isOlderTurn &&
        (PRUNABLE_LARGE_TOOLS.has(toolName) || rawText.length > 420);

      return {
        ...msg,
        content: shouldCollapse
          ? summarizeCollapsedTool(toolName, rawText)
          : clampToolOutput(rawText, 1800),
      };
    }

    if (Array.isArray(msg.content) && idx < latestImageMsgIdx) {
      return {
        ...msg,
        content: msg.content.map((part) => {
          const p = part as { type?: string };
          return p?.type === "image_url"
            ? { type: "text", text: "[pruned older screenshot]" }
            : part;
        }),
      };
    }

    return raw;
  });
}
