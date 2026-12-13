"use client";

import { useState } from "react";
import { ArrowRight, Check, Code2, Copy, Sparkles } from "lucide-react";
import type { HeroRewrite, QuickFix } from "@/lib/types";

interface BeforeAfterFixesProps {
  domain: string;
  heroRewrite: HeroRewrite;
  quickFixes: QuickFix[];
}

export function BeforeAfterFixes({
  domain,
  heroRewrite,
  quickFixes,
}: BeforeAfterFixesProps) {
  const [mode, setMode] = useState<"after" | "before">("after");
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  async function copySnippet(snippet: string, idx: number) {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  const isAfter = mode === "after";

  return (
    <section className="space-y-6">
      {/* Live Before / After Hero Toggle */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              Ship Mode • Interactive Hero Rewrite
            </div>
            <h2 className="mt-1 text-xl font-bold text-white">
              Before vs. After First Fold
            </h2>
          </div>

          <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1 self-start">
            <button
              type="button"
              onClick={() => setMode("before")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                !isAfter
                  ? "bg-orange-500/20 text-orange-300 border border-orange-500/40"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Before (Current)
            </button>
            <button
              type="button"
              onClick={() => setMode("after")}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                isAfter
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              After (RIAS Fix)
            </button>
          </div>
        </div>

        {/* Simulated Browser Canvas */}
        <div
          className={`mt-5 rounded-2xl border p-8 sm:p-10 text-center transition-all ${
            isAfter
              ? "border-emerald-500/40 bg-gradient-to-b from-zinc-950 via-zinc-950 to-emerald-950/20"
              : "border-zinc-800 bg-zinc-950"
          }`}
        >
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-[11px] font-mono text-zinc-400">
            <span
              className={`h-2 w-2 rounded-full ${
                isAfter ? "bg-emerald-400" : "bg-orange-500"
              }`}
            />
            {domain} — {isAfter ? "Optimized Fold" : "Live Fold"}
          </div>

          <h3 className="mx-auto max-w-2xl text-2xl sm:text-4xl font-bold tracking-tight text-white">
            {isAfter ? heroRewrite.afterHeadline : heroRewrite.beforeHeadline}
          </h3>
          <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-zinc-400 leading-relaxed">
            {isAfter ? heroRewrite.afterSubhead : heroRewrite.beforeSubhead}
          </p>

          <div className="mt-6 flex justify-center">
            <span
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold ${
                isAfter
                  ? "bg-emerald-500 text-zinc-950 shadow-lg shadow-emerald-500/20"
                  : "border border-zinc-700 bg-zinc-800 text-zinc-300"
              }`}
            >
              {isAfter ? heroRewrite.afterCta : heroRewrite.beforeCta}
              {isAfter && <ArrowRight className="h-4 w-4" />}
            </span>
          </div>
        </div>

        <p className="mt-4 text-xs text-zinc-400 leading-relaxed">
          <span className="font-semibold text-zinc-200">Why this converts better:</span>{" "}
          {heroRewrite.rationale}
        </p>
      </div>

      {/* Copy-Paste Code Fixes */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
          <Code2 className="h-4 w-4 text-emerald-400" />
          Copy-Paste Tailwind Fixes (Ship in 60 seconds)
        </div>

        <div className="grid grid-cols-1 gap-4">
          {quickFixes.map((fix, idx) => (
            <div
              key={`${fix.title}-${idx}`}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/70 overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3 bg-zinc-900">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    {fix.title}
                  </h3>
                  <p className="text-xs text-emerald-400">{fix.impact}</p>
                </div>

                <button
                  type="button"
                  onClick={() => void copySnippet(fix.codeSnippet, idx)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300 cursor-pointer"
                >
                  {copiedIdx === idx ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Snippet
                    </>
                  )}
                </button>
              </div>
              <pre className="overflow-x-auto p-4 text-xs leading-relaxed text-zinc-300 font-mono bg-zinc-950/80">
                <code>{fix.codeSnippet}</code>
              </pre>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
