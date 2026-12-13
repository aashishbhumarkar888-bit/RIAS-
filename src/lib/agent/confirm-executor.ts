import { browserClick, browserType } from "@/lib/agent/browser-operator";
import { assistBrowserSubmission } from "@/lib/agent/browser-submitter";
import { sendGmailMessage } from "@/lib/agent/gmail-tools";
import type { ImapConfig } from "@/lib/agent/imap-client";
import {
  appendConversationTurn,
  getPendingConfirmationById,
  resolvePendingConfirmation,
  type PendingConfirmation,
} from "@/lib/db/rias-repo";

export interface ConfirmationExecutionResult {
  ok: boolean;
  status: "confirmed" | "cancelled" | "not_found";
  message: string;
  item?: PendingConfirmation | null;
}

/**
 * Shared Tier 3 confirmation executor used by both `/api/agent/confirm`
 * and the zero-token deterministic fast-path router.
 */
export async function executeConfirmationDecision(params: {
  id?: string;
  decision: "confirm" | "cancel";
  channel?: "voice" | "console";
  imapOverride?: Partial<ImapConfig>;
}): Promise<ConfirmationExecutionResult> {
  const pending = await getPendingConfirmationById(params.id);
  if (!pending || pending.status !== "pending") {
    return {
      ok: false,
      status: "not_found",
      message: "No pending confirmation found.",
    };
  }

  const channel = params.channel || "console";

  if (params.decision === "cancel") {
    const resolved = await resolvePendingConfirmation(
      pending.id,
      "cancelled",
      "Cancelled by Aashish."
    );
    await appendConversationTurn({
      role: "assistant",
      content: `Cancelled action: ${pending.summary}`,
      channel,
    });
    return {
      ok: true,
      status: "cancelled",
      item: resolved,
      message: "Cancelled.",
    };
  }

  let resultMsg = "";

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
    const subRes = await assistBrowserSubmission({
      platform: p.platform || "leetcode",
      title: p.title,
      problemUrl: p.problemUrl,
      code: p.code,
      language: p.language || "cpp17",
      autoClickSubmit: true,
    });
    resultMsg = subRes.message;
  } else if (pending.actionType === "send_gmail") {
    const p = pending.payload as { to: string; subject: string; body: string };
    const mailRes = await sendGmailMessage({
      to: p.to,
      subject: p.subject,
      body: p.body,
      override: params.imapOverride,
    });
    resultMsg = `Email sent to ${mailRes.accepted.join(", ")} (ID: ${mailRes.messageId}).`;
  } else if (
    pending.actionType === "browser_action" ||
    pending.actionType === "account_signup"
  ) {
    const p = pending.payload as {
      kind: "click" | "type";
      elementId: number;
      description?: string;
      text?: string;
      pressEnter?: boolean;
    };
    if (p.kind === "type") {
      const res = await browserType(p.elementId, p.text || "", {
        pressEnter: p.pressEnter,
        bypassGate: true,
      });
      resultMsg = res.message;
    } else {
      const res = await browserClick(p.elementId, p.description || "", {
        bypassGate: true,
      });
      resultMsg = res.message;
    }
  }

  const resolved = await resolvePendingConfirmation(
    pending.id,
    "confirmed",
    resultMsg
  );

  await appendConversationTurn({
    role: "assistant",
    content: resultMsg,
    channel,
  });

  return {
    ok: true,
    status: "confirmed",
    item: resolved,
    message: resultMsg,
  };
}
