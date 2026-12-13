import { NextResponse } from "next/server";
import { runAutonomousAgent } from "@/lib/agent/engine";
import {
  handleChannelConfirmationText,
  isAuthorizedTelegramChat,
  sendTelegramReply,
} from "@/lib/channels/gateway";

export async function POST(request: Request) {
  try {
    const update = (await request.json()) as {
      message?: {
        chat?: { id?: number | string };
        text?: string;
      };
    };

    const chatId = update.message?.chat?.id;
    const text = update.message?.text?.trim();
    if (!chatId || !text) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    if (!isAuthorizedTelegramChat(chatId)) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized Telegram chat ID." },
        { status: 403 }
      );
    }

    const confirmCheck = await handleChannelConfirmationText(text);
    if (confirmCheck.handled && confirmCheck.reply) {
      await sendTelegramReply(chatId, confirmCheck.reply);
      return NextResponse.json({ ok: true, reply: confirmCheck.reply });
    }

    let finalReply = "";
    await runAutonomousAgent({
      goal: text,
      channel: "console",
      onEvent: (ev) => {
        if (ev.type === "final") finalReply = ev.reply;
        if (ev.type === "confirmation_required") {
          finalReply = `${ev.confirmation.summary}\n\nReply "confirm ${ev.confirmation.id}" or "cancel ${ev.confirmation.id}".`;
        }
      },
    });

    if (finalReply) {
      await sendTelegramReply(chatId, finalReply);
    }

    return NextResponse.json({ ok: true, reply: finalReply });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Telegram webhook failed." },
      { status: 500 }
    );
  }
}
