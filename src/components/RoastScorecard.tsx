import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Flame,
  Gauge,
  Globe,
  Info,
} from "lucide-react";
import { PERSONAS } from "@/lib/personas";
import type { CritiqueItem, RoastRecord } from "@/lib/types";
import { scoreColorClasses } from "@/lib/utils";
import { BeforeAfterFixes } from "./BeforeAfterFixes";
import { ShareBar } from "./ShareBar";

interface RoastScorecardProps {
  roast: RoastRecord;
}

const SUB_SCORE_LABELS: Array<{
  key: keyof RoastRecord["subScores"];
  label: string;
}> = [
  { key: "clarity", label: "Clarity" },
  { key: "trust", label: "Trust Signals" },
  { key: "hierarchy", label: "Visual Hierarchy" },
  { key: "ctaPunch", label: "CTA Punch" },
];

function SeverityBadge({ severity }: { severity: CritiqueItem["severity"] }) {
  if (severity === "critical") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-300 font-mono">
        <Flame className="h-3 w-3" />
        Critical
      </span>
    );
  }
  if (severity === "warning") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300 font-mono">
        <AlertTriangle className="h-3 w-3" />
        Warning
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-300 font-mono">
      <Info className="h-3 w-3" />
      Nit
    </span>
  );
}

export function RoastScorecard({ roast }: RoastScorecardProps) {
  const persona = PERSONAS[roast.persona];
  const colors = scoreColorClasses(roast.overallScore);
  const circumference = 2 * Math.PI * 52;
  const dashOffset =
    circumference -
    (Math.max(0, Math.min(100, roast.overallScore)) / 100) * circumference;

  return (
    <div className="mx-auto max-w-6xl px-6 py-10 space-y-10">
      {/* Demo Fallback Banner if no GROQ_API_KEY */}
      {roast.isDemoFallback && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs font-mono text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>DOM HEURISTIC MODE:</strong> Click{" "}
            <span className="underline">SETUP GROQ KEY</span> in the top HUD or
            add <code className="rounded bg-black/50 px-1.5 py-0.5">GROQ_API_KEY</code>{" "}
            to <code className="rounded bg-black/50 px-1.5 py-0.5">.env.local</code>{" "}
            for Llama 4 / Llama 3.3 Groq teardowns.
          </span>
          <span className="text-amber-300">{roast.modelUsed}</span>
        </div>
      )}

      {/* Top Hero Scorecard */}
      <div className="hud-panel rounded-3xl border bg-[#050914]/85 p-6 sm:p-8 backdrop-blur-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-white/10">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1 text-xs font-mono text-zinc-200">
                <span>{persona.emoji}</span>
                {persona.name}
              </span>
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-mono font-semibold text-amber-300">
                {roast.badgeTitle}
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-mono text-zinc-400">
                {roast.modelUsed}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white font-mono break-all">
                {roast.domain}
              </h1>
              <a
                href={roast.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/50 px-2.5 py-1 text-xs font-mono text-zinc-400 hover:text-white"
              >
                Visit
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <ShareBar
            slug={roast.slug}
            domain={roast.domain}
            score={roast.overallScore}
            grade={roast.grade}
            verdict={roast.oneLineVerdict}
          />
        </div>

        {/* Score Dial + Verdict + Sub-scores */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-4 flex items-center gap-6">
            <div className="relative h-32 w-32 shrink-0">
              <svg className="h-32 w-32 -rotate-90" viewBox="0 0 120 120">
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="9"
                  className="text-white/10"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className={colors.ring}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className={`text-3xl font-black font-mono ${colors.text}`}>
                  {roast.overallScore}
                </span>
                <span className="text-[11px] font-mono text-zinc-400">
                  GRADE {roast.grade}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div
                className={`inline-block rounded-lg border px-2.5 py-0.5 text-xs font-mono font-semibold ${colors.bg} ${colors.text}`}
              >
                {colors.label}
              </div>
              <div className="text-xs text-zinc-400 font-mono">
                {roast.scraped.wordCount} words • {roast.scraped.loadTimeMs}ms
              </div>
              <div className="text-xs text-zinc-500 font-mono">
                {roast.views} views
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-5">
            <blockquote className="rounded-2xl border border-white/15 bg-black/55 p-5 text-lg sm:text-xl font-semibold text-zinc-100 leading-snug">
              &ldquo;{roast.oneLineVerdict}&rdquo;
            </blockquote>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {SUB_SCORE_LABELS.map(({ key, label }) => {
                const value = roast.subScores[key];
                const barColor =
                  value >= 80
                    ? "bg-emerald-400"
                    : value >= 60
                    ? "bg-amber-400"
                    : "bg-orange-500";
                return (
                  <div
                    key={key}
                    className="rounded-xl border border-white/10 bg-black/50 p-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-400">{label}</span>
                      <span className="font-mono font-bold text-white">
                        {value}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${value}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Screenshot + Extracted Signals + Critiques */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-4">
          <div className="hud-panel rounded-2xl border bg-[#050914]/85 overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5 bg-black/50">
              <div className="flex items-center gap-2 text-xs font-mono text-zinc-300">
                <Globe className="h-3.5 w-3.5 text-zinc-400" />
                TARGET FOLD SNAPSHOT
              </div>
              <span className="text-[10px] font-mono uppercase text-zinc-500">
                {roast.scraped.screenshotSource}
              </span>
            </div>

            {roast.screenshotDataUrl ? (
              <img
                src={roast.screenshotDataUrl}
                alt={`Desktop screenshot of ${roast.domain}`}
                className="w-full h-auto object-cover border-b border-white/10"
              />
            ) : (
              <div className="p-6 text-center bg-black/50 border-b border-white/10">
                <Gauge className="h-8 w-8 mx-auto text-zinc-600" />
                <p className="mt-2 text-xs font-mono font-medium text-zinc-300">
                  LIVE DOM ANALYZED ({roast.scraped.wordCount} WORDS)
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Screenshot unavailable for this host—critiqued from live page structure and copy.
                </p>
              </div>
            )}

            <div className="p-4 space-y-2.5 text-xs">
              <div>
                <span className="text-zinc-500 uppercase tracking-wider text-[10px] font-mono font-semibold">
                  Page Title
                </span>
                <p className="text-zinc-200 font-medium mt-0.5">
                  {roast.scraped.title}
                </p>
              </div>
              <div>
                <span className="text-zinc-500 uppercase tracking-wider text-[10px] font-mono font-semibold">
                  Detected CTAs ({roast.scraped.ctas.length})
                </span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {roast.scraped.ctas.length ? (
                    roast.scraped.ctas.slice(0, 6).map((cta) => (
                      <span
                        key={cta}
                        className="rounded-md border border-white/10 bg-black/50 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                      >
                        {cta}
                      </span>
                    ))
                  ) : (
                    <span className="text-orange-400">No clear CTA detected</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="hud-panel rounded-2xl border bg-[#050914]/85 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-mono font-semibold text-zinc-300">
                OG SHARE CARD (X / WHATSAPP)
              </span>
              <span className="text-[10px] font-mono text-zinc-500">
                1200×630 PNG
              </span>
            </div>
            <img
              src={`/r/${roast.slug}/opengraph-image`}
              alt={`Share card for ${roast.domain}`}
              className="w-full rounded-xl border border-white/10"
            />
          </div>
        </div>

        {/* Critiques List */}
        <div className="lg:col-span-7 space-y-4">
          <h2 className="text-xl font-bold font-mono text-white flex items-center gap-2">
            <Flame className="h-5 w-5 text-orange-500" />
            DIAGNOSTIC TEARDOWN
          </h2>

          <div className="space-y-3.5">
            {roast.critiques.map((item, idx) => (
              <div
                key={`${item.area}-${idx}`}
                className="hud-panel rounded-2xl border bg-[#050914]/85 p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-white">
                    {item.area}
                  </h3>
                  <SeverityBadge severity={item.severity} />
                </div>

                <p className="text-sm text-zinc-300 leading-relaxed">
                  {item.roast}
                </p>

                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-emerald-200 leading-relaxed">
                    <span className="font-semibold">Fix:</span> {item.fix}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <BeforeAfterFixes
        domain={roast.domain}
        heroRewrite={roast.heroRewrite}
        quickFixes={roast.quickFixes}
      />
    </div>
  );
}
