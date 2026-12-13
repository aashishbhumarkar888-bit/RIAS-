"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Crosshair, Loader2, Sparkles } from "lucide-react";
import { PERSONA_LIST } from "@/lib/personas";
import type { PersonaId } from "@/lib/types";
import { useJarvis } from "./JarvisContext";

const LOADING_STEPS = [
  "Acquiring live target HTML & metadata...",
  "Capturing 1280×800 visual fold...",
  "Routing payload to Groq neural core...",
  "Synthesizing copy-paste Tailwind fixes...",
  "Compiling holographic OG scorecard...",
];

const QUICK_SAMPLES = ["linear.app", "stripe.com", "cal.com"];

export function RoastForm() {
  const router = useRouter();
  const { coreColor, setIsRoasting, groqSessionKey } = useJarvis();
  const [url, setUrl] = useState("");
  const [persona, setPersona] = useState<PersonaId>("yc_partner");
  const [loading, setLoading] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setIsRoasting(loading);
    if (!loading) {
      setStepIdx(0);
      return;
    }
    const id = setInterval(() => {
      setStepIdx((prev) => (prev < LOADING_STEPS.length - 1 ? prev + 1 : prev));
    }, 2200);
    return () => {
      clearInterval(id);
      setIsRoasting(false);
    };
  }, [loading, setIsRoasting]);

  async function submitRoast(targetUrl: string) {
    if (loading) return;
    setError(null);
    const cleaned = targetUrl.trim();
    if (!cleaned) {
      setError("Target coordinates missing — paste a public URL.");
      return;
    }

    setLoading(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (groqSessionKey) {
        headers["x-groq-api-key"] = groqSessionKey;
      }

      const res = await fetch("/api/roast", {
        method: "POST",
        headers,
        body: JSON.stringify({ url: cleaned, persona }),
      });

      const data = (await res.json()) as { slug?: string; error?: string };
      if (!res.ok || !data.slug) {
        throw new Error(data.error || "Could not scan that target URL.");
      }

      router.push(`/r/${data.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scan failed.");
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitRoast(url);
  }

  return (
    <div className="w-full max-w-4xl mx-auto">
      <form
        onSubmit={handleSubmit}
        className="relative rounded-2xl border border-white/15 bg-[#050914]/90 p-2 backdrop-blur-xl transition"
        style={{
          boxShadow: `0 0 36px rgba(var(--jarvis-rgb), 0.14)`,
        }}
      >
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Crosshair
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4"
              style={{ color: coreColor }}
            />
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="LOCK TARGET URL (e.g. yourstartup.com)"
              disabled={loading}
              aria-label="Website URL to roast"
              className="w-full rounded-xl bg-black/65 pl-10 pr-4 py-4 text-sm sm:text-base text-white placeholder:text-zinc-500 focus:outline-none disabled:opacity-60 font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl px-6 py-4 text-sm font-mono font-bold text-zinc-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer shrink-0"
            style={{
              backgroundColor: coreColor,
              boxShadow: `0 0 24px rgba(var(--jarvis-rgb), 0.45)`,
            }}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                SCANNING...
              </>
            ) : (
              <>
                ENGAGE TEARDOWN
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </form>

      {/* Quick Target Chips */}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs font-mono text-zinc-400">
        <span>QUICK TARGETS:</span>
        {QUICK_SAMPLES.map((sample) => (
          <button
            key={sample}
            type="button"
            disabled={loading}
            onClick={() => {
              setUrl(sample);
              void submitRoast(sample);
            }}
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-zinc-300 transition hover:border-white/30 hover:text-white cursor-pointer disabled:opacity-50"
          >
            {sample}
          </button>
        ))}
      </div>

      {/* Persona Selector */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-left">
        {PERSONA_LIST.map((item) => {
          const active = persona === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={loading}
              onClick={() => setPersona(item.id)}
              className={`rounded-xl border p-3.5 transition cursor-pointer ${
                active
                  ? "bg-white/[0.08] text-white"
                  : "border-white/10 bg-[#050914]/70 hover:border-white/25"
              }`}
              style={
                active
                  ? {
                      borderColor: coreColor,
                      boxShadow: `0 0 20px rgba(var(--jarvis-rgb), 0.18)`,
                    }
                  : undefined
              }
            >
              <div className="flex items-center justify-between">
                <span className="text-lg">{item.emoji}</span>
                {active && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-950"
                    style={{ backgroundColor: coreColor }}
                  >
                    ACTIVE
                  </span>
                )}
              </div>
              <div className="mt-2 text-sm font-bold text-zinc-100">
                {item.name}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">
                {item.tagline}
              </p>
            </button>
          );
        })}
      </div>

      {/* Loading Telemetry */}
      {loading && (
        <div
          className="mt-6 rounded-xl border bg-[#050914]/90 p-4 text-left"
          style={{ borderColor: coreColor }}
        >
          <div
            className="flex items-center gap-2.5 text-xs font-mono font-semibold"
            style={{ color: coreColor }}
          >
            <Sparkles className="h-4 w-4 animate-pulse" />
            <span>{LOADING_STEPS[stepIdx]}</span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                backgroundColor: coreColor,
                width: `${((stepIdx + 1) / LOADING_STEPS.length) * 100}%`,
              }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-mono text-rose-200">
          [ERR] {error}
        </div>
      )}
    </div>
  );
}
