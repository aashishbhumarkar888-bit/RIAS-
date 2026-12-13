"use client";

import { useState } from "react";
import { Check, Copy, Download, MessageCircle, Share2 } from "lucide-react";

interface ShareBarProps {
  slug: string;
  domain: string;
  score: number;
  grade: string;
  verdict: string;
}

export function ShareBar({
  slug,
  domain,
  score,
  grade,
  verdict,
}: ShareBarProps) {
  const [copied, setCopied] = useState(false);

  function getShareUrl(): string {
    if (typeof window !== "undefined") {
      return `${window.location.origin}/r/${slug}`;
    }
    return `/r/${slug}`;
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(getShareUrl());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  }

  function handleTweet() {
    const shareUrl = getShareUrl();
    const text = `RIAS roasted ${domain} → ${score}/100 (Grade ${grade}) 🔥\n\n"${verdict}"\n\nSee the teardown + copy-paste fixes:`;
    const intent = new URL("https://twitter.com/intent/tweet");
    intent.searchParams.set("text", text);
    intent.searchParams.set("url", shareUrl);
    window.open(intent.toString(), "_blank", "noopener,noreferrer");
  }

  function handleWhatsApp() {
    const shareUrl = getShareUrl();
    const text = `I ran an AI landing page teardown on ${domain} (${score}/100, Grade ${grade}): "${verdict}"\n\nFull scorecard + 3 quick fixes: ${shareUrl}`;
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleCopyLink}
        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-zinc-500 hover:bg-zinc-800 cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-emerald-400" />
            Copied Link
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" />
            Copy Share Link
          </>
        )}
      </button>

      <button
        type="button"
        onClick={handleTweet}
        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-orange-500/60 hover:text-orange-300 cursor-pointer"
      >
        <Share2 className="h-3.5 w-3.5" />
        Post on X
      </button>

      <button
        type="button"
        onClick={handleWhatsApp}
        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 cursor-pointer"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        WhatsApp
      </button>

      <a
        href={`/r/${slug}/opengraph-image`}
        download={`rias-roast-${slug}.png`}
        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:brightness-110"
      >
        <Download className="h-3.5 w-3.5" />
        Download Roast Card
      </a>
    </div>
  );
}
