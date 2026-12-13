"use client";

import { useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Flame,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  Trophy,
} from "lucide-react";
import type { AgentMemoryState } from "@/lib/agent/streak-store";
import { useJarvis } from "./JarvisContext";

const PLATFORMS: Array<{
  key: "leetcode" | "gfg" | "codechef" | "hackerrank";
  label: string;
  placeholder: string;
}> = [
  { key: "leetcode", label: "LeetCode", placeholder: "leetcode_username" },
  { key: "gfg", label: "GeeksforGeeks", placeholder: "gfg_handle" },
  { key: "codechef", label: "CodeChef", placeholder: "codechef_handle" },
  { key: "hackerrank", label: "HackerRank", placeholder: "hackerrank_user" },
];

export function CodingStatsHub() {
  const {
    coreColor,
    creatorProfile,
    codingStats,
    statsLoading,
    refreshCreatorProfile,
    pullCodingStats,
    speak,
  } = useJarvis();

  const [handles, setHandles] = useState({
    leetcode: "",
    gfg: "",
    codechef: "",
    hackerrank: "",
  });
  const [saving, setSaving] = useState(false);
  const [linkingPlatform, setLinkingPlatform] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [agentState, setAgentState] = useState<AgentMemoryState | null>(null);

  useEffect(() => {
    if (creatorProfile?.handles) {
      setHandles({
        leetcode: creatorProfile.handles.leetcode || "",
        gfg: creatorProfile.handles.gfg || "",
        codechef: creatorProfile.handles.codechef || "",
        hackerrank: creatorProfile.handles.hackerrank || "",
      });
    }
  }, [creatorProfile]);

  useEffect(() => {
    fetch("/api/agent/state")
      .then((r) => r.json())
      .then((s: AgentMemoryState) => setAgentState(s))
      .catch(() => {});
  }, [codingStats]);

  async function handleSaveAndPull(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusNote(null);
    try {
      await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handles }),
      });
      await refreshCreatorProfile();
      const snap = await pullCodingStats(handles);
      if (snap) {
        const linked = snap.platforms.filter((p) => p.ok).length;
        const msg = `Synced ${linked}/4 profiles — ${snap.combinedSolved} combined solved.`;
        setStatusNote(msg);
        speak(msg);
      }
    } catch {
      setStatusNote("Failed to save handles.");
    } finally {
      setSaving(false);
    }
  }

  async function handleLinkBrowser(
    platform: "leetcode" | "gfg" | "codechef" | "hackerrank"
  ) {
    setLinkingPlatform(platform);
    setStatusNote(null);
    try {
      const res = await fetch("/api/coding/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform }),
      });
      const data = (await res.json()) as { message?: string };
      if (data.message) setStatusNote(data.message);
    } catch {
      setStatusNote(`Could not open ${platform} browser session.`);
    } finally {
      setLinkingPlatform(null);
    }
  }

  return (
    <section
      id="stats-hub"
      className="hud-panel rounded-3xl border bg-[#040711]/90 p-5 sm:p-7 backdrop-blur-xl space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-mono tracking-widest text-zinc-400">
            <Trophy className="h-3.5 w-3.5" style={{ color: coreColor }} />
            UNIFIED CODING TELEMETRY &amp; DAILY STREAK ENGINE
          </div>
          <h2 className="mt-1 text-xl sm:text-2xl font-black text-white">
            Coding Profiles &amp; Live Statistics
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-mono font-bold text-amber-300">
            <Flame className="h-3.5 w-3.5" />
            LOCAL STREAK: {agentState?.streakDays ?? 0}d
          </div>
          <button
            type="button"
            disabled={statsLoading}
            onClick={() => void pullCodingStats(handles)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-mono font-bold text-zinc-950 transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
            style={{ backgroundColor: coreColor }}
          >
            {statsLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Pull All Stats
          </button>
        </div>
      </div>

      {/* Linked Profile Handles + Browser Session Linking */}
      <form
        onSubmit={handleSaveAndPull}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
      >
        {PLATFORMS.map((p) => (
          <div key={p.key} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-mono text-zinc-300">
                {p.label}
              </label>
              <button
                type="button"
                disabled={linkingPlatform === p.key}
                onClick={() => void handleLinkBrowser(p.key)}
                className="inline-flex items-center gap-1 text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                title={`Open ${p.label} login in persistent RIAS Chrome profile`}
              >
                <Link2 className="h-3 w-3" style={{ color: coreColor }} />
                {linkingPlatform === p.key ? "Opening..." : "Sign in"}
              </button>
            </div>
            <input
              type="text"
              value={handles[p.key]}
              onChange={(e) =>
                setHandles((prev) => ({ ...prev, [p.key]: e.target.value }))
              }
              placeholder={p.placeholder}
              className="w-full rounded-xl border border-white/15 bg-black/55 px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/40"
            />
          </div>
        ))}

        <button
          type="submit"
          disabled={saving || statsLoading}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-mono font-semibold text-white hover:bg-white/20 cursor-pointer disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          Save &amp; Sync
        </button>
      </form>

      {statusNote && (
        <div className="rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-xs font-mono text-zinc-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{statusNote}</span>
        </div>
      )}

      {/* Platform Stat Cards */}
      {codingStats ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
            <span>
              COMBINED SOLVED:{" "}
              <strong className="text-white">{codingStats.combinedSolved}</strong>
            </span>
            <span>
              SYNCED: {new Date(codingStats.fetchedAt).toLocaleString()}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {codingStats.platforms.map((stat) => (
              <div
                key={stat.platform}
                className="rounded-2xl border border-white/10 bg-black/50 p-4 flex flex-col justify-between space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-mono uppercase text-zinc-400">
                      {stat.platform}
                    </div>
                    <div className="text-sm font-bold font-mono text-white truncate max-w-[150px]">
                      {stat.handle || "Not linked"}
                    </div>
                  </div>
                  <a
                    href={stat.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-zinc-500 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>

                {stat.ok ? (
                  <div className="space-y-1.5">
                    <div
                      className="text-3xl font-black font-mono"
                      style={{ color: coreColor }}
                    >
                      {stat.totalSolved ?? 0}
                      <span className="text-xs font-normal text-zinc-400 ml-1.5">
                        solved
                      </span>
                    </div>

                    {stat.easySolved !== undefined && (
                      <div className="flex gap-2 text-[11px] font-mono">
                        <span className="text-emerald-400">E:{stat.easySolved}</span>
                        <span className="text-amber-400">M:{stat.mediumSolved}</span>
                        <span className="text-rose-400">H:{stat.hardSolved}</span>
                      </div>
                    )}

                    <div className="text-[11px] font-mono text-zinc-300 space-y-0.5">
                      {stat.rating !== undefined && (
                        <div>Rating: {stat.rating}</div>
                      )}
                      {stat.rank && <div>Rank: {stat.rank}</div>}
                      {stat.streak !== undefined && (
                        <div>Platform Streak: {stat.streak}d</div>
                      )}
                      {stat.extra && (
                        <div className="text-zinc-400">{stat.extra}</div>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs font-mono text-zinc-500">
                    {stat.error || "Add username above and click Save & Sync."}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-white/15 bg-black/40 p-6 text-center text-xs font-mono text-zinc-400">
          Enter your LeetCode, GeeksforGeeks, CodeChef, and HackerRank usernames above and click{" "}
          <strong className="text-white">Save &amp; Sync</strong> (or say{" "}
          <strong className="text-white">&ldquo;Pull stats&rdquo;</strong>).
        </div>
      )}

      {/* Daily History Log */}
      {agentState && agentState.solvedHistory.length > 0 && (
        <div className="border-t border-white/10 pt-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-mono font-semibold text-zinc-300">
            <Award className="h-3.5 w-3.5 text-emerald-400" />
            RECENT VERIFIED DAILY SUBMISSIONS ({agentState.solvedHistory.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {agentState.solvedHistory.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/45 px-3.5 py-2.5 text-xs font-mono"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">
                    {item.title}
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    {item.platform.toUpperCase()} • {item.difficulty} •{" "}
                    {item.language}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                    item.testsPassed
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                      : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                  }`}
                >
                  {item.testsPassed ? "VERIFIED" : "FAILED"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
