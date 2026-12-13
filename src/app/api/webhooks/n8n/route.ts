import { NextResponse } from "next/server";
import { z } from "zod";
import { runAutonomousAgent } from "@/lib/agent/engine";
import { addChronicleFact } from "@/lib/memory/chronicles";

const InboundN8nSchema = z.object({
  event: z.string().min(1),
  goal: z.string().optional(),
  note: z.string().optional(),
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
});

export async function POST(request: Request) {
  const configuredSecret = process.env.N8N_API_SECRET?.trim();
  const providedSecret = request.headers.get("x-rias-secret")?.trim();

  if (configuredSecret && providedSecret !== configuredSecret) {
    return NextResponse.json(
      { error: "Unauthorized n8n webhook signature." },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const parsed = InboundN8nSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid webhook payload." }, { status: 400 });
    }

    if (parsed.data.note) {
      await addChronicleFact({
        category: parsed.data.category || "internship",
        content: parsed.data.note,
        source_session_id: `n8n:${parsed.data.event}`,
        confidence: 0.9,
      });
    }

    let agentReply = "";
    if (parsed.data.goal) {
      await runAutonomousAgent({
        goal: parsed.data.goal,
        channel: "console",
        onEvent: (ev) => {
          if (ev.type === "final") agentReply = ev.reply;
        },
      });
    }

    return NextResponse.json({
      ok: true,
      event: parsed.data.event,
      agentReply: agentReply || undefined,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "n8n webhook processing failed." },
      { status: 500 }
    );
  }
}
