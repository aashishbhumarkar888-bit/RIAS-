import { NextResponse } from "next/server";
import { z } from "zod";
import { getCreatorProfile, saveCreatorProfile } from "@/lib/db/rias-repo";

const UpdateProfileSchema = z.object({
  creatorName: z.string().min(1).max(60).optional(),
  greetingTemplate: z.string().min(1).max(240).optional(),
  voiceConfig: z
    .object({
      voiceName: z.string().max(120).optional(),
      pitch: z.number().min(0.5).max(1.8).optional(),
      rate: z.number().min(0.6).max(1.6).optional(),
      autoSpeak: z.boolean().optional(),
      customVoiceSampleDataUrl: z.string().max(600_000).optional(),
    })
    .optional(),
  handles: z
    .object({
      leetcode: z.string().max(80).optional(),
      gfg: z.string().max(80).optional(),
      codechef: z.string().max(80).optional(),
      hackerrank: z.string().max(80).optional(),
    })
    .optional(),
});

export async function GET() {
  const profile = await getCreatorProfile();
  return NextResponse.json({ profile });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid profile payload." },
        { status: 400 }
      );
    }

    const current = await getCreatorProfile();
    const data = parsed.data;
    const saved = await saveCreatorProfile({
      creatorName: data.creatorName ?? current.creatorName,
      greetingTemplate: data.greetingTemplate ?? current.greetingTemplate,
      voiceConfig: {
        ...current.voiceConfig,
        ...(data.voiceConfig || {}),
      },
      handles: {
        ...current.handles,
        ...(data.handles || {}),
      },
    });

    return NextResponse.json({ profile: saved });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save profile." },
      { status: 500 }
    );
  }
}
