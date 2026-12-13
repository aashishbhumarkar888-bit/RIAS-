import { NextResponse } from "next/server";
import { z } from "zod";
import { openPersistentCodingSession } from "@/lib/agent/browser-submitter";

const LinkSchema = z.object({
  platform: z.enum(["leetcode", "gfg", "codechef", "hackerrank"]),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = LinkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid platform." }, { status: 400 });
    }

    const result = await openPersistentCodingSession(parsed.data.platform);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : "Failed to open session." },
      { status: 500 }
    );
  }
}
