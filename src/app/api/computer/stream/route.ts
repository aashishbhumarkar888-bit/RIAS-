import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ensureChromeCdp,
  getComputerControlState,
  setComputerControl,
} from "@/lib/agent/chrome-cdp";
import {
  captureAndCompareFrame,
  getLatestScreenState,
  setVisionWatchEnabled,
  startScreenWatcherLoop,
} from "@/lib/agent/screen-watcher";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const encoder = new TextEncoder();
  startScreenWatcherLoop();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      request.signal.addEventListener("abort", () => {
        closed = true;
        try {
          controller.close();
        } catch {
          // Ignore already closed
        }
      });

      const pushFrame = async () => {
        if (closed) return;
        const snap = await captureAndCompareFrame();
        const state = getComputerControlState();
        const payload = `data: ${JSON.stringify({
          connected: snap.connected,
          url: snap.url,
          title: snap.title,
          dataUrl: snap.dataUrl,
          state,
          visionWatch: {
            enabled: snap.enabled,
            frameHash: snap.frameHash,
            screenChanged: snap.screenChanged,
            lastChangeAgoSec: snap.lastChangeAgoSec,
            idleTokensUsed: 0,
          },
        })}\n\n`;
        controller.enqueue(encoder.encode(payload));
      };

      await pushFrame();

      while (!closed) {
        await new Promise((r) => setTimeout(r, 750));
        if (closed) break;
        try {
          await pushFrame();
        } catch {
          break;
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

const ActionSchema = z.object({
  action: z.enum(["focus", "pause", "resume", "abort", "open", "vision_on", "vision_off"]),
  url: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = ActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid computer action." }, { status: 400 });
    }

    if (parsed.data.action === "open") {
      const res = await ensureChromeCdp({ url: parsed.data.url, focus: true });
      startScreenWatcherLoop();
      return NextResponse.json({
        ok: true,
        browserLabel: res.browserLabel,
        url: res.page.url(),
      });
    }

    if (parsed.data.action === "vision_on" || parsed.data.action === "vision_off") {
      const visionWatch = setVisionWatchEnabled(parsed.data.action === "vision_on");
      return NextResponse.json({ ok: true, visionWatch });
    }

    const state = await setComputerControl(parsed.data.action);
    return NextResponse.json({
      ok: true,
      state,
      visionWatch: getLatestScreenState(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Computer control failed.",
      },
      { status: 500 }
    );
  }
}
