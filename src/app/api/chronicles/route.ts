import { NextResponse } from "next/server";
import { z } from "zod";
import {
  addChronicleFact,
  forgetChronicleFact,
  listChronicles,
  listProjectContexts,
  searchPastSessions,
  updateChronicleFact,
  upsertProjectContext,
} from "@/lib/memory/chronicles";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim();

  const [facts, projects, searchResults] = await Promise.all([
    listChronicles(),
    listProjectContexts(),
    query ? searchPastSessions(query, 8) : Promise.resolve([]),
  ]);

  return NextResponse.json({ facts, projects, searchResults });
}

const AddFactSchema = z.object({
  type: z.enum(["fact", "project"]).default("fact"),
  category: z
    .enum([
      "identity",
      "preference",
      "project",
      "goal",
      "relationship",
      "internship",
    ])
    .optional(),
  content: z.string().min(1).max(600).optional(),
  pinned: z.boolean().optional(),
  confidence: z.number().min(0.1).max(1).optional(),
  project: z
    .object({
      slug: z.string().min(1),
      name: z.string().min(1),
      track: z.enum(["project", "coursework", "internship", "cp"]),
      active: z.boolean(),
      brief: z.string(),
      techStack: z.array(z.string()),
      nextMilestone: z.string(),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = AddFactSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payload." },
        { status: 400 }
      );
    }

    if (parsed.data.type === "project" && parsed.data.project) {
      const proj = await upsertProjectContext(parsed.data.project);
      return NextResponse.json({ project: proj }, { status: 201 });
    }

    if (!parsed.data.content) {
      return NextResponse.json(
        { error: "Memory content is required." },
        { status: 400 }
      );
    }

    const fact = await addChronicleFact({
      category: parsed.data.category || "preference",
      content: parsed.data.content,
      pinned: parsed.data.pinned,
      confidence: parsed.data.confidence,
      source_session_id: "chronicles-ui",
    });

    return NextResponse.json({ fact }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save memory." },
      { status: 500 }
    );
  }
}

const PatchFactSchema = z.object({
  id: z.string().min(1),
  content: z.string().min(1).max(600).optional(),
  category: z
    .enum([
      "identity",
      "preference",
      "project",
      "goal",
      "relationship",
      "internship",
    ])
    .optional(),
  pinned: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = PatchFactSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid update payload." }, { status: 400 });
    }
    const { id, ...patch } = parsed.data;
    const fact = await updateChronicleFact(id, patch);
    if (!fact) {
      return NextResponse.json({ error: "Fact not found." }, { status: 404 });
    }
    return NextResponse.json({ fact });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update fact." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Fact id required." }, { status: 400 });
  }
  const removed = await forgetChronicleFact(id);
  return NextResponse.json({ ok: removed });
}
