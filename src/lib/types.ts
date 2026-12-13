import { z } from "zod";

export const PersonaIdSchema = z.enum([
  "yc_partner",
  "genz_scroller",
  "cro_copywriter",
  "holiday_shopper",
]);

export type PersonaId = z.infer<typeof PersonaIdSchema>;

export const SubScoresSchema = z.object({
  clarity: z.number().min(0).max(100),
  trust: z.number().min(0).max(100),
  hierarchy: z.number().min(0).max(100),
  ctaPunch: z.number().min(0).max(100),
});

export type SubScores = z.infer<typeof SubScoresSchema>;

export const CritiqueItemSchema = z.object({
  area: z.string(),
  severity: z.enum(["critical", "warning", "nit"]),
  roast: z.string(),
  fix: z.string(),
});

export type CritiqueItem = z.infer<typeof CritiqueItemSchema>;

export const HeroRewriteSchema = z.object({
  beforeHeadline: z.string(),
  afterHeadline: z.string(),
  beforeSubhead: z.string(),
  afterSubhead: z.string(),
  beforeCta: z.string(),
  afterCta: z.string(),
  rationale: z.string(),
});

export type HeroRewrite = z.infer<typeof HeroRewriteSchema>;

export const QuickFixSchema = z.object({
  title: z.string(),
  impact: z.string(),
  codeSnippet: z.string(),
  language: z.enum(["html", "tsx"]),
});

export type QuickFix = z.infer<typeof QuickFixSchema>;

export const AiRoastPayloadSchema = z.object({
  overallScore: z.number().min(0).max(100),
  subScores: SubScoresSchema,
  oneLineVerdict: z.string(),
  badgeTitle: z.string(),
  critiques: z.array(CritiqueItemSchema).min(3).max(5),
  heroRewrite: HeroRewriteSchema,
  quickFixes: z.array(QuickFixSchema).min(2).max(3),
});

export type AiRoastPayload = z.infer<typeof AiRoastPayloadSchema>;

export interface ScrapedSite {
  url: string;
  finalUrl: string;
  domain: string;
  title: string;
  description: string;
  h1s: string[];
  h2s: string[];
  ctas: string[];
  bodyExcerpt: string;
  wordCount: number;
  linkCount: number;
  imageCount: number;
  missingAltCount: number;
  hasViewportMeta: boolean;
  loadTimeMs: number;
  screenshotDataUrl?: string;
  screenshotSource: "playwright" | "microlink" | "none";
}

export interface RoastRecord {
  slug: string;
  url: string;
  domain: string;
  persona: PersonaId;
  overallScore: number;
  grade: string;
  subScores: SubScores;
  oneLineVerdict: string;
  badgeTitle: string;
  critiques: CritiqueItem[];
  heroRewrite: HeroRewrite;
  quickFixes: QuickFix[];
  scraped: Omit<ScrapedSite, "bodyExcerpt" | "screenshotDataUrl">;
  screenshotDataUrl?: string;
  modelUsed: string;
  isDemoFallback: boolean;
  createdAt: string;
  views: number;
}

export type RoastSummary = Pick<
  RoastRecord,
  | "slug"
  | "url"
  | "domain"
  | "persona"
  | "overallScore"
  | "grade"
  | "oneLineVerdict"
  | "badgeTitle"
  | "createdAt"
  | "views"
>;
