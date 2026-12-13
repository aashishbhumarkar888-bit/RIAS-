import { z } from "zod";
import { runAutonomousAgent } from "@/lib/agent/engine";

const AgentRequestSchema = z.object({
  goal: z.string().min(1, "Enter a directive for RIAS.").max(4000),
  channel: z.enum(["voice", "console"]).default("console"),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .optional(),
  allowSampleInbox: z.boolean().optional(),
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
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const parsed = AgentRequestSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({
        error: parsed.error.issues[0]?.message || "Invalid request.",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const groqApiKey = request.headers.get("x-groq-api-key") || undefined;
  const overrideKeys = {
    groq: groqApiKey,
    openai: request.headers.get("x-openai-api-key") || undefined,
    gemini: request.headers.get("x-gemini-api-key") || undefined,
    zai: request.headers.get("x-zai-api-key") || undefined,
  };
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
      };

      try {
        await runAutonomousAgent({
          goal: parsed.data.goal,
          channel: parsed.data.channel,
          history: parsed.data.history,
          groqApiKey,
          overrideKeys,
          imapOverride: parsed.data.imap,
          allowSampleInbox: parsed.data.allowSampleInbox,
          onEvent: (ev) => send(ev),
        });
      } catch (err) {
        send({
          type: "final",
          reply: `Agent error: ${
            err instanceof Error ? err.message : "Execution failed."
          }`,
          modelUsed: "error",
          streakDays: 0,
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
