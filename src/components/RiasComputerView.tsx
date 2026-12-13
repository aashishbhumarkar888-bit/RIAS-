"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Monitor,
  Pause,
  Play,
  Square,
} from "lucide-react";
import { useJarvis } from "./JarvisContext";

interface StreamFrame {
  connected: boolean;
  url?: string;
  title?: string;
  dataUrl?: string;
  state: {
    paused: boolean;
    aborted: boolean;
    checkpointReason: string | null;
    statusLabel: string;
    lastFrameAt: string | null;
  };
  visionWatch?: {
    enabled: boolean;
    frameHash: string;
    screenChanged: boolean;
    lastChangeAgoSec: number;
    idleTokensUsed: number;
  };
}

export function RiasComputerView() {
  const { coreColor, isRoasting } = useJarvis();
  const [frame, setFrame] = useState<StreamFrame | null>(null);
  const [streamEnabled, setStreamEnabled] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (!streamEnabled) return;
    const es = new EventSource("/api/computer/stream");
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as StreamFrame;
        setFrame(parsed);
      } catch {
        // Ignore malformed frame
      }
    };
    return () => es.close();
  }, [streamEnabled]);

  async function sendControl(
    action: "focus" | "pause" | "resume" | "abort" | "open" | "vision_on" | "vision_off",
    url?: string
  ) {
    setBusyAction(action);
    try {
      await fetch("/api/computer/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, url }),
      });
    } finally {
      setBusyAction(null);
    }
  }

  const connected = Boolean(frame?.connected);
  const paused = Boolean(frame?.state?.paused);
  const checkpoint = frame?.state?.checkpointReason;

  return (
    <div className="rounded-3xl border border-white/15 bg-[#040711]/95 p-4 backdrop-blur-xl shadow-[0_0_45px_rgba(var(--jarvis-rgb),0.12)] space-y-3">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Monitor className="h-4 w-4" style={{ color: coreColor }} />
          <span className="text-xs font-mono font-bold tracking-wider text-white">
            RIAS COMPUTER // LIVE CHROME CDP
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-mono ${
              connected
                ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border border-zinc-700 bg-white/5 text-zinc-400"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connected
                  ? isRoasting
                    ? "bg-emerald-400 animate-ping"
                    : "bg-emerald-400"
                  : "bg-zinc-500"
              }`}
            />
            {connected ? "ATTACHED :9222" : "STANDBY"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void sendControl(connected ? "focus" : "open")}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-mono text-zinc-200 hover:bg-white/15 cursor-pointer"
          >
            <ExternalLink className="h-3 w-3" style={{ color: coreColor }} />
            {connected ? "Focus Chrome" : "Launch Chrome"}
          </button>

          {paused || checkpoint ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void sendControl("resume")}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-mono font-bold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
            >
              <Play className="h-3 w-3 fill-current" />
              Resume Mission
            </button>
          ) : (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void sendControl("pause")}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-mono text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              <Pause className="h-3 w-3" />
              Pause / Take Over
            </button>
          )}

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void sendControl("abort")}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[10px] font-mono text-rose-200 hover:bg-rose-500/25 cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Abort
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void sendControl(
                frame?.visionWatch?.enabled === false ? "vision_on" : "vision_off"
              )
            }
            className={`rounded-lg border px-2 py-1 text-[10px] font-mono cursor-pointer ${
              frame?.visionWatch?.enabled === false
                ? "border-white/10 bg-black/50 text-zinc-400"
                : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
            }`}
          >
            {frame?.visionWatch?.enabled === false
              ? "Vision Watch: OFF"
              : "Vision Watch: ON"}
          </button>

          <button
            type="button"
            onClick={() => setStreamEnabled((v) => !v)}
            className="rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
          >
            {streamEnabled ? "Feed: ON" : "Feed: OFF"}
          </button>
        </div>
      </div>

      {/* URL & Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-1.5 text-[11px] font-mono">
        <span className="text-zinc-300 truncate max-w-md">
          {frame?.url || "chrome://newtab (command RIAS to open any site or Google Doc)"}
        </span>
        <span className="text-zinc-400 truncate">
          {frame?.visionWatch?.enabled !== false && connected
            ? `Observing Chrome • 0 idle tokens • Last change: ${frame?.visionWatch?.lastChangeAgoSec ?? 0}s ago`
            : frame?.state?.statusLabel || "Ready"}
        </span>
      </div>

      {/* Human Checkpoint Alert */}
      {checkpoint && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-xs text-amber-100">
          <div className="flex items-center gap-2 font-mono">
            <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" />
            <span>HUMAN CHECKPOINT: {checkpoint}</span>
          </div>
          <button
            type="button"
            onClick={() => void sendControl("resume")}
            className="rounded-lg bg-amber-400 px-3 py-1 text-[11px] font-mono font-bold text-zinc-950 cursor-pointer"
          >
            I Completed It — Resume
          </button>
        </div>
      )}

      {/* Viewport Display */}
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#02040a] flex items-center justify-center">
        {frame?.dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={frame.dataUrl}
            alt="RIAS Live Chrome Viewport"
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="text-center px-6 space-y-2">
            <Monitor className="h-8 w-8 mx-auto text-zinc-600" />
            <p className="text-xs font-mono text-zinc-400">
              Chrome CDP viewport preview standby. Click &ldquo;Launch Chrome&rdquo; or tell RIAS to browse any website or create a Google Doc.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
