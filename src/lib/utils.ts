export function normalizeTargetUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Please enter a website URL.");
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("That doesn't look like a valid URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }

  if (!parsed.hostname || !parsed.hostname.includes(".")) {
    throw new Error("Please enter a public domain (for example: stripe.com).");
  }

  return parsed;
}

export function scoreToGrade(score: number): string {
  if (score >= 92) return "S";
  if (score >= 82) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  if (score >= 40) return "D";
  return "F";
}

export function scoreColorClasses(score: number): {
  text: string;
  ring: string;
  bg: string;
  label: string;
} {
  if (score >= 80) {
    return {
      text: "text-emerald-400",
      ring: "stroke-emerald-400",
      bg: "bg-emerald-500/15 border-emerald-500/30",
      label: "Ship-Ready",
    };
  }
  if (score >= 60) {
    return {
      text: "text-amber-400",
      ring: "stroke-amber-400",
      bg: "bg-amber-500/15 border-amber-500/30",
      label: "Needs Polish",
    };
  }
  return {
    text: "text-orange-500",
    ring: "stroke-orange-500",
    bg: "bg-orange-500/15 border-orange-500/30",
    label: "Crispy Roast",
  };
}

export function domainSlugPrefix(domain: string): string {
  return domain
    .replace(/^www\./i, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 22);
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
