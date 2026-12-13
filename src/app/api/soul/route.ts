import { NextResponse } from "next/server";
import { z } from "zod";
import { loadSoulContract, saveSoulContract } from "@/lib/memory/soul";

export async function GET() {
  const soul = await loadSoulContract();
  return NextResponse.json(soul);
}

const SoulSchema = z.object({
  content: z.string().min(20).max(12000),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = SoulSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid SOUL.md content." }, { status: 400 });
    }
    const saved = await saveSoulContract(parsed.data.content);
    return NextResponse.json({ ok: true, ...saved });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save SOUL.md." },
      { status: 500 }
    );
  }
}
