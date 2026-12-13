"use client";

import {
  BookOpen,
  CheckCircle2,
  GitBranch,
  Loader2,
  ShieldCheck,
  Square,
  Wrench,
  XCircle,
} from "lucide-react";

export interface LiveTraceItem {
  id: string;
  kind:
    | "status"
    | "skill_loaded"
    | "autonomy_gate"
    | "subagent_start"
    | "subagent_done"
    | "tool";
  label: string;
  detail?: string;
  tier?: string;
  status?: "running" | "ok" | "error";
  durationMs?: number;
}

interface ExecutionTracePanelProps {
  items: LiveTraceItem[];
  running: boolean;
  coreColor: string;
  onAbort?: () => void;
}

const TIER_COLORS: Record<string, string> = {
  TIER_1_AUTO: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  TIER_2_NOTIFY: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  TIER_3_CONFIRM: "border-amber-500/40 bg-amber-500/10 text-amber-300",
};

export function ExecutionTracePanel({
  items,
  running,
  coreColor,
  onAbort,
}: ExecutionTracePanelProps) {
  if (items.length === 0 && !running) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-[#050814]/90 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex items-center gap-2 text-[11px] font-mono font-bold tracking-wider text-zinc-200">
          <span
            className={`h-2 w-2 rounded-full ${running ? "animate-pulse" : ""}`}
            style={{ backgroundColor: coreColor }}
          />
          GLASS-BOX EXECUTION TELEMETRY
        </div>

        {running && onAbort && (
          <button
            type="button"
            onClick={onAbort}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-mono font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop Mission
          </button>
        )}
      </div>

      <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] font-mono"
          >
            <div className="flex items-start gap-2 min-w-0">
              {item.kind === "skill_loaded" ? (
                <BookOpen className="h-3.5 w-3.5 text-purple-300 shrink-0 mt-0.5" />
              ) : item.kind === "autonomy_gate" ? (
                <ShieldCheck className="h-3.5 w-3.5 text-amber-300 shrink-0 mt-0.5" />
              ) : item.kind === "subagent_start" || item.kind === "subagent_done" ? (
                <GitBranch className="h-3.5 w-3.5 text-fuchsia-300 shrink-0 mt-0.5" />
              ) : (
                <Wrench className="h-3.5 w-3.5 text-zinc-400 shrink-0 mt-0.5" />
              )}

              <div className="min-w-0">
                <div className="text-zinc-100 font-semibold truncate">
                  {item.label}
                </div>
                {item.detail && (
                  <div className="text-[10px] text-zinc-400 line-clamp-2">
                    {item.detail}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {item.tier && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] border ${
                    TIER_COLORS[item.tier] || "border-white/15 text-zinc-300"
                  }`}
                >
                  {item.tier}
                </span>
              )}
              {typeof item.durationMs === "number" && (
                <span className="text-[10px] text-zinc-500">
                  {item.durationMs}ms
                </span>
              )}
              {item.status === "running" && (
                <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />
              )}
              {item.status === "ok" && (
                <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              )}
              {item.status === "error" && (
                <XCircle className="h-3 w-3 text-rose-400" />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
