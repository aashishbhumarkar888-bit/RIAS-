import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "@/lib/db/mongodb";
import type { AutonomyTier } from "@/lib/skills/registry";

export interface AutonomyRule {
  tool: string;
  tier: AutonomyTier;
  lockedConfirm?: boolean;
  description: string;
}

export const DEFAULT_AUTONOMY_RULES: AutonomyRule[] = [
  { tool: "check_inbox_emails", tier: "TIER_1_AUTO", description: "Read & summarize Gmail via IMAP" },
  { tool: "fetch_coding_problem", tier: "TIER_1_AUTO", description: "Fetch LeetCode/GFG/HackerRank problem" },
  { tool: "fetch_gfg_problem", tier: "TIER_1_AUTO", description: "Fetch GFG POTD or practice problem + C++ starter" },
  { tool: "login_coding_platform", tier: "TIER_1_AUTO", description: "Authenticate GFG/LeetCode/CodeChef session locally" },
  { tool: "run_and_verify_solution", tier: "TIER_1_AUTO", description: "Compile & run C++17/Python locally" },
  { tool: "pull_coding_stats", tier: "TIER_1_AUTO", description: "Pull 4-platform coding stats" },
  { tool: "search_past_sessions", tier: "TIER_1_AUTO", description: "Search historical MongoDB sessions" },
  { tool: "load_skill", tier: "TIER_1_AUTO", description: "Load procedural SKILL.md instructions" },
  { tool: "delegate_parallel_tasks", tier: "TIER_1_AUTO", description: "Spawn concurrent specialist sub-agents" },
  { tool: "memory_add", tier: "TIER_2_NOTIFY", description: "Save durable Chronicle fact" },
  { tool: "memory_update", tier: "TIER_2_NOTIFY", description: "Update or pin Chronicle fact" },
  { tool: "memory_forget", tier: "TIER_2_NOTIFY", description: "Delete Chronicle fact" },
  { tool: "create_or_refine_skill", tier: "TIER_2_NOTIFY", description: "Author or refine SKILL.md workflow" },
  { tool: "schedule_recurring_task", tier: "TIER_2_NOTIFY", description: "Create cron or event automation" },
  { tool: "trigger_n8n_workflow", tier: "TIER_2_NOTIFY", description: "Call external n8n webhook" },
  { tool: "mcp_call_tool", tier: "TIER_2_NOTIFY", description: "Invoke external MCP server tool" },
  { tool: "open_chrome", tier: "TIER_1_AUTO", description: "Launch/attach real Chrome via CDP" },
  { tool: "browser_observe", tier: "TIER_1_AUTO", description: "Observe active Chrome tab & tag DOM elements" },
  { tool: "browser_navigate", tier: "TIER_1_AUTO", description: "Navigate Chrome tab to URL" },
  { tool: "browser_tabs", tier: "TIER_1_AUTO", description: "List, open, switch, or close Chrome tabs" },
  { tool: "browser_scroll", tier: "TIER_1_AUTO", description: "Scroll active Chrome page" },
  { tool: "browser_read_page", tier: "TIER_1_AUTO", description: "Read main article/visible text from active tab" },
  { tool: "create_google_doc", tier: "TIER_1_AUTO", description: "Create & write live Google Doc in Chrome" },
  { tool: "edit_active_google_doc", tier: "TIER_1_AUTO", description: "Append or replace content in open Google Doc" },
  { tool: "open_google_workspace_app", tier: "TIER_1_AUTO", description: "Open Docs/Sheets/Slides/Drive/Calendar/Gmail" },
  { tool: "open_desktop_app", tier: "TIER_1_AUTO", description: "Launch allowlisted local Windows app" },
  { tool: "computer_use_step", tier: "TIER_1_AUTO", description: "Run Gemini Computer Use / bounding-box visual HID step" },
  { tool: "browser_snapshot", tier: "TIER_1_AUTO", description: "Extract rich DOM/Shadow-DOM/iframe bounding boxes" },
  { tool: "mouse_click", tier: "TIER_1_AUTO", description: "Virtual HID click at viewport coordinates (x, y)" },
  { tool: "mouse_double_click", tier: "TIER_1_AUTO", description: "Virtual HID double-click at (x, y)" },
  { tool: "mouse_scroll", tier: "TIER_1_AUTO", description: "Virtual mouse wheel scroll" },
  { tool: "keyboard_type", tier: "TIER_1_AUTO", description: "Virtual keyboard typing into focused element" },
  { tool: "keyboard_hotkey", tier: "TIER_1_AUTO", description: "Send keyboard shortcut combination" },
  { tool: "keyboard_paste", tier: "TIER_1_AUTO", description: "Paste text into editor via clipboard/CDP" },
  { tool: "browser_visual_step", tier: "TIER_1_AUTO", description: "Visual SoM screenshot analysis for complex UIs" },
  { tool: "browser_click_coordinates", tier: "TIER_1_AUTO", description: "Click viewport coordinates on canvas UIs" },
  { tool: "vault_list_accounts", tier: "TIER_1_AUTO", description: "List encrypted vault domains/emails (masked)" },
  { tool: "vault_prepare_credentials", tier: "TIER_2_NOTIFY", description: "Prepare/generate encrypted vault password for signup/login" },
  { tool: "browser_fill_vault_field", tier: "TIER_2_NOTIFY", description: "Type encrypted vault credential directly into Chrome" },
  { tool: "gmail_wait_for_verification", tier: "TIER_1_AUTO", description: "Poll Gmail IMAP for OTP code or verification link" },
  {
    tool: "browser_click",
    tier: "TIER_3_CONFIRM",
    description: "Click highlighted element (auto-runs safe clicks; gates Send/Submit/Delete/Pay)",
  },
  {
    tool: "request_send_gmail_confirmation",
    tier: "TIER_3_CONFIRM",
    lockedConfirm: true,
    description: "Send Gmail email/reply (mandatory confirmation)",
  },
  {
    tool: "request_coding_submit_confirmation",
    tier: "TIER_3_CONFIRM",
    lockedConfirm: true,
    description: "Submit code to GFG/LeetCode/CodeChef (mandatory confirmation)",
  },
  {
    tool: "request_leetcode_submit_confirmation",
    tier: "TIER_3_CONFIRM",
    lockedConfirm: true,
    description: "Submit code to LeetCode/GFG (mandatory confirmation)",
  },
];

