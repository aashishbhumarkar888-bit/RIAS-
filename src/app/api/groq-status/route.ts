import { NextResponse } from "next/server";
import { fetchInboxEmails } from "@/lib/agent/imap-client";
import {
  getProviderPoolSummary,
  verifyProviderKey,
  type AiProviderId,
} from "@/lib/ai/provider-router";
import {
  getConfiguredMongoUri,
  pingLiveMongo,
  testMongoConnection,
} from "@/lib/db/mongodb";

export async function GET() {
  const providerPool = getProviderPoolSummary();
  const hasServerKey = providerPool.totalKeys > 0;
  const imapConfigured = Boolean(
    process.env.IMAP_USER?.trim() && process.env.IMAP_PASS?.trim()
  );
  const mongoUriPresent = Boolean(getConfiguredMongoUri());
  const mongoPing = mongoUriPresent
    ? await pingLiveMongo()
    : { connected: false, dbName: "rias_os" };

  return NextResponse.json({
    configured: hasServerKey,
    providerPool,
    imapConfigured,
    mongoConfigured: mongoPing.connected,
    mongoDbName: mongoPing.dbName,
    mongoError: mongoPing.error,
    provider: "auto-router",
    visionModel:
      process.env.GROQ_VISION_MODEL?.trim() ||
      "meta-llama/llama-4-scout-17b-16e-instruct",
    textModel:
      process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      mode?: "groq" | "openai" | "gemini" | "zai" | "imap" | "mongodb";
      apiKey?: string;
      mongoUri?: string;
      imap?: { host?: string; port?: number; user?: string; pass?: string };
    };

    if (
      body.mode === "openai" ||
      body.mode === "gemini" ||
      body.mode === "zai"
    ) {
      const result = await verifyProviderKey({
        provider: body.mode as AiProviderId,
        apiKey: body.apiKey || "",
      });
      return NextResponse.json(
        { ok: result.ok, error: result.ok ? undefined : result.detail, detail: result.detail },
        { status: result.ok ? 200 : 400 }
      );
    }

    if (body.mode === "mongodb") {
      const result = await testMongoConnection(body.mongoUri);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (body.mode === "imap") {
      const user = body.imap?.user?.trim() || process.env.IMAP_USER?.trim() || "";
      const pass = body.imap?.pass?.trim() || process.env.IMAP_PASS?.trim() || "";
      const host = body.imap?.host?.trim() || process.env.IMAP_HOST?.trim() || "imap.gmail.com";
      const port = Number(body.imap?.port || process.env.IMAP_PORT || 993);
      if (!user || !pass) {
        return NextResponse.json(
          { ok: false, error: "Provide IMAP email & app password." },
          { status: 400 }
        );
      }
      const inbox = await fetchInboxEmails({ host, port, user, pass }, 3);
      return NextResponse.json({
        ok: true,
        totalMessages: inbox.totalMessages,
        unreadCount: inbox.unreadCount,
      });
    }

    const key = body.apiKey?.trim() || process.env.GROQ_API_KEY?.trim();
    if (!key) {
      return NextResponse.json(
        { ok: false, error: "No Groq API key provided." },
        { status: 400 }
      );
    }

    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Groq rejected key (HTTP ${res.status}).` },
        { status: 401 }
      );
    }

    const json = (await res.json()) as { data?: Array<{ id: string }> };
    const modelIds = (json.data || []).map((m) => m.id);
    return NextResponse.json({
      ok: true,
      modelCount: modelIds.length,
      hasVision: modelIds.some((id) => id.includes("llama-4")),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Verification failed.",
      },
      { status: 500 }
    );
  }
}
