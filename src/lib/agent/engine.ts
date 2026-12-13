import {
  appendConversationTurn,
  createPendingConfirmation,
  getCreatorProfile,
  learnFromUserUtterance,
  loadPersistentMemory,
  updateSessionSummary,
  upsertOngoingTask,
  type PendingConfirmation,
} from "@/lib/db/rias-repo";
import {
  buildProviderCandidates,
  callAutoRoutedStreamingTurn,
} from "@/lib/ai/provider-router";
import { callMcpTool, listMcpServerTools } from "@/lib/integrations/mcp-client";
import { triggerN8nWorkflow } from "@/lib/integrations/n8n-bridge";
import {
  addChronicleFact,
  forgetChronicleFact,
  listChronicles,
  listProjectContexts,
  searchPastSessions,
  selectRelevantChronicles,
  updateChronicleFact,
  type ChronicleCategory,
} from "@/lib/memory/chronicles";
import { loadSoulContract } from "@/lib/memory/soul";
import {
  createScheduledJob,
  ensureProactiveDaemonRunning,
} from "@/lib/scheduler/daemon";
import { scrapeTargetSite } from "@/lib/scraper";
import {
  createOrRefineSkill,
  listSkillSummaries,
  loadSkillInstructions,
  type AutonomyTier,
} from "@/lib/skills/registry";
import {
  vaultListAccounts,
  vaultPrepareCredentials,
} from "@/lib/security/vault";
import {
  browserFillVaultField,
  gmailWaitForVerification,
  waitForHumanCheckpoint,
} from "./account-operator";
import { runAutoReviewCheck, type SensitiveActionKind } from "./auto-review";
import {
  browserClick,
  browserClickCoordinates,
  browserNavigate,
  browserObserve,
  browserPressKey,
  browserReadPage,
  browserScreenshot,
  browserScroll,
  browserTabs,
  browserType,
  browserVisualStep,
  openChrome,
  screenVisionInspect,
  toCompactSnapshotText,
} from "./browser-operator";
import {
  getActiveChromePage,
  getCachedActiveChromeUrl,
  getComputerControlState,
  resetMissionControlFlags,
} from "./chrome-cdp";
import { runComputerUseStep } from "./computer-use";
import { clampToolOutput, compactMessages } from "./context-compactor";
import { tryDeterministicFastPath } from "./fast-path";
import {
  extractRequiredOutcomes,
  verifyGoalCompletion,
  type ExecutedToolEvidence,
} from "./goal-verifier";
import { startScreenWatcherLoop } from "./screen-watcher";
import { resolveToolPacks } from "./tool-packs";
import {
  hidHotkey,
  hidPasteText,
  hidScroll,
  hidType,
} from "./virtual-hid";
import {
  createMissionRecord,
  updateMissionRecord,
  type MissionStepItem,
} from "./mission-runner";
import {
  ensurePlatformSession,
  solveAndSubmitPotd,
  type CodingPlatformId,
} from "./browser-submitter";
import {
  fetchGfgProblem,
  fetchLeetCodeProblem,
  fetchWebProblemPage,
  openUrlInLocalBrowser,
  runAndVerifyCodingSolution,
} from "./coding-tools";
import {
  createGoogleDoc,
  editActiveGoogleDoc,
  openGoogleWorkspaceApp,
} from "./google-docs-operator";
import { openDesktopApp, type DesktopAppId } from "./os-launcher";
import { pullAllCodingStats } from "./coding-stats";
import { readGmailInbox } from "./gmail-tools";
import type { ImapConfig } from "./imap-client";
import { appendAgentNote, loadAgentState } from "./streak-store";
import {
  runParallelSubAgents,
  type SubAgentResult,
  type SubAgentTaskInput,
} from "./subagents";
import {
  listWorkspaceDir,
  readWorkspaceFile,
  runLocalPowerShell,
  writeWorkspaceFile,
} from "./system-tools";

export type AgentEvent =
  | { type: "status"; message: string }
  | { type: "text_delta"; delta: string }
  | {
      type: "tool_call";
      id: string;
      tool: string;
      args: Record<string, unknown>;
    }
  | {
      type: "tool_result";
      id: string;
      tool: string;
      ok: boolean;
      summary: string;
      data?: unknown;
    }
  | {
      type: "skill_loaded";
      name: string;
      version: number;
    }
  | {
      type: "autonomy_gate";
      tool: string;
      tier: AutonomyTier;
      summary: string;
    }
  | {
      type: "subagent_start";
      role: string;
      objective: string;
    }
  | {
      type: "subagent_done";
      result: SubAgentResult;
    }
  | {
      type: "confirmation_required";
      confirmation: PendingConfirmation;
    }
  | {
      type: "auto_review";
      action: SensitiveActionKind;
      verdict: "safe" | "blocked" | "requires_confirmation";
      reason: string;
    }
  | {
      type: "human_checkpoint";
      reason: string;
    }
  | {
      type: "mission_plan";
      missionId: string;
      steps: MissionStepItem[];
    }
  | {
      type: "step_start";
      missionId: string;
      index: number;
      title: string;
    }
  | {
      type: "step_done";
      missionId: string;
      index: number;
      title: string;
      ok: boolean;
    }
  | {
      type: "visual_state";
      mode: "hollow_purple" | "color" | "multiply" | "reset";
      color?: string;
      circleCount?: number;
    }
  | {
      type: "usage";
      promptTokens: number;
      cachedTokens: number;
      cacheHitPct: number;
      completionTokens: number;
      fastPathSavedTokens: number;
      modelUsed: string;
      packs?: string[];
    }
  | {
      type: "final";
      reply: string;
      modelUsed: string;
      streakDays: number;
    };

export interface AgentRunOptions {
  goal: string;
  channel?: "voice" | "console";
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  groqApiKey?: string;
  overrideKeys?: {
    groq?: string;
    openai?: string;
    gemini?: string;
    zai?: string;
  };
  imapOverride?: Partial<ImapConfig>;
  allowSampleInbox?: boolean;
  onEvent: (event: AgentEvent) => void;
}

// Tool schemas are now dynamically routed from src/lib/agent/tool-packs.ts

