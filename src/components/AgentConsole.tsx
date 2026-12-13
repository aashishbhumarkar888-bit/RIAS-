"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Code2,
  Cpu,
  Flame,
  Loader2,
  Mail,
  Send,
  ShieldAlert,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import type { AgentMemoryState } from "@/lib/agent/streak-store";
import type {
  ConversationMessage,
  PendingConfirmation,
} from "@/lib/db/rias-repo";
import {
  ExecutionTracePanel,
  type LiveTraceItem,
} from "./ExecutionTracePanel";
import { useJarvis } from "./JarvisContext";

interface TraceEntry {
  id: string;
  kind: "user" | "status" | "tool" | "final";
  text: string;
  toolName?: string;
  toolOk?: boolean;
  toolData?: unknown;
  modelUsed?: string;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

const QUICK_MISSIONS = [
  {
    label: "LeetCode POTD (C++17)",
    icon: Code2,
    prompt:
      "Fetch today's LeetCode Daily Challenge, write an optimal C++17 STL solution with assert sample tests in main(), compile & verify locally with g++ -std=c++17, and queue browser submission confirmation.",
  },
  {
    label: "GFG POTD (C++17)",
    icon: Code2,
    prompt:
      "Fetch today's GeeksforGeeks Problem of the Day, write an optimal C++17 STL solution, verify sample tests locally, and update my streak.",
  },
  {
    label: "Pull Coding Stats",
    icon: Cpu,
    prompt:
      "Pull my live coding statistics across LeetCode, GeeksforGeeks, CodeChef, and HackerRank and summarize them.",
  },
  {
    label: "Check Gmail",
    icon: Mail,
    prompt:
      "Read my recent unread Gmail messages and summarize anything urgent or missed.",
  },
  {
    label: "Draft Email",
    icon: Mail,
    prompt:
      "Help me draft an email — ask me or use details if I gave them, show the recipient, subject, and body clearly, and wait for my confirmation before sending.",
  },
  {
    label: "System Check",
    icon: Terminal,
    prompt:
      "Inspect my local workspace files and check node, python, and g++ availability.",
  },
];

function formatShortModelTag(raw: string): string {
  if (!raw || raw === "fast-path" || raw.startsWith("fast-path")) return "Fast-Path";
  const lower = raw.toLowerCase();
  if (lower.includes("120b")) return "Groq 120B";
  if (lower.includes("70b")) return "Groq 70B";
  if (lower.includes("maverick")) return "Groq Maverick";
  if (lower.includes("gemini")) return "Gemini";
  if (lower.includes("gpt-4")) return "OpenAI";
  return raw.split(":").pop()?.slice(0, 16) || raw;
}

export function AgentConsole() {
  const {
    coreColor,
    groqSessionKey,
    providerSessionKeys,
    imapSession,
    hasServerImap,
    pendingConfirmation,
    setPendingConfirmation,
    tokenUsage,
    setTokenUsage,
    setIsRoasting,
    setActiveToolLabel,
    setGroqModalOpen,
    setColor,
    setCircleCount,
    triggerGojoHollowPurple,
    resetCore,
    pushSpeechToken,
    flushSpeech,
    interruptVoice,
    speak,
    resolveConfirmation,
  } = useJarvis();

  const [directive, setDirective] = useState("");
  const [running, setRunning] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [entries, setEntries] = useState<TraceEntry[]>([]);
  const [liveTrace, setLiveTrace] = useState<LiveTraceItem[]>([]);
  const [streakState, setStreakState] = useState<AgentMemoryState | null>(null);
  const [sampleInbox, setSampleInbox] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const missionAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch("/api/agent/state")
      .then((r) => r.json())
      .then((s: AgentMemoryState) => setStreakState(s))
      .catch(() => {});

    // Hydrate persistent cross-session conversation history from MongoDB / local memory
    fetch("/api/memory")
      .then((r) => r.json())
      .then(
        (d: {
          messages?: ConversationMessage[];
          pendingConfirmations?: PendingConfirmation[];
        }) => {
          if (d.messages && d.messages.length > 0) {
            setEntries(
              d.messages.slice(-12).map((m) => ({
                id: m.id,
                kind: m.role === "user" ? "user" : "final",
                text: m.content,
              }))
            );
          }
          if (d.pendingConfirmations?.length) {
            setPendingConfirmation(d.pendingConfirmations[0]);
          }
        }
      )
      .catch(() => {});
  }, [setPendingConfirmation]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, pendingConfirmation]);

  async function launchMission(goalText: string) {
    const clean = goalText.trim();
    if (!clean || running) return;

    interruptVoice();
    missionAbortRef.current?.abort();
    const abortController = new AbortController();
    missionAbortRef.current = abortController;
    setRunning(true);
    setIsRoasting(true);
    setActiveToolLabel("PLANNING");
    setLiveTrace([]);
    setDirective("");

    const userId = `u-${Date.now()}`;
    const streamMsgId = `fin-${Date.now()}`;
    let streamBubbleAdded = false;
    let streamedText = "";

    setEntries((prev) => [...prev, { id: userId, kind: "user", text: clean }]);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (groqSessionKey) headers["x-groq-api-key"] = groqSessionKey;
      if (providerSessionKeys.openai)
        headers["x-openai-api-key"] = providerSessionKeys.openai;
      if (providerSessionKeys.gemini)
        headers["x-gemini-api-key"] = providerSessionKeys.gemini;
      if (providerSessionKeys.zai)
        headers["x-zai-api-key"] = providerSessionKeys.zai;

      const history = entries
        .filter((e) => e.kind === "user" || e.kind === "final")
        .slice(-6)
        .map((e) => ({
          role: e.kind === "user" ? ("user" as const) : ("assistant" as const),
          content: e.text,
        }));

      const res = await fetch("/api/agent", {
        method: "POST",
        signal: abortController.signal,
        headers,
        body: JSON.stringify({
          goal: clean,
          channel: "console",
          history,
          allowSampleInbox: sampleInbox,
          imap: imapSession || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Agent stream failed (HTTP ${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as {
            type: string;
            message?: string;
            id?: string;
            tool?: string;
            name?: string;
            version?: number;
            tier?: string;
            role?: string;
            objective?: string;
            action?: string;
            verdict?: string;
            reason?: string;
            steps?: Array<{ title: string; status: string }>;
            title?: string;
            index?: number;
            result?: {
              role: string;
              objective: string;
              ok: boolean;
              output: string;
              durationMs: number;
            };
            args?: Record<string, unknown>;
            ok?: boolean;
            summary?: string;
            data?: unknown;
            delta?: string;
            reply?: string;
            modelUsed?: string;
            mode?: "hollow_purple" | "color" | "multiply" | "reset";
            color?: string;
            circleCount?: number;
            confirmation?: PendingConfirmation;
            promptTokens?: number;
            cachedTokens?: number;
            cacheHitPct?: number;
            completionTokens?: number;
            fastPathSavedTokens?: number;
            packs?: string[];
          };

          if (ev.type === "status" && ev.message) {
            setEntries((prev) => [
              ...prev,
              {
                id: `st-${Date.now()}-${Math.random()}`,
                kind: "status",
                text: ev.message!,
              },
            ]);
          } else if (ev.type === "auto_review" && ev.reason) {
            setLiveTrace((prev) => [
              ...prev,
              {
                id: `ar-${Date.now()}-${Math.random()}`,
                kind: "autonomy_gate",
                label: `Auto-Review (${ev.verdict || "checked"}): ${ev.action || "action"}`,
                detail: ev.reason,
                tier: ev.verdict === "blocked" ? "TIER_3_CONFIRM" : "TIER_1_AUTO",
                status: ev.verdict === "blocked" ? "error" : "ok",
              },
            ]);
          } else if (ev.type === "human_checkpoint" && ev.reason) {
            setActiveToolLabel("HUMAN CHECKPOINT");
            setLiveTrace((prev) => [
              ...prev,
              {
                id: `hc-${Date.now()}`,
                kind: "autonomy_gate",
                label: "Human Checkpoint Required",
                detail: ev.reason,
                tier: "TIER_3_CONFIRM",
                status: "running",
              },
            ]);
            speak(`Human checkpoint needed: ${ev.reason}`);
          } else if (ev.type === "mission_plan" && ev.steps) {
            setLiveTrace((prev) => [
              ...prev,
              {
                id: `mp-${Date.now()}`,
                kind: "skill_loaded",
                label: `Mission Plan (${ev.steps!.length} steps)`,
                detail: ev.steps!.map((s, idx) => `${idx + 1}. ${s.title}`).join(" • "),
                status: "ok",
              },
            ]);
          } else if (ev.type === "skill_loaded" && ev.name) {
            setActiveToolLabel(`SKILL // ${ev.name.toUpperCase()}`);
            setLiveTrace((prev) => [
              ...prev,
              {
                id: `sk-${Date.now()}-${Math.random()}`,
                kind: "skill_loaded",
                label: `Loaded Skill: ${ev.name} (v${ev.version || 1})`,
                status: "ok",
              },
            ]);
          } else if (ev.type === "autonomy_gate" && ev.tool) {
            setLiveTrace((prev) => [
              ...prev,
              {
                id: `ag-${Date.now()}-${Math.random()}`,
                kind: "autonomy_gate",
                label: `Policy Gate: ${ev.tool}`,
                detail: ev.summary,
                tier: ev.tier,
                status: "ok",
              },
            ]);
          } else if (ev.type === "subagent_start" && ev.role) {
            setActiveToolLabel(`SWARM // ${ev.role.toUpperCase()}`);
            setCircleCount(3);
            setColor("#a855f7", "Swarm Violet");
            setLiveTrace((prev) => [
              ...prev,
              {
                id: `sa-${ev.role}-${prev.length}`,
                kind: "subagent_start",
                label: `Sub-Agent [${ev.role}]`,
                detail: ev.objective,
                status: "running",
              },
            ]);
          } else if (ev.type === "subagent_done" && ev.result) {
            const sub = ev.result;
            setLiveTrace((prev) =>
              prev.map((item) =>
                item.kind === "subagent_start" &&
                item.label === `Sub-Agent [${sub.role}]` &&
                item.status === "running"
                  ? {
                      ...item,
                      kind: "subagent_done",
                      status: sub.ok ? "ok" : "error",
                      detail: sub.output.slice(0, 140),
                      durationMs: sub.durationMs,
                    }
                  : item
              )
            );
          } else if (ev.type === "visual_state" && ev.mode) {
            if (ev.mode === "hollow_purple") triggerGojoHollowPurple();
            else if (ev.mode === "reset") resetCore();
            else if (ev.mode === "multiply" && ev.circleCount) setCircleCount(ev.circleCount);
            else if (ev.mode === "color" && ev.color) {
              setColor(ev.color.startsWith("#") ? ev.color : "#a855f7", ev.color);
            }
          } else if (ev.type === "tool_call" && ev.tool) {
            setActiveToolLabel(ev.tool.toUpperCase());
            const callId = ev.id || `tc-${Date.now()}`;
            setLiveTrace((prev) => [
              ...prev,
              {
                id: callId,
                kind: "tool",
                label: ev.tool!,
                detail: JSON.stringify(ev.args || {}),
                status: "running",
              },
            ]);
            setEntries((prev) => [
              ...prev,
              {
                id: callId,
                kind: "tool",
                toolName: ev.tool,
                text: `Running ${ev.tool}(${JSON.stringify(ev.args || {})})`,
              },
            ]);
          } else if (ev.type === "tool_result" && ev.tool) {
            setLiveTrace((prev) =>
              prev.map((item) =>
                item.id === ev.id
                  ? {
                      ...item,
                      status: ev.ok ? "ok" : "error",
                      detail: ev.summary || item.detail,
                    }
                  : item
              )
            );
            setEntries((prev) =>
              prev.map((item) =>
                item.id === ev.id
                  ? {
                      ...item,
                      toolOk: ev.ok,
                      text: ev.summary || item.text,
                      toolData: ev.data,
                    }
                  : item
              )
            );
          } else if (ev.type === "confirmation_required" && ev.confirmation) {
            setPendingConfirmation(ev.confirmation);
          } else if (ev.type === "text_delta" && ev.delta) {
            streamedText += ev.delta;
            pushSpeechToken(ev.delta);
            if (!streamBubbleAdded) {
              streamBubbleAdded = true;
              setEntries((prev) => [
                ...prev,
                { id: streamMsgId, kind: "final", text: streamedText },
              ]);
            } else {
              setEntries((prev) =>
                prev.map((item) =>
                  item.id === streamMsgId
                    ? { ...item, text: streamedText }
                    : item
                )
              );
            }
          } else if (ev.type === "usage") {
            setTokenUsage({
              promptTokens: ev.promptTokens ?? 0,
              cachedTokens: ev.cachedTokens ?? 0,
              cacheHitPct: ev.cacheHitPct ?? 0,
              completionTokens: ev.completionTokens ?? 0,
              fastPathSavedTokens: ev.fastPathSavedTokens ?? 0,
              modelUsed: ev.modelUsed || "auto",
              packs: ev.packs,
            });
          } else if (ev.type === "final") {
            const replyText = ev.reply || streamedText || "Done.";
            if (!streamBubbleAdded) {
              setEntries((prev) => [
                ...prev,
                {
                  id: streamMsgId,
                  kind: "final",
                  text: replyText,
                  modelUsed: ev.modelUsed,
                },
              ]);
              speak(replyText.slice(0, 320));
            } else {
              setEntries((prev) =>
                prev.map((item) =>
                  item.id === streamMsgId
                    ? { ...item, text: replyText, modelUsed: ev.modelUsed }
                    : item
                )
              );
              flushSpeech();
            }
          }
        }
      }

      const updatedState = await fetch("/api/agent/state").then((r) => r.json());
      setStreakState(updatedState as AgentMemoryState);
    } catch (err) {
      const isAbort = (err as Error)?.name === "AbortError";
      setEntries((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          kind: "final",
          text: isAbort
            ? "Mission aborted by creator."
            : err instanceof Error
              ? err.message
              : "Agent execution error.",
        },
      ]);
    } finally {
      missionAbortRef.current = null;
      setRunning(false);
      setIsRoasting(false);
      setActiveToolLabel(null);
    }
  }

  async function handleConfirmDecision(decision: "confirm" | "cancel") {
    if (!pendingConfirmation || confirmBusy) return;
    setConfirmBusy(true);
    try {
      const msg = await resolveConfirmation(decision, pendingConfirmation.id);
      setEntries((prev) => [
        ...prev,
        {
          id: `conf-${Date.now()}`,
          kind: "final",
          text: msg,
          modelUsed: "confirmation-gate",
        },
      ]);
      speak(msg);
    } finally {
      setConfirmBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col rounded-3xl border border-white/15 bg-[#040711]/90 p-4 sm:p-5 backdrop-blur-xl shadow-[0_0_50px_rgba(var(--jarvis-rgb),0.12)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4" style={{ color: coreColor }} />
          <span className="text-xs font-mono font-bold tracking-wider text-white">
            AUTONOMOUS AGENT CONSOLE
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tokenUsage && (
            <span
              title={
                tokenUsage.packs?.length
                  ? `Active packs: ${tokenUsage.packs.join(", ")}`
                  : undefined
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-mono ${
                tokenUsage.fastPathSavedTokens > 0 && tokenUsage.promptTokens === 0
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-cyan-500/35 bg-cyan-500/10 text-cyan-200"
              }`}
            >
              {tokenUsage.fastPathSavedTokens > 0 && tokenUsage.promptTokens === 0
                ? `Tokens: 0 · Fast-Path (saved ~${tokenUsage.fastPathSavedTokens})`
                : `Tokens: ${tokenUsage.promptTokens} in (${tokenUsage.cacheHitPct}% cached) · ${tokenUsage.completionTokens} out · ${formatShortModelTag(tokenUsage.modelUsed)}`}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono font-bold text-amber-300">
            <Flame className="h-3 w-3" />
            STREAK: {streakState?.streakDays ?? 0}d
          </span>
          {!hasServerImap && !imapSession && (
            <button
              type="button"
              onClick={() => setSampleInbox((v) => !v)}
              className={`rounded-lg border px-2 py-1 text-[10px] font-mono transition cursor-pointer ${
                sampleInbox
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:text-white"
              }`}
            >
              {sampleInbox ? "SAMPLE MAIL: ON" : "SAMPLE MAIL: OFF"}
            </button>
          )}
        </div>
      </div>

      {/* Quick Mission Launchers */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK_MISSIONS.map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.label}
              type="button"
              disabled={running}
              onClick={() => void launchMission(m.prompt)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 transition hover:border-white/30 hover:bg-white/10 cursor-pointer disabled:opacity-50"
            >
              <Icon className="h-3 w-3" style={{ color: coreColor }} />
              {m.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setGroqModalOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[11px] font-mono text-zinc-400 hover:text-white cursor-pointer"
        >
          Setup Core / Vault / Gmail
        </button>
      </div>

      {/* Live Glass-Box Execution Stream */}
      <div className="mt-3">
        <ExecutionTracePanel
          items={liveTrace}
          running={running}
          coreColor={coreColor}
          onAbort={() => missionAbortRef.current?.abort()}
        />
      </div>

      {/* Live Execution Log */}
      <div
        ref={scrollRef}
        className="mt-3 flex-1 min-h-[290px] max-h-[380px] overflow-y-auto space-y-2.5 rounded-2xl border border-white/10 bg-black/55 p-3.5 text-xs"
      >
        {entries.length === 0 ? (
          <div className="h-full flex flex-col justify-center items-center text-center py-8 px-4 space-y-2">
            <p className="font-mono text-xs font-semibold text-zinc-300">
              RIAS READY FOR AASHISH BHUMARKAR
            </p>
            <p className="text-xs text-zinc-500 max-w-sm leading-relaxed">
              Persistent memory, Visual Chrome Computer, C++17 POTD solver, and Gmail IMAP/SMTP standing by.
            </p>
          </div>
        ) : (
          entries.map((entry) => {
            if (entry.kind === "user") {
              return (
                <div
                  key={entry.id}
                  className="ml-6 rounded-xl border border-white/15 bg-white/10 px-3 py-2 font-mono text-zinc-100"
                >
                  <span className="text-[10px] text-zinc-400 block mb-0.5">
                    AASHISH
                  </span>
                  {entry.text}
                </div>
              );
            }

            if (entry.kind === "status") {
              return (
                <div
                  key={entry.id}
                  className="flex items-center gap-2 font-mono text-[11px] text-zinc-400"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: coreColor }}
                  />
                  {entry.text}
                </div>
              );
            }

            if (entry.kind === "tool") {
              return (
                <div
                  key={entry.id}
                  className="rounded-xl border border-white/10 bg-zinc-950/90 p-2.5 font-mono text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Wrench className="h-3 w-3" style={{ color: coreColor }} />
                      {entry.toolName}
                    </span>
                    {entry.toolOk === undefined ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
                    ) : entry.toolOk ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-rose-400" />
                    )}
                  </div>
                  <p className="mt-1 text-zinc-300 break-words">{entry.text}</p>
                  {Boolean(entry.toolData) && (
                    <details className="mt-1.5">
                      <summary className="cursor-pointer text-[10px] text-zinc-500 hover:text-zinc-300">
                        Inspect tool payload
                      </summary>
                      <pre className="mt-1 max-h-40 overflow-auto rounded bg-black p-2 text-[10px] text-zinc-400">
                        {JSON.stringify(entry.toolData, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              );
            }

            return (
              <div
                key={entry.id}
                className="rounded-xl border border-white/15 bg-[#071022] p-3 text-zinc-100 leading-relaxed"
                style={{ borderColor: `rgba(var(--jarvis-rgb), 0.35)` }}
              >
                <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mb-1">
                  <span style={{ color: coreColor }}>RIAS BRIEFING</span>
                  {entry.modelUsed && <span>{entry.modelUsed}</span>}
                </div>
                <div className="space-y-1">
                  {entry.text.split("\n").map((line, lineIdx) => (
                    <p key={lineIdx} className="min-h-[0.75rem]">
                      {renderInlineFormatting(line)}
                    </p>
                  ))}
                </div>
              </div>
            );
          })
        )}

        {/* Explicit External Action Confirmation Card */}
        {pendingConfirmation && (
          <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-300">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              CONFIRMATION REQUIRED ({pendingConfirmation.actionType})
            </div>
            <p className="text-xs text-zinc-100 font-medium">
              {pendingConfirmation.summary}
            </p>
            {pendingConfirmation.actionType === "send_gmail" && (
              <div className="rounded-xl border border-white/10 bg-black/50 p-2.5 text-[11px] font-mono text-zinc-300 space-y-1">
                <div>To: {String(pendingConfirmation.payload.to || "")}</div>
                <div>Subject: {String(pendingConfirmation.payload.subject || "")}</div>
                <div className="whitespace-pre-wrap text-zinc-400 pt-1 border-t border-white/10">
                  {String(pendingConfirmation.payload.body || "")}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void handleConfirmDecision("confirm")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-mono font-bold text-zinc-950 hover:bg-emerald-400 cursor-pointer disabled:opacity-50"
              >
                {confirmBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                Confirm &amp; Execute
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void handleConfirmDecision("cancel")}
                className="rounded-lg border border-white/20 bg-black/50 px-3 py-1.5 text-xs font-mono text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Directive Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void launchMission(directive);
        }}
        className="mt-3 flex gap-2"
      >
        <input
          type="text"
          value={directive}
          onChange={(e) => setDirective(e.target.value)}
          disabled={running}
          placeholder="Tell RIAS what to execute on your system..."
          className="flex-1 rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
        />
        <button
          type="submit"
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-zinc-950 transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
          style={{ backgroundColor: coreColor }}
        >
          {running ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
          Run
        </button>
      </form>
    </div>
  );
}
