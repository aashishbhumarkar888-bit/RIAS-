"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUp, Brain, Cpu, Database, Flame, Mic, Volume2 } from "lucide-react";
import { useJarvis } from "./JarvisContext";

interface JarvisHeaderProps {
  showBackButton?: boolean;
  revealOnScroll?: boolean;
}

export function JarvisHeader({
  showBackButton = false,
  revealOnScroll = false,
}: JarvisHeaderProps) {
  const {
    coreColor,
    colorLabel,
    groqSessionKey,
    providerSessionKeys,
    hasServerGroqKey,
    hasMongoDb,
    creatorProfile,
    isListening,
    setGroqModalOpen,
    setChroniclesOpen,
    startVoiceListening,
    stopVoiceListening,
    greetCreator,
  } = useJarvis();

  const [visible, setVisible] = useState(!revealOnScroll);

  useEffect(() => {
    if (!revealOnScroll) {
      setVisible(true);
      return;
    }

    const onScroll = () => {
      const threshold = Math.max(180, window.innerHeight * 0.65);
      setVisible(window.scrollY >= threshold);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [revealOnScroll]);

  const groqReady = Boolean(
    groqSessionKey ||
      providerSessionKeys.openai ||
      providerSessionKeys.gemini ||
      providerSessionKeys.zai ||
      hasServerGroqKey
  );
  const creatorName = creatorProfile?.creatorName || "Aashish Bhumarkar";

  return (
    <header
      className={`fixed top-0 inset-x-0 z-30 border-b border-white/10 bg-[#03060f]/85 backdrop-blur-xl transition-all duration-300 ${
        visible
          ? "opacity-100 translate-y-0"
          : "opacity-0 -translate-y-full pointer-events-none"
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-3">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-950 transition"
            style={{
              backgroundColor: coreColor,
              boxShadow: `0 0 18px rgba(var(--jarvis-rgb), 0.55)`,
            }}
          >
            <Flame className="h-4 w-4 fill-zinc-950" />
          </span>
          <div className="flex items-center gap-2">
            <span className="text-lg font-black tracking-wider text-white font-mono">
              RIAS
            </span>
            <span className="hidden lg:inline-block text-[10px] font-mono text-zinc-400">
              Responsive Intelligence &amp; Autonomous System
            </span>
            <span className="hidden md:inline-block rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-mono text-zinc-300">
              {creatorName.toUpperCase()} // {colorLabel.toUpperCase()}
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          {revealOnScroll && (
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-mono text-zinc-300 hover:text-white cursor-pointer"
            >
              <ArrowUp className="h-3 w-3" />
              Pure Core
            </button>
          )}

          <button
            type="button"
            onClick={() => (isListening ? stopVoiceListening() : startVoiceListening())}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-mono cursor-pointer ${
              isListening
                ? "border-rose-400 bg-rose-500/20 text-rose-200 animate-pulse"
                : "border-white/10 bg-white/5 text-zinc-300 hover:text-white"
            }`}
            title="Voice command"
          >
            <Mic className="h-3.5 w-3.5" style={{ color: coreColor }} />
            <span className="hidden sm:inline">
              {isListening ? "Listening" : "Voice"}
            </span>
          </button>

          <button
            type="button"
            onClick={greetCreator}
            className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-mono text-zinc-300 hover:text-white cursor-pointer"
            title="Speak creator greeting"
          >
            <Volume2 className="h-3.5 w-3.5" style={{ color: coreColor }} />
            Greet
          </button>

          <button
            type="button"
            onClick={() => setChroniclesOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-mono text-zinc-300 hover:text-white cursor-pointer"
            title="Inspect RIAS Chronicles Memory, SOUL.md & Skills"
          >
            <Brain className="h-3.5 w-3.5" style={{ color: coreColor }} />
            <span className="hidden md:inline">Chronicles</span>
          </button>

          <button
            type="button"
            onClick={() => setGroqModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-mono font-semibold transition cursor-pointer ${
              hasMongoDb
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-zinc-700 bg-white/5 text-zinc-300"
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {hasMongoDb ? "MONGO: ON" : "MONGO: SETUP"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setGroqModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-mono font-semibold transition cursor-pointer ${
              groqReady
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>{groqReady ? "AI ENGINE: ONLINE" : "SETUP CORE"}</span>
          </button>

          {showBackButton && (
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-mono font-bold text-zinc-950 transition hover:brightness-110"
              style={{ backgroundColor: coreColor }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              New Target
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
