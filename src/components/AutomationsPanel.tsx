"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bell,
  Clock,
  Loader2,
  Play,
  Plus,
  Shield,
  ShieldAlert,
} from "lucide-react";
import type { AutonomyRule } from "@/lib/agent/autonomy-policy";
import type { AutomationRunLog, ScheduledJob } from "@/lib/scheduler/daemon";
import type { AutonomyTier } from "@/lib/skills/registry";
import { useJarvis } from "./JarvisContext";

export function AutomationsPanel() {
  const { coreColor, setChroniclesOpen } = useJarvis();
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [runs, setRuns] = useState<AutomationRunLog[]>([]);
  const [policy, setPolicy] = useState<AutonomyRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [showPolicy, setShowPolicy] = useState(false);

  const [newName, setNewName] = useState("");
  const [newScheduleLabel, setNewScheduleLabel] = useState("Every 30m");
  const [newPrompt, setNewPrompt] = useState("");

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/automations").then((r) => r.json());
      setJobs(res.jobs || []);
      setRuns(res.runs || []);
      setPolicy(res.policy || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleToggleJob(job: ScheduledJob) {
    await fetch("/api/automations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: job.id, enabled: !job.enabled }),
    });
    await refresh();
  }

  async function handleRunNow(jobId: string) {
    setRunningJobId(jobId);
    try {
      await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_now", jobId }),
      });
      await refresh();
    } finally {
      setRunningJobId(null);
    }
  }

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newPrompt.trim()) return;
    await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_job",
        job: {
          name: newName.trim(),
          description: newPrompt.trim(),
          kind: "interval",
          scheduleLabel: newScheduleLabel.trim() || "Every 30m",
          intervalMinutes: 30,
          autonomyTier: "TIER_2_NOTIFY",
          actionType: "custom_prompt",
          customPrompt: newPrompt.trim(),
          enabled: true,
        },
      }),
    });
    setNewName("");
    setNewPrompt("");
    await refresh();
  }

  async function handleChangeTier(tool: string, tier: AutonomyTier) {
    await fetch("/api/automations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool, tier }),
    });
    await refresh();
  }

  return (
    <section className="space-y-4 border-t border-white/10 pt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
            SUBSYSTEM // 24/7 PROACTIVE DAEMON &amp; TIERED AUTONOMY
          </span>
          <h2 className="text-2xl font-black text-white">
            Automations, Morning Briefings &amp; Safety Policy
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setChroniclesOpen(true)}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-mono text-zinc-200 hover:bg-white/10 cursor-pointer"
          >
            Open Chronicles &amp; SOUL
          </button>
          <button
            type="button"
            onClick={() => setShowPolicy((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-mono text-zinc-200 hover:bg-white/10 cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5" style={{ color: coreColor }} />
            {showPolicy ? "Show Briefings & Logs" : "Configure Autonomy Tiers"}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs font-mono text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading 24/7 scheduler jobs...
        </div>
      ) : showPolicy ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {policy.map((rule) => (
            <div
              key={rule.tool}
              className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#050914] p-3.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-white">
                  {rule.lockedConfirm && (
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  )}
                  <span className="truncate">{rule.tool}</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {rule.description}
                </p>
              </div>
              <select
                value={rule.tier}
                disabled={Boolean(rule.lockedConfirm)}
                onChange={(e) =>
                  void handleChangeTier(
                    rule.tool,
                    e.target.value as AutonomyTier
                  )
                }
                className="rounded-lg border border-white/15 bg-black px-2 py-1 text-[11px] font-mono text-zinc-200 disabled:opacity-60"
              >
                <option value="TIER_1_AUTO">TIER_1_AUTO</option>
                <option value="TIER_2_NOTIFY">TIER_2_NOTIFY</option>
                <option value="TIER_3_CONFIRM">TIER_3_CONFIRM</option>
              </select>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Scheduled Jobs + Creator */}
          <div className="lg:col-span-7 space-y-3">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-2xl border border-white/10 bg-[#050914] p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Clock className="h-3.5 w-3.5" style={{ color: coreColor }} />
                    <span className="font-mono text-xs font-bold text-white">
                      {job.name}
                    </span>
                    <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-mono text-zinc-300">
                      {job.scheduleLabel}
                    </span>
                    <span className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
                      {job.autonomyTier}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">{job.description}</p>
                  {job.lastRunAt && (
                    <div className="text-[10px] font-mono text-zinc-500">
                      Last run: {new Date(job.lastRunAt).toLocaleString()}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={runningJobId === job.id}
                    onClick={() => void handleRunNow(job.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-mono text-white hover:bg-white/10 cursor-pointer disabled:opacity-50"
                  >
                    {runningJobId === job.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3" style={{ color: coreColor }} />
                    )}
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleJob(job)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-mono font-semibold cursor-pointer ${
                      job.enabled
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : "border-zinc-700 bg-black/50 text-zinc-400"
                    }`}
                  >
                    {job.enabled ? "ACTIVE" : "PAUSED"}
                  </button>
                </div>
              </div>
            ))}

            {/* Quick Custom Schedule Creator */}
            <form
              onSubmit={(e) => void handleCreateJob(e)}
              className="rounded-2xl border border-white/10 bg-black/40 p-3.5 space-y-2"
            >
              <div className="text-[11px] font-mono font-bold text-zinc-300">
                ADD RECURRING AUTOMATION JOB
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Job Name (e.g., Internship Digest)"
                  className="rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  value={newScheduleLabel}
                  onChange={(e) => setNewScheduleLabel(e.target.value)}
                  placeholder="Schedule (e.g., Every 60m)"
                  className="rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-zinc-950 cursor-pointer"
                  style={{ backgroundColor: coreColor }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Schedule Job
                </button>
              </div>
              <input
                type="text"
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder="Directive for RIAS to execute on trigger..."
                className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
              />
            </form>
          </div>

          {/* Automation Run Telemetry */}
          <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#050914] p-4 space-y-3">
            <div className="flex items-center gap-2 font-mono text-xs font-bold text-white border-b border-white/10 pb-2">
              <Activity className="h-4 w-4" style={{ color: coreColor }} />
              RECENT DAEMON RUNS &amp; ALERTS
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
              {runs.length === 0 ? (
                <p className="text-xs font-mono text-zinc-500">
                  No automation runs logged yet. Click &ldquo;Run Now&rdquo; on any briefing job to test immediately.
                </p>
              ) : (
                runs.map((run) => (
                  <div
                    key={run.id}
                    className="rounded-xl border border-white/10 bg-black/50 p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="inline-flex items-center gap-1 font-bold text-white">
                        <Bell
                          className={`h-3 w-3 ${
                            run.status === "alert"
                              ? "text-amber-300"
                              : run.status === "error"
                                ? "text-rose-400"
                                : "text-emerald-400"
                          }`}
                        />
                        {run.jobName}
                      </span>
                      <span className="text-zinc-500">
                        {new Date(run.startedAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="text-zinc-300 leading-relaxed">
                      {run.summary}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