async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: {
    originalGoal: string;
    activeMissionId?: string;
    onMissionId?: (id: string) => void;
    overrideKeys?: {
      groq?: string;
      openai?: string;
      gemini?: string;
      zai?: string;
    };
    imapOverride?: Partial<ImapConfig>;
    allowSampleInbox?: boolean;
    onEvent: (event: AgentEvent) => void;
  }
): Promise<{ ok: boolean; summary: string; data: unknown }> {
  try {
    switch (name) {
      case "load_skill": {
        const skill = await loadSkillInstructions(String(args.name || ""));
        if (!skill) {
          return {
            ok: false,
            summary: `Skill "${String(args.name)}" not found.`,
            data: { error: "SKILL_NOT_FOUND" },
          };
        }
        ctx.onEvent({
          type: "skill_loaded",
          name: skill.name,
          version: skill.version,
        });
        return {
          ok: true,
          summary: `Loaded skill "${skill.name}" v${skill.version} (${skill.autonomy_tier})`,
          data: skill,
        };
      }

      case "create_or_refine_skill": {
        const saved = await createOrRefineSkill({
          name: String(args.name || ""),
          description: args.description ? String(args.description) : undefined,
          triggers: Array.isArray(args.triggers)
            ? args.triggers.map(String)
            : undefined,
          autonomy_tier: args.autonomy_tier as AutonomyTier | undefined,
          instructions: String(args.instructions || ""),
          changelogNote: args.changelogNote
            ? String(args.changelogNote)
            : undefined,
        });
        return {
          ok: true,
          summary: `Saved skill "${saved.name}" v${saved.version}`,
          data: saved,
        };
      }

      case "memory_add": {
        const fact = await addChronicleFact({
          category: (args.category as ChronicleCategory) || "preference",
          content: String(args.content || ""),
          pinned: Boolean(args.pinned),
          source_session_id: `session-${new Date().toISOString().slice(0, 10)}`,
        });
        return {
          ok: true,
          summary: `Stored Chronicle [${fact.category}]: "${fact.content.slice(0, 60)}"`,
          data: fact,
        };
      }

      case "memory_update": {
        const updated = await updateChronicleFact(String(args.id || ""), {
          ...(args.content ? { content: String(args.content) } : {}),
          ...(args.pinned !== undefined ? { pinned: Boolean(args.pinned) } : {}),
        });
        return {
          ok: Boolean(updated),
          summary: updated
            ? `Updated Chronicle ${updated.id}`
            : "Chronicle fact not found",
          data: updated || { error: "NOT_FOUND" },
        };
      }

      case "memory_forget": {
        const ok = await forgetChronicleFact(String(args.idOrMatch || ""));
        return {
          ok,
          summary: ok ? "Removed Chronicle memory." : "No matching memory found.",
          data: { removed: ok },
        };
      }

      case "search_past_sessions": {
        const matches = await searchPastSessions(
          String(args.query || ""),
          Math.min(12, Math.max(1, Number(args.limit || 8)))
        );
        return {
          ok: true,
          summary: `Found ${matches.length} past conversation matches`,
          data: { matches },
        };
      }

      case "delegate_parallel_tasks": {
        const tasks = Array.isArray(args.tasks)
          ? (args.tasks as SubAgentTaskInput[])
          : [];
        if (tasks.length === 0) {
          return {
            ok: false,
            summary: "No sub-agent tasks provided.",
            data: { error: "EMPTY_TASKS" },
          };
        }
        const results = await runParallelSubAgents({
          overrideKeys: ctx.overrideKeys,
          tasks,
          toolContextSummary: String(
            args.contextSummary || "RIAS OS v4.0 on Windows (Aashish Bhumarkar)"
          ),
          onStart: (task) =>
            ctx.onEvent({
              type: "subagent_start",
              role: task.role,
              objective: task.objective,
            }),
          onDone: (result) =>
            ctx.onEvent({
              type: "subagent_done",
              result,
            }),
        });
        return {
          ok: results.some((r) => r.ok),
          summary: `Completed ${results.length} parallel sub-agents (${results.filter((r) => r.ok).length} succeeded)`,
          data: { results },
        };
      }

      case "schedule_recurring_task": {
        const job = await createScheduledJob({
          name: String(args.name || "Scheduled Task"),
          description: String(args.description || ""),
          kind:
            (args.kind as "cron_daily" | "interval" | "event_poller") ||
            "cron_daily",
          scheduleLabel: String(args.scheduleLabel || "Daily"),
          hourIst: args.hourIst !== undefined ? Number(args.hourIst) : undefined,
          minuteIst:
            args.minuteIst !== undefined ? Number(args.minuteIst) : undefined,
          intervalMinutes:
            args.intervalMinutes !== undefined
              ? Number(args.intervalMinutes)
              : undefined,
          autonomyTier: "TIER_2_NOTIFY",
          actionType: "custom_prompt",
          customPrompt: args.customPrompt ? String(args.customPrompt) : undefined,
          enabled: true,
        });
        return {
          ok: true,
          summary: `Scheduled "${job.name}" (${job.scheduleLabel})`,
          data: job,
        };
      }

      case "solve_and_submit_potd": {
        const platform = (args.platform === "gfg" ? "gfg" : "leetcode") as "leetcode" | "gfg";
        const code = String(args.code || "");
        const problemUrl = args.problemUrl ? String(args.problemUrl) : undefined;
        const title = args.title ? String(args.title) : undefined;
        const autoSubmitIfConfirmed = Boolean(args.autoSubmitIfConfirmed);

        const res = await solveAndSubmitPotd({
          platform,
          code,
          title,
          problemUrl,
          autoSubmitIfConfirmed,
          onStatus: (msg) => ctx.onEvent({ type: "status", message: msg }),
        });

        if (res.ok && !autoSubmitIfConfirmed && res.status === "awaiting_user_confirmation") {
          const confirmation = await createPendingConfirmation(
            "submit_coding",
            `Verified ${platform.toUpperCase()} "${res.title}" (C++17 compiled & sample tests run) — confirm final Submit`,
            {
              platform,
              title: res.title,
              problemUrl: res.problemUrl,
              language: "cpp17",
              code,
            }
          );
          ctx.onEvent({
            type: "autonomy_gate",
            tool: "solve_and_submit_potd",
            tier: "TIER_3_CONFIRM",
            summary: confirmation.summary,
          });
          ctx.onEvent({ type: "confirmation_required", confirmation });
          return {
            ok: true,
            summary: res.message,
            data: { ...res, confirmation },
          };
        }

        return {
          ok: res.ok,
          summary: res.message,
          data: res,
        };
      }

      case "screen_vision_inspect": {
        const question = args.question ? String(args.question) : undefined;
        const res = await screenVisionInspect(question, ctx.overrideKeys);
        return {
          ok: res.ok,
          summary: `[${res.modelUsed}] ${res.summary.slice(0, 140)}`,
          data: `${res.summary}\n${res.compactDom}`,
        };
      }

      case "login_coding_platform":
      case "ensure_platform_session": {
        const platform = (args.platform as CodingPlatformId) || "gfg";
        const targetUrl = args.targetUrl ? String(args.targetUrl) : undefined;
        const sessionRes = await ensurePlatformSession(platform, {
          targetUrl,
          onStatus: (msg) => ctx.onEvent({ type: "status", message: msg }),
        });
        return {
          ok: sessionRes.authenticated,
          summary: sessionRes.message,
          data: {
            platform,
            authenticated: sessionRes.authenticated,
            status: sessionRes.status,
            message: sessionRes.message,
          },
        };
      }

      case "fetch_gfg_problem": {
        const queryOrUrl = String(args.problemUrlOrQuery || args.queryOrUrl || "");
        const details = await fetchGfgProblem(queryOrUrl);
        return {
          ok: true,
          summary: `Fetched GFG "${details.title}" (${details.difficulty})`,
          data: details,
        };
      }

      case "fetch_coding_problem": {
        const platform =
          (args.platform as "leetcode" | "gfg" | "hackerrank") || "leetcode";
        const queryOrUrl = String(
          args.slug || args.problemUrlOrQuery || args.queryOrUrl || ""
        );
        const details =
          platform === "leetcode"
            ? await fetchLeetCodeProblem(queryOrUrl)
            : platform === "gfg"
              ? await fetchGfgProblem(queryOrUrl)
              : await fetchWebProblemPage(platform, queryOrUrl);
        return {
          ok: true,
          summary: `Fetched ${details.platform.toUpperCase()} "${details.title}" (${details.difficulty})`,
          data: details,
        };
      }

      case "run_and_verify_solution": {
        const langRaw = String(args.language || "cpp17");
        const language =
          langRaw === "python" || langRaw === "javascript" ? langRaw : "cpp17";
        const res = await runAndVerifyCodingSolution({
          platform:
            (args.platform as "leetcode" | "gfg" | "hackerrank") || "leetcode",
          title: String(args.title || "Challenge"),
          difficulty: String(args.difficulty || "Medium"),
          problemUrl: String(args.problemUrl || "https://leetcode.com"),
          language,
          code: String(args.code || ""),
        });
        return {
          ok: res.exitCode === 0,
          summary:
            res.exitCode === 0
              ? `Verified ${language.toUpperCase()} locally (exit 0) • Streak: ${res.streakDays}d`
              : `${language.toUpperCase()} run failed (exit ${res.exitCode})`,
          data: {
            ...res,
            passed: res.exitCode === 0,
            verified: res.exitCode === 0,
          },
        };
      }

      case "request_coding_submit_confirmation":
      case "request_leetcode_submit_confirmation": {
        const platform = String(args.platform || "gfg");
        const title = String(args.title || "Challenge");
        const problemUrl = String(args.problemUrl || "");
        const language = String(args.language || "cpp17");
        const code = String(args.code || "");
        const review = await runAutoReviewCheck({
          originalUserGoal: ctx.originalGoal,
          action: "submit_coding_solution",
          proposedSummary: `Submit ${language} solution for "${title}" on ${platform}`,
          targetUrlOrRecipient: problemUrl,
        });
        ctx.onEvent({
          type: "auto_review",
          action: review.action,
          verdict: review.verdict,
          reason: review.reason,
        });
        if (review.verdict === "blocked") {
          return {
            ok: false,
            summary: review.reason,
            data: { blockedByAutoReview: true, review },
          };
        }
        const confirmation = await createPendingConfirmation(
          "submit_coding",
          `Compile, test & submit ${language.toUpperCase()} solution for "${title}" on ${platform.toUpperCase()}`,
          { platform, title, problemUrl, language, code }
        );
        ctx.onEvent({
          type: "autonomy_gate",
          tool: "request_coding_submit_confirmation",
          tier: "TIER_3_CONFIRM",
          summary: confirmation.summary,
        });
        ctx.onEvent({ type: "confirmation_required", confirmation });
        return {
          ok: true,
          summary: `Queued browser submission confirmation for "${title}" on ${platform.toUpperCase()} (${confirmation.id})`,
          data: { status: "awaiting_user_confirmation", confirmation },
        };
      }

      case "pull_coding_stats": {
        const snapshot = await pullAllCodingStats({
          leetcode: args.leetcode ? String(args.leetcode) : undefined,
          gfg: args.gfg ? String(args.gfg) : undefined,
          codechef: args.codechef ? String(args.codechef) : undefined,
          hackerrank: args.hackerrank ? String(args.hackerrank) : undefined,
        });
        const linkedCount = snapshot.platforms.filter((p) => p.ok).length;
        return {
          ok: true,
          summary: `Pulled ${linkedCount}/4 coding profiles (${snapshot.combinedSolved} combined solved)`,
          data: snapshot,
        };
      }

      case "get_streak_status": {
        const state = await loadAgentState();
        return {
          ok: true,
          summary: `Streak: ${state.streakDays} days (${state.solvedHistory.length} solved)`,
          data: state,
        };
      }

      case "check_inbox_emails":
      case "read_gmail": {
        const limit = Math.min(15, Math.max(1, Number(args.limit || 8)));
        try {
          const inbox = await readGmailInbox(ctx.imapOverride, limit);
          return {
            ok: true,
            summary: `Scanned ${inbox.emails.length} recent Gmail messages (${inbox.unreadCount} unread)`,
            data: inbox,
          };
        } catch (err) {
          if (ctx.allowSampleInbox) {
            return {
              ok: true,
              summary: "Loaded sample inbox alerts",
              data: {
                sampleMode: true,
                unreadCount: 1,
                emails: [
                  {
                    seq: 1,
                    unread: true,
                    from: "NERDCONF Bengaluru <team@nerdconf.org>",
                    subject: "[Action Required] Confirm Check-in",
                    date: "2026-12-09",
                    snippet: "Confirm repo before Friday.",
                  },
                ],
              },
            };
          }
          const msg =
            err instanceof Error ? err.message : "Gmail IMAP check failed.";
          return { ok: false, summary: msg, data: { error: msg } };
        }
      }

      case "request_send_gmail_confirmation": {
        const to = String(args.to || "");
        const subject = String(args.subject || "");
        const body = String(args.body || "");
        const review = await runAutoReviewCheck({
          originalUserGoal: ctx.originalGoal,
          action: "send_gmail",
          proposedSummary: `Send Gmail to ${to} with subject "${subject}"`,
          targetUrlOrRecipient: to,
          untrustedContextExcerpt: body.slice(0, 400),
        });
        ctx.onEvent({
          type: "auto_review",
          action: review.action,
          verdict: review.verdict,
          reason: review.reason,
        });
        if (review.verdict === "blocked") {
          return {
            ok: false,
            summary: review.reason,
            data: { blockedByAutoReview: true, review },
          };
        }
        const confirmation = await createPendingConfirmation(
          "send_gmail",
          `Send email to ${to} — Subject: "${subject}"`,
          { to, subject, body }
        );
        ctx.onEvent({
          type: "autonomy_gate",
          tool: name,
          tier: "TIER_3_CONFIRM",
          summary: confirmation.summary,
        });
        ctx.onEvent({ type: "confirmation_required", confirmation });
        return {
          ok: true,
          summary: `Drafted Gmail to ${to} — awaiting confirmation (${confirmation.id})`,
          data: { status: "awaiting_user_confirmation", confirmation },
        };
      }

      case "mcp_list_tools": {
        const res = await listMcpServerTools(
          args.serverName ? String(args.serverName) : undefined
        );
        return {
          ok: true,
          summary: `MCP servers=${res.servers.length}, tools=${res.tools.length}`,
          data: res,
        };
      }

      case "mcp_call_tool": {
        const res = await callMcpTool({
          serverName: String(args.serverName || ""),
          toolName: String(args.toolName || ""),
          args: (args.args as Record<string, unknown>) || {},
        });
        return {
          ok: true,
          summary: `Executed MCP ${String(args.serverName)}.${String(args.toolName)}`,
          data: res,
        };
      }

      case "trigger_n8n_workflow": {
        const res = await triggerN8nWorkflow({
          workflowSlugOrUrl: String(args.workflowSlugOrUrl || ""),
          payload: (args.payload as Record<string, unknown>) || {},
        });
        return {
          ok: true,
          summary: `Triggered n8n workflow (${res.status})`,
          data: res,
        };
      }

      case "track_task": {
        const tasks = await upsertOngoingTask(
          String(args.title || ""),
          args.status === "completed" ? "completed" : "active"
        );
        return {
          ok: true,
          summary: `Updated task "${String(args.title)}" -> ${String(args.status)}`,
          data: { ongoingTasks: tasks },
        };
      }

      case "open_in_browser": {
        const msg = await openUrlInLocalBrowser(String(args.url || ""));
        return { ok: true, summary: msg, data: { message: msg } };
      }

      case "open_chrome": {
        ctx.onEvent({ type: "visual_state", mode: "color", color: "#dc143c" });
        ctx.onEvent({ type: "status", message: "Opening Chrome via CDP (port 9222)..." });
        const res = await openChrome(args.url ? String(args.url) : undefined);
        return {
          ok: res.ok,
          summary: `${res.browserLabel} ready at ${res.observation.url} (${res.observation.elements.length} elements tagged)`,
          data: toCompactSnapshotText(res.observation),
        };
      }

      case "browser_observe": {
        const withVision = Boolean(args.withVision);
        ctx.onEvent({ type: "status", message: "Observing active Chrome tab..." });
        const obs = await browserObserve(withVision);
        return {
          ok: true,
          summary: `Observed "${obs.title}" (${obs.elements.length} Set-of-Mark elements, ${obs.tabs.length} tabs)`,
          data: toCompactSnapshotText(obs),
        };
      }

      case "browser_visual_step": {
        const subGoal = String(args.goal || ctx.originalGoal);
        ctx.onEvent({
          type: "status",
          message: `Visual Computer Brain analyzing Chrome screenshot...`,
        });
        const res = await browserVisualStep(subGoal, ctx.overrideKeys);
        if (res.requiresConfirmation) {
          const confirmation = await createPendingConfirmation(
            "browser_action",
            res.decisionSummary,
            { description: res.decisionSummary }
          );
          ctx.onEvent({
            type: "autonomy_gate",
            tool: "browser_visual_step",
            tier: "TIER_3_CONFIRM",
            summary: res.decisionSummary,
          });
          ctx.onEvent({ type: "confirmation_required", confirmation });
        }
        return {
          ok: res.ok,
          summary: `[${res.modelUsed}] ${res.decisionSummary}`,
          data: {
            decisionSummary: res.decisionSummary,
            modelUsed: res.modelUsed,
            url: res.observation?.url,
            title: res.observation?.title,
            elements: res.observation?.elements.slice(0, 40),
          },
        };
      }

      case "browser_click_coordinates": {
        const x = Number(args.x || 0);
        const y = Number(args.y || 0);
        const description = String(args.description || "");
        const res = await browserClickCoordinates(x, y, description);
        return {
          ok: res.ok,
          summary: res.message,
          data: res.observation || res,
        };
      }

      case "vault_list_accounts": {
        const accounts = await vaultListAccounts();
        return {
          ok: true,
          summary: `Vault has ${accounts.length} encrypted domain account(s)`,
          data: { accounts },
        };
      }

      case "vault_prepare_credentials": {
        const domain = String(args.domain || "");
        const res = await vaultPrepareCredentials(
          domain,
          args.email ? String(args.email) : undefined,
          args.username ? String(args.username) : undefined
        );
        return {
          ok: true,
          summary: `Vault ${res.status} credentials for ${res.domain} (${res.email})`,
          data: res,
        };
      }

      case "browser_fill_vault_field": {
        const elementId = Number(args.elementId || 0);
        const domain = String(args.domain || "");
        const field =
          args.field === "email" || args.field === "username"
            ? args.field
            : "password";
        const res = await browserFillVaultField(elementId, domain, field);
        return {
          ok: res.ok,
          summary: res.message,
          data: res,
        };
      }

      case "gmail_wait_for_verification": {
        const senderOrDomain = String(args.senderOrDomain || "");
        const timeoutSec = args.timeoutSec ? Number(args.timeoutSec) : 90;
        ctx.onEvent({
          type: "status",
          message: `Polling Gmail for OTP / verification email from ${senderOrDomain}...`,
        });
        const res = await gmailWaitForVerification(
          senderOrDomain,
          timeoutSec,
          ctx.imapOverride
        );
        return {
          ok: res.found,
          summary: res.message,
          data: res,
        };
      }

      case "wait_for_human_checkpoint": {
        const reason = String(args.reason || "Complete human verification in Chrome");
        const timeoutSec = args.timeoutSec ? Number(args.timeoutSec) : 120;
        const res = await waitForHumanCheckpoint(reason, timeoutSec, (r) => {
          ctx.onEvent({ type: "human_checkpoint", reason: r });
          ctx.onEvent({ type: "status", message: `Human Checkpoint: ${r}` });
        });
        return {
          ok: res.resumed,
          summary: res.message,
          data: res,
        };
      }

      case "plan_mission_steps": {
        const rawSteps = Array.isArray(args.steps)
          ? args.steps.map((s) => String(s))
          : [];
        if (rawSteps.length > 0) {
          const created = await createMissionRecord(ctx.originalGoal, rawSteps);
          ctx.onMissionId?.(created.id);
          ctx.onEvent({
            type: "mission_plan",
            missionId: created.id,
            steps: created.steps,
          });
          if (created.steps[0]) {
            ctx.onEvent({
              type: "step_start",
              missionId: created.id,
              index: 0,
              title: created.steps[0].title,
            });
          }
          return {
            ok: true,
            summary: `Created ${created.steps.length}-step mission checklist (${created.id})`,
            data: created,
          };
        }
        const mId = String(args.missionId || ctx.activeMissionId || "");
        const doneIdx = Number(args.completeStepIndex ?? -1);
        if (mId && doneIdx >= 0) {
          ctx.onEvent({
            type: "step_done",
            missionId: mId,
            index: doneIdx,
            title: `Step ${doneIdx + 1}`,
            ok: true,
          });
          ctx.onEvent({
            type: "step_start",
            missionId: mId,
            index: doneIdx + 1,
            title: `Step ${doneIdx + 2}`,
          });
          await updateMissionRecord(mId, { currentStepIndex: doneIdx + 1 });
          return {
            ok: true,
            summary: `Completed mission step ${doneIdx + 1}`,
            data: { missionId: mId, nextStepIndex: doneIdx + 1 },
          };
        }
        return { ok: false, summary: "Provide steps array or completeStepIndex.", data: {} };
      }

      case "browser_navigate": {
        const target = String(args.url || "");
        ctx.onEvent({ type: "status", message: `Navigating Chrome to ${target}...` });
        const res = await browserNavigate(target);
        return {
          ok: res.ok,
          summary: `Navigated to ${res.observation.url} (${res.observation.elements.length} elements tagged)`,
          data: toCompactSnapshotText(res.observation),
        };
      }

      case "browser_tabs": {
        const action = (args.action as "list" | "new" | "switch" | "close") || "list";
        const target = args.target ? String(args.target) : undefined;
        const res = await browserTabs(action, target);
        return {
          ok: res.ok,
          summary: res.message,
          data: res,
        };
      }

      case "browser_click": {
        const elementId = Number(args.elementId || 0);
        const description = String(args.description || "");
        const res = await browserClick(elementId, description);
        if (res.requiresConfirmation) {
          const isSignup = /(sign\s*up|create\s*account|register)/i.test(
            `${res.elementLabel || ""} ${description}`
          );
          const actionKind: SensitiveActionKind = isSignup
            ? "account_signup_submit"
            : "delete_or_publish";
          const review = await runAutoReviewCheck({
            originalUserGoal: ctx.originalGoal,
            action: actionKind,
            proposedSummary: res.message,
            targetUrlOrRecipient: res.url,
          });
          ctx.onEvent({
            type: "auto_review",
            action: review.action,
            verdict: review.verdict,
            reason: review.reason,
          });
          if (review.verdict === "blocked") {
            return {
              ok: false,
              summary: review.reason,
              data: { blockedByAutoReview: true, review },
            };
          }
          const confirmation = await createPendingConfirmation(
            isSignup ? "account_signup" : "browser_action",
            res.message,
            {
              kind: "click",
              elementId,
              description,
              url: res.url,
            }
          );
          ctx.onEvent({
            type: "autonomy_gate",
            tool: "browser_click",
            tier: "TIER_3_CONFIRM",
            summary: res.message,
          });
          ctx.onEvent({ type: "confirmation_required", confirmation });
          return {
            ok: true,
            summary: `Highlighted "${res.elementLabel}" in Chrome — awaiting confirmation (${confirmation.id})`,
            data: { status: "awaiting_user_confirmation", confirmation },
          };
        }
        return {
          ok: res.ok,
          summary: res.message,
          data: res.observation ? toCompactSnapshotText(res.observation) : res,
        };
      }

      case "browser_type": {
        const elementId = Number(args.elementId || 0);
        const text = String(args.text || "");
        const pressEnter = Boolean(args.pressEnter);
        const clearFirst = args.clearFirst !== false;
        const res = await browserType(elementId, text, {
          pressEnter,
          clearFirst,
        });
        if (res.requiresConfirmation) {
          const confirmation = await createPendingConfirmation(
            "browser_action",
            res.message,
            {
              kind: "type",
              elementId,
              text,
              pressEnter,
            }
          );
          ctx.onEvent({
            type: "autonomy_gate",
            tool: "browser_type",
            tier: "TIER_3_CONFIRM",
            summary: res.message,
          });
          ctx.onEvent({ type: "confirmation_required", confirmation });
          return {
            ok: true,
            summary: `Confirmation required for sensitive submit input (${confirmation.id})`,
            data: { status: "awaiting_user_confirmation", confirmation },
          };
        }
        return {
          ok: res.ok,
          summary: res.message,
          data: res.observation ? toCompactSnapshotText(res.observation) : res,
        };
      }

      case "browser_press_key":
      case "keyboard_hotkey": {
        const res = await browserPressKey(String(args.combo || args.keys || "Enter"));
        return {
          ok: res.ok,
          summary: res.message,
          data: res.observation ? toCompactSnapshotText(res.observation) : res,
        };
      }

      case "browser_snapshot": {
        const obs = await browserObserve(false);
        return {
          ok: true,
          summary: `Snapshot "${obs.title}" (${obs.elements.length} bounding-box elements)`,
          data: toCompactSnapshotText(obs),
        };
      }

      case "computer_use_step": {
        const subGoal = String(args.goal || ctx.originalGoal);
        const res = await runComputerUseStep(subGoal);
        if (res.requiresConfirmation) {
          const confirmation = await createPendingConfirmation(
            "browser_action",
            res.actionTaken,
            { description: res.actionTaken }
          );
          ctx.onEvent({
            type: "autonomy_gate",
            tool: "computer_use_step",
            tier: "TIER_3_CONFIRM",
            summary: res.actionTaken,
          });
          ctx.onEvent({ type: "confirmation_required", confirmation });
        }
        return {
          ok: res.ok,
          summary: `[${res.modelUsed}] ${res.actionTaken}`,
          data: res,
        };
      }

      case "mouse_click": {
        if (args.elementId !== undefined && Number(args.elementId) > 0) {
          const elId = Number(args.elementId);
          const desc = String(args.description || "");
          const res = await browserClick(elId, desc);
          if (res.requiresConfirmation) {
            const isSignup = /(sign\s*up|create\s*account|register)/i.test(
              `${res.elementLabel || ""} ${desc}`
            );
            const confirmation = await createPendingConfirmation(
              isSignup ? "account_signup" : "browser_action",
              res.message,
              { kind: "click", elementId: elId, description: desc, url: res.url }
            );
            ctx.onEvent({
              type: "autonomy_gate",
              tool: "mouse_click",
              tier: "TIER_3_CONFIRM",
              summary: res.message,
            });
            ctx.onEvent({ type: "confirmation_required", confirmation });
            return {
              ok: true,
              summary: `Highlighted "${res.elementLabel}" in Chrome — awaiting confirmation (${confirmation.id})`,
              data: { status: "awaiting_user_confirmation", confirmation },
            };
          }
          return {
            ok: res.ok,
            summary: res.message,
            data: res.observation ? toCompactSnapshotText(res.observation) : res,
          };
        }
        const x = Number(args.x || 0);
        const y = Number(args.y || 0);
        const res = await browserClickCoordinates(x, y, String(args.description || ""));
        return {
          ok: res.ok,
          summary: res.message,
          data: res.observation ? toCompactSnapshotText(res.observation) : res,
        };
      }

      case "mouse_double_click": {
        const x = Number(args.x || 0);
        const y = Number(args.y || 0);
        const res = await browserClickCoordinates(x, y, "", { doubleClick: true });
        return {
          ok: res.ok,
          summary: res.message,
          data: res.observation ? toCompactSnapshotText(res.observation) : res,
        };
      }

      case "mouse_scroll": {
        const page = await getActiveChromePage();
        await hidScroll(page, Number(args.dx || 0), Number(args.dy || 500));
        const obs = await browserObserve(false);
        return {
          ok: true,
          summary: `Scrolled (${Number(args.dx || 0)}, ${Number(args.dy || 500)})`,
          data: toCompactSnapshotText(obs),
        };
      }

      case "keyboard_type": {
        const text = String(args.text || "");
        if (args.elementId !== undefined && Number(args.elementId) > 0) {
          const res = await browserType(Number(args.elementId), text, {
            pressEnter: Boolean(args.pressEnter),
            clearFirst: args.clearFirst !== false,
          });
          return {
            ok: res.ok,
            summary: res.message,
            data: res.observation ? toCompactSnapshotText(res.observation) : res,
          };
        }
        const page = await getActiveChromePage();
        await page.bringToFront().catch(() => {});
        await hidType(page, text, 18);
        if (args.pressEnter) {
          await hidHotkey(page, "Enter");
        }
        return { ok: true, summary: "Typed text via virtual keyboard.", data: { typed: true } };
      }

      case "keyboard_paste": {
        const page = await getActiveChromePage();
        await page.bringToFront().catch(() => {});
        const mode = await hidPasteText(page, String(args.text || ""));
        return { ok: true, summary: `Pasted text via ${mode}.`, data: { mode } };
      }

      case "browser_scroll": {
        const dir =
          (args.direction as "up" | "down" | "top" | "bottom") || "down";
        const amt = args.amount ? Number(args.amount) : 650;
        const res = await browserScroll(dir, amt);
        return {
          ok: res.ok,
          summary: res.message,
          data: res.observation ? toCompactSnapshotText(res.observation) : res,
        };
      }

      case "browser_read_page": {
        const res = await browserReadPage();
        return {
          ok: res.ok,
          summary: `Read "${res.title}" (${res.content.length} chars)`,
          data: res,
        };
      }

      case "browser_screenshot": {
        const res = await browserScreenshot();
        return {
          ok: res.ok,
          summary: `Captured screenshot of "${res.title}" (${res.base64Length} bytes)`,
          data: {
            url: res.url,
            title: res.title,
            mimeType: res.mimeType,
            base64Length: res.base64Length,
          },
        };
      }

      case "create_google_doc": {
        ctx.onEvent({ type: "visual_state", mode: "color", color: "#dc143c" });
        const title = String(args.title || "Untitled Document");
        const content = String(args.content || "");
        const openVisible = args.openVisible !== false;
        const res = await createGoogleDoc(
          title,
          content,
          openVisible,
          (msg) => ctx.onEvent({ type: "status", message: msg })
        );
        return {
          ok: res.ok,
          summary: res.message,
          data: res,
        };
      }

      case "edit_active_google_doc": {
        const text = String(args.instruction_or_text || "");
        const mode = args.mode === "replace_all" ? "replace_all" : "append";
        const res = await editActiveGoogleDoc(text, mode, (msg) =>
          ctx.onEvent({ type: "status", message: msg })
        );
        return { ok: res.ok, summary: res.message, data: res };
      }

      case "open_google_workspace":
      case "open_google_workspace_app": {
        const app =
          (args.app as
            | "docs"
            | "sheets"
            | "slides"
            | "drive"
            | "calendar"
            | "gmail") || "docs";
        const query = args.query ? String(args.query) : undefined;
        ctx.onEvent({
          type: "status",
          message: `Opening Google ${app.toUpperCase()} in Chrome...`,
        });
        const res = await openGoogleWorkspaceApp(app, query);
        return {
          ok: res.ok,
          summary: `Opened Google ${app.toUpperCase()} at ${res.url}`,
          data: res.observation,
        };
      }

      case "open_desktop_app": {
        const app = (args.app as DesktopAppId) || "chrome";
        const target = args.target ? String(args.target) : undefined;
        const res = await openDesktopApp(app, target);
        return { ok: res.ok, summary: res.message, data: res };
      }

      case "inspect_webpage": {
        const scraped = await scrapeTargetSite(String(args.url || ""));
        const { screenshotDataUrl: _shot, ...rest } = scraped;
        return {
          ok: true,
          summary: `Scraped ${scraped.domain} (${scraped.wordCount} words)`,
          data: rest,
        };
      }

      case "list_workspace_files": {
        const entries = await listWorkspaceDir(String(args.relativePath || "."));
        return {
          ok: true,
          summary: `Listed ${entries.length} entries`,
          data: { entries },
        };
      }

      case "read_workspace_file": {
        const content = await readWorkspaceFile(String(args.relativePath || ""));
        return {
          ok: true,
          summary: `Read ${String(args.relativePath)} (${content.length} chars)`,
          data: { content },
        };
      }

      case "write_workspace_file": {
        const msg = await writeWorkspaceFile(
          String(args.relativePath || ""),
          String(args.content || "")
        );
        return { ok: true, summary: msg, data: { message: msg } };
      }

      case "run_powershell": {
        const res = await runLocalPowerShell(String(args.command || ""));
        return {
          ok: res.exitCode === 0,
          summary: `PowerShell exited with ${res.exitCode}`,
          data: res,
        };
      }

      case "set_visual_mode": {
        const mode =
          (args.mode as "hollow_purple" | "color" | "multiply" | "reset") ||
          "color";
        const color = args.color ? String(args.color) : undefined;
        const circleCount = args.circleCount
          ? Number(args.circleCount)
          : undefined;
        ctx.onEvent({ type: "visual_state", mode, color, circleCount });
        return {
          ok: true,
          summary: `Core visual state -> ${mode}${color ? ` (${color})` : ""}`,
          data: { mode, color, circleCount },
        };
      }

      case "save_memory_note": {
        const updated = await appendAgentNote(String(args.note || ""));
        return {
          ok: true,
          summary: "Saved to persistent RIAS memory",
          data: { noteCount: updated.notes.length },
        };
      }

      default:
        return {
          ok: false,
          summary: `Unknown tool "${name}"`,
          data: { error: "UNKNOWN_TOOL" },
        };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Tool execution failed.";
    return { ok: false, summary: msg, data: { error: msg } };
  }
}

export async function runAutonomousAgent(opts: AgentRunOptions): Promise<void> {
  ensureProactiveDaemonRunning();

  const {
    goal,
    channel = "console",
    history = [],
    groqApiKey,
    overrideKeys,
    imapOverride,
    allowSampleInbox,
    onEvent,
  } = opts;

  await learnFromUserUtterance(goal);
  await appendConversationTurn({ role: "user", content: goal, channel });

  const mergedKeys = {
    groq: overrideKeys?.groq?.trim() || groqApiKey?.trim() || undefined,
    openai: overrideKeys?.openai?.trim() || undefined,
    gemini: overrideKeys?.gemini?.trim() || undefined,
    zai: overrideKeys?.zai?.trim() || undefined,
  };

  // Phase 1: Zero-Token Deterministic Fast-Path (Visual modes, pending confirmations, launchers, status)
  const fastResult = await tryDeterministicFastPath({
    goal,
    channel,
    imapOverride,
    overrideKeys: mergedKeys,
  });

  if (fastResult.matched && fastResult.reply) {
    if (fastResult.visualState) {
      onEvent({
        type: "visual_state",
        ...fastResult.visualState,
      });
    }
    if (fastResult.toolUsed) {
      const fid = `fp-${Date.now()}`;
      onEvent({ type: "tool_call", id: fid, tool: fastResult.toolUsed, args: {} });
      onEvent({
        type: "tool_result",
        id: fid,
        tool: fastResult.toolUsed,
        ok: true,
        summary: fastResult.reply.slice(0, 120),
      });
    }
    onEvent({ type: "text_delta", delta: fastResult.reply });
    onEvent({
      type: "usage",
      promptTokens: 0,
      cachedTokens: 0,
      cacheHitPct: 0,
      completionTokens: 0,
      fastPathSavedTokens: fastResult.fastPathSavedTokens || 1480,
      modelUsed: "fast-path",
      packs: ["fast-path"],
    });
    onEvent({
      type: "final",
      reply: fastResult.reply,
      modelUsed: "fast-path (0 tokens)",
      streakDays: fastResult.streakDays ?? 0,
    });
    return;
  }

  const candidates = await buildProviderCandidates({
    overrideGroqKey: mergedKeys.groq,
    overrideOpenAiKey: mergedKeys.openai,
    overrideGeminiKey: mergedKeys.gemini,
    overrideZaiKey: mergedKeys.zai,
  });

  if (candidates.length === 0) {
    const reply =
      "No AI API keys active yet. Add GROQ_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, or ZAI_API_KEY to .env.local or Core Setup so I can run full autonomous reasoning.";
    onEvent({ type: "text_delta", delta: reply });
    await appendConversationTurn({
      role: "assistant",
      content: reply,
      channel,
    });
    const state = await loadAgentState();
    onEvent({
      type: "final",
      reply,
      modelUsed: "no-key",
      streakDays: state.streakDays,
    });
    return;
  }

  const [
    creatorProfile,
    persistentMemory,
    streakState,
    soul,
    chronicles,
    projects,
    skillSummaries,
  ] = await Promise.all([
    getCreatorProfile(),
    loadPersistentMemory(),
    loadAgentState(),
    loadSoulContract(),
    listChronicles(),
    listProjectContexts(),
    listSkillSummaries(),
  ]);

  // Phase 2: Byte-Stable Static System Prompt (ZERO dynamic timestamps/stats/memory inside system)
  const staticSkillsIndex = [...skillSummaries]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((s) => `- ${s.name}: ${s.description.slice(0, 72)}`)
    .join("\n");

  const staticSystemPrompt = `${soul.content}

SKILLS (load_skill when needed):
${staticSkillsIndex}

RULES: Be concise (voice: 1-3 sentences). Browser: open_chrome->browser_snapshot->HID or screen_vision_inspect/computer_use_step. Coding: solve_and_submit_potd (or login->fetch->C++17 STL local test->confirm submit). Never echo passwords. Never claim submitted/done without verified tool evidence. Confirm emails/submits/deletes first.`;

  // Phase 4: Bounded Memory Window (last 6 raw turns + <=8 scored Chronicles facts <=300 tokens)
  const rawTurns =
    persistentMemory.messages.length > 0
      ? persistentMemory.messages.slice(-7)
      : history.slice(-6);
  const historyTurns = rawTurns
    .filter((m) => m.content !== goal)
    .slice(-6)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, 180),
    }));

  const selectedFacts = selectRelevantChronicles(chronicles, goal, 8, 300);
  const factsLine = selectedFacts
    .map((f) => `[${f.category}${f.pinned ? "*" : ""}] ${f.content}`)
    .join(" | ");

  const activeProjectsLine = projects
    .filter((p) => p.active)
    .slice(0, 4)
    .map((p) => `${p.name}: ${p.nextMilestone}`)
    .join(" | ");

  const activeTasksLine = persistentMemory.ongoingTasks
    .filter((t) => t.status === "active")
    .slice(0, 4)
    .map((t) => t.title)
    .join(", ");

  const cachedUrl = getCachedActiveChromeUrl();
  const hourStamp = `${new Date().toISOString().slice(0, 13)}:00Z`;
  const dynamicContextLines = [
    `DateHour: ${hourStamp} | Creator: ${creatorProfile.creatorName} | Channel: ${channel}${
      channel === "voice" ? " (1-3 spoken sentences max)" : ""
    }`,
    `Streak: ${streakState.streakDays}d | Handles: LC=${creatorProfile.handles.leetcode || "-"}, GFG=${creatorProfile.handles.gfg || "-"}, CC=${creatorProfile.handles.codechef || "-"}`,
    factsLine ? `Memory: ${factsLine}` : "",
    activeProjectsLine ? `Projects: ${activeProjectsLine}` : "",
    activeTasksLine ? `Tasks: ${activeTasksLine}` : "",
    persistentMemory.sessionSummary
      ? `Summary: ${persistentMemory.sessionSummary.slice(-480)}`
      : "",
    cachedUrl ? `ActiveChromeURL: ${cachedUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const { packs, tools } = resolveToolPacks({
    goal,
    historyText: historyTurns.map((h) => h.content).join(" "),
  });

  const messages: unknown[] = [
    { role: "system", content: staticSystemPrompt },
    ...historyTurns,
    {
      role: "user",
      content: `[CONTEXT]\n${dynamicContextLines}\n\n[DIRECTIVE]\n${goal}`,
    },
  ];

  resetMissionControlFlags(goal.slice(0, 60));
  startScreenWatcherLoop();
  const requiredOutcomes = extractRequiredOutcomes(goal);
  const traceRecords: ExecutedToolEvidence[] = [];
  let pendingConfirmationQueued = false;
  let humanCheckpointTriggered = false;
  let nudgesUsed = 0;
  let activeMissionId: string | undefined;
  let activeModelUsed = candidates[0]?.id || "auto-routed";
  const toolsUsed: string[] = [];
  const MAX_TURNS = 25;
  let totalPromptTokens = 0;
  let totalCachedTokens = 0;
  let totalCompletionTokens = 0;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    // Support live Pause / Take Over / Abort from RiasComputerView
    while (getComputerControlState().paused && !getComputerControlState().aborted) {
      await new Promise((r) => setTimeout(r, 700));
    }
    if (getComputerControlState().aborted) {
      if (activeMissionId) {
        await updateMissionRecord(activeMissionId, { status: "aborted" });
      }
      const abortMsg = "Mission aborted cleanly from RIAS Computer controls.";
      onEvent({ type: "text_delta", delta: abortMsg });
      const abortState = await loadAgentState();
      onEvent({
        type: "final",
        reply: abortMsg,
        modelUsed: activeModelUsed,
        streakDays: abortState.streakDays,
      });
      return;
    }

    onEvent({
      type: "status",
      message:
        turn === 0
          ? `RIAS neural core [${packs.join("+")}] engaging...`
          : `Processing cycle ${turn + 1}/${MAX_TURNS}...`,
    });

    // Phase 3: Compact stale browser/inbox tool observations before every LLM turn
    const compactedMessages = compactMessages(messages);

    const result = await callAutoRoutedStreamingTurn({
      messages: compactedMessages,
      tools,
      maxTokens: channel === "voice" ? 220 : 1400,
      overrideKeys: mergedKeys,
      onDelta: (delta) => onEvent({ type: "text_delta", delta }),
    });

    activeModelUsed = result.modelUsed;
    if (result.usage) {
      totalPromptTokens += result.usage.promptTokens;
      totalCachedTokens += result.usage.cachedTokens;
      totalCompletionTokens += result.usage.completionTokens;
      const avgPct =
        totalPromptTokens > 0
          ? Math.min(100, Math.round((totalCachedTokens / totalPromptTokens) * 100))
          : 0;
      onEvent({
        type: "usage",
        promptTokens: totalPromptTokens,
        cachedTokens: totalCachedTokens,
        cacheHitPct: avgPct,
        completionTokens: totalCompletionTokens,
        fastPathSavedTokens: 0,
        modelUsed: activeModelUsed,
        packs,
      });
    }

    if (result.toolCalls.length === 0) {
      const candidateText = result.content.trim();
      const verification = verifyGoalCompletion({
        requiredOutcomes,
        traceRecords,
        replyText: candidateText,
        pendingConfirmationQueued,
        humanCheckpointTriggered,
      });

      const needsNudge =
        !candidateText || !verification.complete || verification.hallucinationBlocked;

      if (needsNudge && nudgesUsed < 3 && turn < MAX_TURNS - 1) {
        nudgesUsed++;
        const missingList =
          verification.missing.length > 0
            ? verification.missing.join(", ")
            : !candidateText
              ? "non_empty_verified_response"
              : "tool_evidence";
        messages.push({
          role: "assistant",
          content: candidateText || "(no output)",
        });
        messages.push({
          role: "user",
          content: `Incomplete mission (attempt ${nudgesUsed}/3). Missing verified outcomes: [${missingList}]. ${
            verification.reason || ""
          } Call the next required tool now; do NOT claim completion or submission until verified.`,
        });
        onEvent({
          type: "status",
          message: `Goal Verifier nudging incomplete steps: ${missingList}...`,
        });
        continue;
      }

      const finalReply =
        candidateText && verification.complete
          ? candidateText
          : `Mission incomplete (${verification.missing.join(", ") || "no tool proof"}). Verified steps: [${
              verification.verified.join(", ") || "none"
            }]. Check Chrome/logs and tell me if you want me to retry.`;

      await appendConversationTurn({
        role: "assistant",
        content: finalReply,
        channel,
        toolsUsed,
      });

      if (
        persistentMemory.messages.length >= 12 &&
        persistentMemory.messages.length % 6 === 0
      ) {
        const digest = [
          persistentMemory.sessionSummary,
          `Aashish: "${goal.slice(0, 90)}" -> RIAS: "${finalReply.slice(0, 120)}"`,
        ]
          .filter(Boolean)
          .join(" | ")
          .slice(-720);
        await updateSessionSummary(digest);
      }

      if (activeMissionId) {
        await updateMissionRecord(activeMissionId, {
          status: verification.complete ? "completed" : "failed",
          summary: finalReply.slice(0, 220),
        });
      }

      const updatedStreak = await loadAgentState();
      onEvent({
        type: "final",
        reply: finalReply,
        modelUsed: activeModelUsed,
        streakDays: updatedStreak.streakDays,
      });
      return;
    }

    messages.push({
      role: "assistant",
      content: result.content || null,
      tool_calls: result.toolCalls,
    });

    for (const tc of result.toolCalls) {
      toolsUsed.push(tc.function.name);
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function.arguments || "{}") as Record<
          string,
          unknown
        >;
      } catch {
        parsedArgs = {};
      }

      onEvent({
        type: "tool_call",
        id: tc.id,
        tool: tc.function.name,
        args: parsedArgs,
      });

      const toolRes = await executeTool(tc.function.name, parsedArgs, {
        originalGoal: goal,
        activeMissionId,
        onMissionId: (id) => {
          activeMissionId = id;
        },
        overrideKeys: mergedKeys,
        imapOverride,
        allowSampleInbox,
        onEvent: (ev) => {
          if (ev.type === "confirmation_required") {
            pendingConfirmationQueued = true;
          } else if (ev.type === "human_checkpoint") {
            humanCheckpointTriggered = true;
          }
          onEvent(ev);
        },
      });

      traceRecords.push({
        tool: tc.function.name,
        ok: toolRes.ok,
        data: toolRes.data,
      });

      onEvent({
        type: "tool_result",
        id: tc.id,
        tool: tc.function.name,
        ok: toolRes.ok,
        summary: toolRes.summary,
        data: toolRes.data,
      });

      const serialized =
        typeof toolRes.data === "string"
          ? toolRes.data
          : JSON.stringify(toolRes.data ?? {});
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: clampToolOutput(serialized, 1800),
      });
    }
  }

  const fallbackEnd =
    "Reached max autonomous cycles for this step. Tell me how you'd like to continue.";
  onEvent({ type: "text_delta", delta: fallbackEnd });
  await appendConversationTurn({
    role: "assistant",
    content: fallbackEnd,
    channel,
    toolsUsed,
  });
  const endState = await loadAgentState();
  onEvent({
    type: "final",
    reply: fallbackEnd,
    modelUsed: activeModelUsed,
    streakDays: endState.streakDays,
  });
}
