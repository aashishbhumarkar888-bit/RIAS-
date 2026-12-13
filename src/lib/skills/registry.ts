import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "@/lib/db/mongodb";

export type AutonomyTier = "TIER_1_AUTO" | "TIER_2_NOTIFY" | "TIER_3_CONFIRM";

export interface SkillDefinition {
  name: string;
  description: string;
  triggers: string[];
  autonomy_tier: AutonomyTier;
  version: number;
  instructions: string;
  changelog?: string[];
  updatedAt: string;
}

export type SkillSummary = Pick<
  SkillDefinition,
  "name" | "description" | "triggers" | "autonomy_tier" | "version"
>;

const SKILLS_DIR = path.join(process.cwd(), "skills");

function parseFrontmatterSkill(raw: string, fallbackName: string): SkillDefinition {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  const meta: Record<string, string> = {};
  let body = raw;

  if (match) {
    body = match[2].trim();
    for (const line of match[1].split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim();
      meta[k] = v;
    }
  }

  const tier =
    meta.autonomy_tier === "TIER_2_NOTIFY" ||
    meta.autonomy_tier === "TIER_3_CONFIRM"
      ? meta.autonomy_tier
      : "TIER_1_AUTO";

  return {
    name: meta.name || fallbackName,
    description: meta.description || "Reusable RIAS procedural workflow.",
    triggers: (meta.triggers || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    autonomy_tier: tier,
    version: Number(meta.version || 1) || 1,
    instructions: body,
    changelog: [],
    updatedAt: new Date().toISOString(),
  };
}

function serializeSkillMarkdown(skill: SkillDefinition): string {
  return `---
name: ${skill.name}
description: ${skill.description}
triggers: ${skill.triggers.join(", ")}
autonomy_tier: ${skill.autonomy_tier}
version: ${skill.version}
---

${skill.instructions.trim()}
`;
}

async function readFilesystemSkills(): Promise<SkillDefinition[]> {
  try {
    const dirs = await readdir(SKILLS_DIR, { withFileTypes: true });
    const loaded = await Promise.all(
      dirs
        .filter((d) => d.isDirectory())
        .map(async (d) => {
          try {
            const mdPath = path.join(SKILLS_DIR, d.name, "SKILL.md");
            const raw = await readFile(mdPath, "utf8");
            return parseFrontmatterSkill(raw, d.name);
          } catch {
            return null;
          }
        })
    );
    return loaded.filter((s): s is SkillDefinition => Boolean(s));
  } catch {
    return [];
  }
}

export async function listAllSkills(): Promise<SkillDefinition[]> {
  const fsSkills = await readFilesystemSkills();
  const byName = new Map<string, SkillDefinition>();
  for (const s of fsSkills) byName.set(s.name, s);

  try {
    const db = await getMongoDb();
    if (db) {
      const col = db.collection<SkillDefinition>("agent_skills");
      const dbSkills = await col.find({}, { projection: { _id: 0 } }).toArray();

      // Seed missing filesystem skills into MongoDB
      for (const fsSkill of fsSkills) {
        if (!dbSkills.some((d) => d.name === fsSkill.name)) {
          await col.updateOne(
            { name: fsSkill.name },
            { $setOnInsert: fsSkill },
            { upsert: true }
          );
        }
      }

      for (const dbSkill of dbSkills) {
        const existing = byName.get(dbSkill.name);
        if (!existing || dbSkill.version >= existing.version) {
          byName.set(dbSkill.name, dbSkill);
        }
      }
    }
  } catch (err) {
    console.warn("Mongo listAllSkills fallback:", err);
  }

  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

// Level 0: Compact skill summaries for system prompt injection
export async function listSkillSummaries(): Promise<SkillSummary[]> {
  const all = await listAllSkills();
  return all.map((s) => ({
    name: s.name,
    description: s.description,
    triggers: s.triggers,
    autonomy_tier: s.autonomy_tier,
    version: s.version,
  }));
}

// Level 1: Load full workflow instructions on demand
export async function loadSkillInstructions(
  name: string
): Promise<SkillDefinition | null> {
  const clean = name.trim().toLowerCase();
  const all = await listAllSkills();
  return (
    all.find((s) => s.name.toLowerCase() === clean) ||
    all.find((s) => s.name.toLowerCase().includes(clean)) ||
    null
  );
}

// Level 2: Create or refine a procedural skill after corrections/learnings
export async function createOrRefineSkill(input: {
  name: string;
  description?: string;
  triggers?: string[];
  autonomy_tier?: AutonomyTier;
  instructions: string;
  changelogNote?: string;
}): Promise<SkillDefinition> {
  const slug = input.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) throw new Error("Skill name cannot be empty.");

  const existing = await loadSkillInstructions(slug);
  const now = new Date().toISOString();
  const next: SkillDefinition = {
    name: slug,
    description:
      input.description?.trim() ||
      existing?.description ||
      "Custom learned workflow.",
    triggers:
      input.triggers && input.triggers.length > 0
        ? input.triggers
        : existing?.triggers || [slug],
    autonomy_tier:
      input.autonomy_tier || existing?.autonomy_tier || "TIER_1_AUTO",
    version: existing ? existing.version + 1 : 1,
    instructions: input.instructions.trim(),
    changelog: [
      `v${existing ? existing.version + 1 : 1} (${now.slice(0, 10)}): ${
        input.changelogNote || "Created/updated via RIAS"
      }`,
      ...(existing?.changelog || []),
    ].slice(0, 10),
    updatedAt: now,
  };

  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection<SkillDefinition>("agent_skills")
        .updateOne({ name: slug }, { $set: next }, { upsert: true });
    }
  } catch (err) {
    console.warn("Mongo createOrRefineSkill fallback:", err);
  }

  try {
    const dir = path.join(SKILLS_DIR, slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "SKILL.md"), serializeSkillMarkdown(next), "utf8");
  } catch {
    // Ignore on read-only serverless fs
  }

  return next;
}
