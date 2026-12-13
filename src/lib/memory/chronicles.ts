import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "@/lib/db/mongodb";
import {
  loadPersistentMemory,
  type ConversationMessage,
} from "@/lib/db/rias-repo";

export type ChronicleCategory =
  | "identity"
  | "preference"
  | "project"
  | "goal"
  | "relationship"
  | "internship";

export interface ChronicleFact {
  id: string;
  category: ChronicleCategory;
  content: string;
  source_session_id: string;
  confidence: number;
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectContext {
  id: string;
  slug: string;
  name: string;
  track: "project" | "coursework" | "internship" | "cp";
  active: boolean;
  brief: string;
  techStack: string[];
  nextMilestone: string;
  updatedAt: string;
}

const DATA_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data")
    : path.join(process.cwd(), ".rias-data");

const CHRONICLES_FILE = path.join(DATA_DIR, "chronicles.json");
const CHRONICLES_MD = path.join(DATA_DIR, "CHRONICLES.md");
const PROJECTS_FILE = path.join(DATA_DIR, "projects.json");

const SEED_FACTS: ChronicleFact[] = [
  {
    id: "fact-identity-aashish",
    category: "identity",
    content:
      "Aashish Bhumarkar is RIAS's creator, a B.Tech IT student and full-stack AI & competitive programmer.",
    source_session_id: "seed-v4",
    confidence: 1.0,
    pinned: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "fact-pref-cpp17",
    category: "preference",
    content:
      "Default competitive programming language is concise, modular C++17 STL compiled with g++ -std=c++17.",
    source_session_id: "seed-v4",
    confidence: 1.0,
    pinned: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "fact-project-rias",
    category: "project",
    content:
      "Building RIAS OS v4.0 — a local-first JARVIS/Rias-inspired autonomous AI command center on Next.js, Groq, and MongoDB Atlas.",
    source_session_id: "seed-v4",
    confidence: 0.98,
    pinned: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const SEED_PROJECTS: ProjectContext[] = [
  {
    id: "proj-rias-os",
    slug: "rias-os",
    name: "RIAS OS v4.0",
    track: "project",
    active: true,
    brief:
      "Voice-first autonomous AI command center with 3D holographic core, Chronicles memory, procedural skills, 24/7 daemon, and omnichannel bridges.",
    techStack: ["Next.js 16", "TypeScript", "MongoDB Atlas", "Groq", "Playwright"],
    nextMilestone: "Ship v4.0 autonomous workflows & test all channels live",
    updatedAt: new Date().toISOString(),
  },
  {
    id: "proj-jansetu-ai",
    slug: "jansetu-ai",
    name: "JanSetu AI",
    track: "project",
    active: true,
    brief:
      "Civic AI platform simplifying public grievance resolution and government scheme discovery for citizens.",
    techStack: ["Next.js", "AI Agents", "MongoDB"],
    nextMilestone: "Polish citizen triage flow & impact metrics",
    updatedAt: new Date().toISOString(),
  },
  {
    id: "proj-internship-hunt",
    slug: "internship-hunt",
    name: "SWE & AI-ML Internship Hunt",
    track: "internship",
    active: true,
    brief:
      "Track recruiter emails, online assessments (OAs), referrals, and interview prep across target startups and tech firms.",
    techStack: ["DSA C++17", "System Design", "Full-Stack AI"],
    nextMilestone: "Zero missed OAs via Gmail internship triage skill",
    updatedAt: new Date().toISOString(),
  },
  {
    id: "proj-cpp-cp",
    slug: "cpp-competitive-coding",
    name: "C++17 Competitive Coding Streak",
    track: "cp",
    active: true,
    brief:
      "Maintain daily coding streaks across LeetCode, GeeksforGeeks, CodeChef, and HackerRank with locally verified C++17 STL solutions.",
    techStack: ["C++17 STL", "g++", "Playwright"],
    nextMilestone: "Complete today's LeetCode POTD & sync all 4 profile stats",
    updatedAt: new Date().toISOString(),
  },
];

async function exportChroniclesMarkdown(facts: ChronicleFact[]): Promise<void> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    const lines = [
      "# RIAS Chronicles — Durable Memory Snapshot",
      `Updated: ${new Date().toISOString()}`,
      "",
      ...facts.map(
        (f) =>
          `- [${f.pinned ? "PINNED" : "FACT"}] (${f.category} | conf=${f.confidence.toFixed(
            2
          )} | src=${f.source_session_id}) ${f.content}`
      ),
    ];
    await writeFile(CHRONICLES_MD, lines.join("\n"), "utf8");
  } catch {
    // Non-fatal
  }
}

export async function listChronicles(): Promise<ChronicleFact[]> {
  try {
    const db = await getMongoDb();
    if (db) {
      const docs = await db
        .collection<ChronicleFact>("memory_chronicles")
        .find({}, { projection: { _id: 0 } })
        .sort({ pinned: -1, updated_at: -1 })
        .limit(100)
        .toArray();
      if (docs.length > 0) return docs;

      // Seed defaults once if collection is empty
      await db
        .collection<ChronicleFact>("memory_chronicles")
        .insertMany(SEED_FACTS.map((f) => ({ ...f })));
      await exportChroniclesMarkdown(SEED_FACTS);
      return SEED_FACTS;
    }
  } catch (err) {
    console.warn("Mongo listChronicles fallback:", err);
  }

  try {
    const raw = await readFile(CHRONICLES_FILE, "utf8");
    const parsed = JSON.parse(raw) as ChronicleFact[];
    if (parsed.length > 0) return parsed;
  } catch {
    // Seed below
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(CHRONICLES_FILE, JSON.stringify(SEED_FACTS, null, 2), "utf8");
  await exportChroniclesMarkdown(SEED_FACTS);
  return SEED_FACTS;
}

async function saveChroniclesLocal(facts: ChronicleFact[]): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(CHRONICLES_FILE, JSON.stringify(facts, null, 2), "utf8");
  await exportChroniclesMarkdown(facts);
}

export async function addChronicleFact(input: {
  category: ChronicleCategory;
  content: string;
  source_session_id?: string;
  confidence?: number;
  pinned?: boolean;
}): Promise<ChronicleFact> {
  const now = new Date().toISOString();
  const fact: ChronicleFact = {
    id: `chr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category: input.category,
    content: input.content.trim(),
    source_session_id: input.source_session_id || `session-${now.slice(0, 10)}`,
    confidence: Math.max(0.1, Math.min(1, input.confidence ?? 0.9)),
    pinned: Boolean(input.pinned),
    created_at: now,
    updated_at: now,
  };

  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection<ChronicleFact>("memory_chronicles").insertOne({ ...fact });
    }
  } catch (err) {
    console.warn("Mongo addChronicleFact fallback:", err);
  }

  const all = await listChronicles();
  if (!all.some((f) => f.id === fact.id)) {
    all.unshift(fact);
  }
  await saveChroniclesLocal(all.slice(0, 100));
  return fact;
}

export async function updateChronicleFact(
  id: string,
  patch: Partial<Pick<ChronicleFact, "content" | "category" | "pinned" | "confidence">>
): Promise<ChronicleFact | null> {
  const now = new Date().toISOString();
  const updateFields = { ...patch, updated_at: now };

  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection<ChronicleFact>("memory_chronicles")
        .updateOne({ id }, { $set: updateFields });
    }
  } catch (err) {
    console.warn("Mongo updateChronicleFact fallback:", err);
  }

  const all = await listChronicles();
  const idx = all.findIndex((f) => f.id === id);
  if (idx === -1) return null;
  all[idx] = { ...all[idx], ...updateFields };
  await saveChroniclesLocal(all);
  return all[idx];
}

export async function forgetChronicleFact(idOrMatch: string): Promise<boolean> {
  const clean = idOrMatch.trim();
  if (!clean) return false;

  let removed = false;
  try {
    const db = await getMongoDb();
    if (db) {
      const res = await db.collection<ChronicleFact>("memory_chronicles").deleteOne({
        $or: [
          { id: clean },
          { content: { $regex: clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
        ],
      });
      if (res.deletedCount > 0) removed = true;
    }
  } catch (err) {
    console.warn("Mongo forgetChronicleFact fallback:", err);
  }

  const all = await listChronicles();
  const filtered = all.filter(
    (f) => f.id !== clean && !f.content.toLowerCase().includes(clean.toLowerCase())
  );
  if (filtered.length !== all.length) {
    removed = true;
    await saveChroniclesLocal(filtered);
  }
  return removed;
}

export async function listProjectContexts(): Promise<ProjectContext[]> {
  try {
    const db = await getMongoDb();
    if (db) {
      const docs = await db
        .collection<ProjectContext>("project_contexts")
        .find({}, { projection: { _id: 0 } })
        .sort({ active: -1, updatedAt: -1 })
        .toArray();
      if (docs.length > 0) return docs;
      await db
        .collection<ProjectContext>("project_contexts")
        .insertMany(SEED_PROJECTS.map((p) => ({ ...p })));
      return SEED_PROJECTS;
    }
  } catch (err) {
    console.warn("Mongo listProjectContexts fallback:", err);
  }

  try {
    const raw = await readFile(PROJECTS_FILE, "utf8");
    const parsed = JSON.parse(raw) as ProjectContext[];
    if (parsed.length > 0) return parsed;
  } catch {
    // Seed below
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(PROJECTS_FILE, JSON.stringify(SEED_PROJECTS, null, 2), "utf8");
  return SEED_PROJECTS;
}

export async function upsertProjectContext(
  project: Omit<ProjectContext, "id" | "updatedAt"> & { id?: string }
): Promise<ProjectContext> {
  const now = new Date().toISOString();
  const record: ProjectContext = {
    ...project,
    id: project.id || `proj-${project.slug}`,
    updatedAt: now,
  };

  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection<ProjectContext>("project_contexts")
        .updateOne({ slug: record.slug }, { $set: record }, { upsert: true });
    }
  } catch (err) {
    console.warn("Mongo upsertProjectContext fallback:", err);
  }

  const all = await listProjectContexts();
  const idx = all.findIndex((p) => p.slug === record.slug);
  if (idx !== -1) all[idx] = record;
  else all.unshift(record);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(PROJECTS_FILE, JSON.stringify(all, null, 2), "utf8");
  return record;
}

export async function searchPastSessions(
  query: string,
  limit = 8
): Promise<ConversationMessage[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];

  const tokens = cleaned
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 6);

  try {
    const db = await getMongoDb();
    if (db && tokens.length > 0) {
      const pattern = tokens
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("|");
      const docs = await db
        .collection<ConversationMessage>("conversation_sessions")
        .find(
          { content: { $regex: pattern, $options: "i" } },
          { projection: { _id: 0 } }
        )
        .sort({ createdAt: -1 })
        .limit(limit * 2)
        .toArray();
      if (docs.length > 0) {
        return docs.slice(0, limit);
      }
    }
  } catch (err) {
    console.warn("Mongo searchPastSessions fallback:", err);
  }

  const mem = await loadPersistentMemory();
  const scored = mem.messages
    .map((m) => {
      const lower = m.content.toLowerCase();
      const hits = tokens.reduce((acc, t) => acc + (lower.includes(t) ? 1 : 0), 0);
      return { m, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  return scored.slice(0, limit).map((x) => x.m);
}

/**
 * Selects up to `maxFacts` (default 8) highest-relevance Chronicle facts
 * prioritized by `pinned` status and keyword overlap, capped strictly under ~300 tokens.
 */
export function selectRelevantChronicles(
  facts: ChronicleFact[],
  query: string,
  maxFacts = 8,
  maxTokens = 300
): ChronicleFact[] {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9+]+/)
    .filter((t) => t.length >= 2)
    .slice(0, 12);

  const ranked = [...facts]
    .map((fact) => {
      const lower = `${fact.category} ${fact.content}`.toLowerCase();
      let score = fact.pinned ? 6 : 0;
      for (const tok of tokens) {
        if (lower.includes(tok)) score += 3;
      }
      score += fact.confidence;
      return { fact, score };
    })
    .sort((a, b) => b.score - a.score);

  const charBudget = maxTokens * 4;
  const selected: ChronicleFact[] = [];
  let usedChars = 0;

  for (const { fact } of ranked) {
    if (selected.length >= maxFacts) break;
    const estLineLen = fact.content.length + 28;
    if (selected.length > 0 && usedChars + estLineLen > charBudget) break;
    selected.push(fact);
    usedChars += estLineLen;
  }

  return selected;
}
