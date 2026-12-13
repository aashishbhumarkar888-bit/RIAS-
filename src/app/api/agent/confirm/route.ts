import { NextResponse } from "next/server";
import { z } from "zod";
import { executeConfirmationDecision } from "@/lib/agent/confirm-executor";

const ConfirmSchema = z.object({
  id: z.string().optional(),
  decision: z.enum(["confirm", "cancel"]),
  imap: z
    .object({
      host: z.string().optional(),
      port: z.number().optional(),
      user: z.string().optional(),
      pass: z.string().optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = ConfirmSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid confirmation payload." }, { status: 400 });
    }

    const res = await executeConfirmationDecision({
      id: parsed.data.id,
      decision: parsed.data.decision,
      channel: "console",
      imapOverride: parsed.data.imap,
    });

    if (res.status === "not_found") {
      return NextResponse.json({ error: res.message }, { status: 404 });
    }

    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      item: res.item,
      message: res.message,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Confirmation execution failed.",
      },
      { status: 500 }
    );
  }
}