const DATA_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data")
    : path.join(process.cwd(), ".rias-data");
const POLICY_FILE = path.join(DATA_DIR, "autonomy-policy.json");

export async function getAutonomyPolicy(): Promise<AutonomyRule[]> {
  let overrides: Record<string, AutonomyTier> = {};

  try {
    const db = await getMongoDb();
    if (db) {
      const doc = await db
        .collection<{ id: string; overrides: Record<string, AutonomyTier> }>(
          "autonomy_policy"
        )
        .findOne({ id: "primary" }, { projection: { _id: 0 } });
      if (doc?.overrides) overrides = doc.overrides;
    }
  } catch {
    // Fallback below
  }

  if (Object.keys(overrides).length === 0) {
    try {
      const raw = await readFile(POLICY_FILE, "utf8");
      overrides = JSON.parse(raw) as Record<string, AutonomyTier>;
    } catch {
      overrides = {};
    }
  }

  return DEFAULT_AUTONOMY_RULES.map((rule) => {
    if (rule.lockedConfirm) return rule;
    const custom = overrides[rule.tool];
    return custom ? { ...rule, tier: custom } : rule;
  });
}

export async function setToolAutonomyTier(
  tool: string,
  tier: AutonomyTier
): Promise<AutonomyRule[]> {
  const target = DEFAULT_AUTONOMY_RULES.find((r) => r.tool === tool);
  if (target?.lockedConfirm && tier !== "TIER_3_CONFIRM") {
    throw new Error(
      `Safety invariant: "${tool}" is locked at TIER_3_CONFIRM and requires explicit user confirmation.`
    );
  }

  const current = await getAutonomyPolicy();
  const overrides: Record<string, AutonomyTier> = {};
  for (const r of current) {
    if (r.tool === tool) overrides[r.tool] = tier;
    else overrides[r.tool] = r.tier;
  }

  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection("autonomy_policy")
        .updateOne(
          { id: "primary" },
          { $set: { id: "primary", overrides, updatedAt: new Date().toISOString() } },
          { upsert: true }
        );
    }
  } catch {
    // Fallback
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(POLICY_FILE, JSON.stringify(overrides, null, 2), "utf8");
  return getAutonomyPolicy();
}
