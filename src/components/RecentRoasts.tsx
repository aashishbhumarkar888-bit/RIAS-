import Link from "next/link";
import { ArrowUpRight, Eye } from "lucide-react";
import { PERSONAS } from "@/lib/personas";
import type { RoastSummary } from "@/lib/types";
import { formatRelativeTime, scoreColorClasses } from "@/lib/utils";

interface RecentRoastsProps {
  roasts: RoastSummary[];
}

export function RecentRoasts({ roasts }: RecentRoastsProps) {
  if (!roasts.length) return null;

  return (
    <section className="mx-auto max-w-6xl px-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
        <div>
          <h2 className="text-xl font-bold font-mono text-white tracking-tight">
            RECENT TELEMETRY LOGS
          </h2>
          <p className="text-sm text-zinc-400">
            Click any audited target to inspect its scorecard, OG card, and Tailwind fixes.
          </p>
        </div>
        <span className="text-xs font-mono text-zinc-500">
          {roasts.length} PUBLIC LOGS
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {roasts.map((item) => {
          const persona = PERSONAS[item.persona];
          const colors = scoreColorClasses(item.overallScore);
          return (
            <Link
              key={item.slug}
              href={`/r/${item.slug}`}
              className="hud-panel group flex flex-col justify-between rounded-2xl border bg-[#050914]/80 p-5 transition hover:-translate-y-0.5 hover:border-white/35"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-mono text-zinc-400">
                      <span>{persona.emoji}</span>
                      <span>{persona.shortName}</span>
                    </div>
                    <h3 className="mt-1 truncate text-base font-bold text-white font-mono">
                      {item.domain}
                    </h3>
                  </div>

                  <div
                    className={`shrink-0 rounded-xl border px-2.5 py-1 text-center ${colors.bg}`}
                  >
                    <div className={`text-lg font-extrabold leading-none font-mono ${colors.text}`}>
                      {item.overallScore}
                    </div>
                    <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                      Grade {item.grade}
                    </div>
                  </div>
                </div>

                <div className="mt-3 inline-block rounded-md border border-white/10 bg-black/50 px-2 py-0.5 text-[11px] font-mono text-amber-300">
                  {item.badgeTitle}
                </div>

                <p className="mt-3 text-sm text-zinc-300 leading-relaxed line-clamp-3">
                  &ldquo;{item.oneLineVerdict}&rdquo;
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-3 text-xs font-mono text-zinc-500">
                <span className="inline-flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5" />
                  {item.views} • {formatRelativeTime(item.createdAt)}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-zinc-300 group-hover:text-white">
                  INSPECT
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
