import {
  getPendingConfirmationById,
  resolvePendingConfirmation,
} from "@/lib/db/rias-repo";
import { assistBrowserSubmission } from "@/lib/agent/browser-submitter";
import { sendGmailMessage } from "@/lib/agent/gmail-tools";

export function isAuthorizedTelegramChat(chatId: string | number): boolean {
  const allowed = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
  if (!allowed) return false;
  return String(chatId).trim() === allowed;
}

export async function sendTelegramReply(
  chatId: string | number,
  text: string
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return false;

  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: text.slice(0, 4000),
    }),
  });
  return res.ok;
}

export async function handleChannelConfirmationText(
  text: string
): Promise<{ handled: boolean; reply?: string }> {
  const trimmed = text.trim();
  const confirmMatch = trimmed.match(/^(?:confirm|approve|yes)\s*([a-z0-9_-]*)$/i);
  const cancelMatch = trimmed.match(/^(?:cancel|abort|no)\s*([a-z0-9_-]*)$/i);

  if (!confirmMatch && !cancelMatch) {
    return { handled: false };
  }

  const targetId = (confirmMatch?.[1] || cancelMatch?.[1] || "").trim() || undefined;
  const pending = await getPendingConfirmationById(targetId);
  if (!pending || pending.status !== "pending") {
    return {
      handled: true,
      reply: "No pending confirmation found right now.",
    };
  }

  if (cancelMatch) {
    await resolvePendingConfirmation(pending.id, "cancelled", "Cancelled via mobile gateway.");
    return { handled: true, reply: `Cancelled: ${pending.summary}` };
  }

  let resultMsg = "Confirmed.";
  if (
    pending.actionType === "submit_leetcode" ||
    pending.actionType === "submit_coding"
  ) {
    const p = pending.payload as {
      platform: "leetcode" | "gfg" | "codechef" | "hackerrank";
      title?: string;
      problemUrl: string;
      code: string;
      language?: "cpp17" | "python" | "javascript";
    };
    const sub = await assistBrowserSubmission({
      platform: p.platform || "leetcode",
      title: p.title,
      problemUrl: p.problemUrl,
      code: p.code,
      language: p.language || "cpp17",
      autoClickSubmit: true,
    });
    resultMsg = sub.message;
  } else if (pending.actionType === "send_gmail") {
    const p = pending.payload as { to: string; subject: string; body: string };
    const mail = await sendGmailMessage({
      to: p.to,
      subject: p.subject,
      body: p.body,
    });
    resultMsg = `Sent Gmail to ${mail.accepted.join(", ")}.`;
  }

  await resolvePendingConfirmation(pending.id, "confirmed", resultMsg);
  return { handled: true, reply: resultMsg };
}
