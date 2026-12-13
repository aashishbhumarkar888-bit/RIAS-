import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createOrRefineSkill,
  listAllSkills,
  loadSkillInstructions,
} from "@/lib/skills/registry";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const name = url.searchParams.get("name")?.trim();
  if (name) {
    const skill = await loadSkillInstructions(name);
    if (!skill) {
      return NextResponse.json({ error: "Skill not found." }, { status: 404 });
    }
    return NextResponse.json({ skill });
  }
  const skills = await listAllSkills();
  return NextResponse.json({ skills });
}

const SkillSchema = z.object({
  name: z.string().min(2).max(60),
  description: z.string().min(4).max(240).optional(),
  triggers: z.array(z.string()).optional(),
  autonomy_tier: z
    .enum(["TIER_1_AUTO", "TIER_2_NOTIFY", "TIER_3_CONFIRM"])
    .optional(),
  instructions: z.string().min(10).max(8000),
  changelogNote: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = SkillSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid skill payload." },
        { status: 400 }
      );
    }
    const skill = await createOrRefineSkill(parsed.data);
    return NextResponse.json({ skill }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save skill." },
      { status: 500 }
    );
  }
}
