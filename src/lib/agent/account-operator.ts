import { highlightRiasElement } from "./browser-operator";
import {
  getActiveChromePage,
  getComputerControlState,
  setComputerCheckpoint,
} from "./chrome-cdp";
import { readGmailInbox } from "./gmail-tools";
import type { ImapConfig } from "./imap-client";
import { hidClick, hidHotkey, hidType, safeEvaluate } from "./virtual-hid";
import { vaultGetSecretForBrowser } from "@/lib/security/vault";

export async function browserFillVaultField(
  elementId: number,
  domain: string,
  field: "email" | "username" | "password"
): Promise<{
  ok: boolean;
  domain: string;
  field: string;
  message: string;
}> {
  const secretValue = await vaultGetSecretForBrowser(domain, field);
  if (!secretValue) {
    return {
      ok: false,
      domain,
      field,
      message: `No ${field} stored in AES-256-GCM vault for "${domain}". Call vault_prepare_credentials first.`,
    };
  }

  const page = await getActiveChromePage();
  await page.bringToFront().catch(() => {});
  const hl = await highlightRiasElement(
    page,
    elementId,
    `VAULT: ${field.toUpperCase()}`,
    350
  );

  let box =
    hl.found && hl.x !== undefined && hl.y !== undefined
      ? { x: hl.x, y: hl.y }
      : null;

  if (!box) {
    box = await safeEvaluate(
      page,
      (id: number) => {
        const el = document.querySelector(`[data-rias-id="${id}"]`);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2),
        };
      },
      elementId,
      2
    ).catch(() => null);
  }

  if (!box) {
    return {
      ok: false,
      domain,
      field,
      message: `Target input [${elementId}] is no longer present. Call browser_observe first.`,
    };
  }

  await hidClick(page, box.x, box.y);
  await hidHotkey(page, "Control+A");
  await hidHotkey(page, "Backspace");
  await hidType(page, secretValue, 14);

  // Never log or echo decrypted value
  return {
    ok: true,
    domain,
    field,
    message: `Securely filled vault ${field} for ${domain} into [${elementId}] in Chrome memory (value masked).`,
  };
}

export async function gmailWaitForVerification(
  senderOrDomain: string,
  timeoutSec = 90,
  imapOverride?: Partial<ImapConfig>
): Promise<{
  found: boolean;
  from?: string;
  subject?: string;
  otpCode?: string;
  verificationLinks: string[];
  excerpt?: string;
  message: string;
}> {
  const needle = senderOrDomain.trim().toLowerCase();
  const startedAt = Date.now();
  const deadline = startedAt + Math.min(180, Math.max(10, timeoutSec)) * 1000;

  while (Date.now() < deadline) {
    try {
      const inbox = await readGmailInbox(imapOverride, 12);
      const match = inbox.emails.find((em) => {
        const hay = `${em.from} ${em.subject} ${em.snippet}`.toLowerCase();
        const isVerificationLike =
          /(verify|verification|otp|code|confirm|activate|sign\s*in|magic\s*link|passcode)/i.test(
            hay
          );
        return (!needle || hay.includes(needle)) && isVerificationLike;
      });

      if (match) {
        const combined = `${match.subject}\n${match.snippet}`;
        const otpMatch = combined.match(
          /(?:code|otp|pin|verification|token)[^0-9]{0,16}\b(\d{4,8})\b/i
        ) || combined.match(/\b(\d{6})\b/);
        const urls = Array.from(
          combined.matchAll(/https?:\/\/[^\s"'<>()]+/gi)
        ).map((m) => m[0]);

        const verificationLinks = urls.filter((u) =>
          /(verify|confirm|token|auth|activate|magic|login|callback)/i.test(u)
        );

        return {
          found: true,
          from: match.from,
          subject: match.subject,
          otpCode: otpMatch?.[1],
          verificationLinks: verificationLinks.length
            ? verificationLinks.slice(0, 4)
            : urls.slice(0, 3),
          excerpt: match.snippet.slice(0, 320),
          message: otpMatch?.[1]
            ? `Found verification email "${match.subject}" with OTP code ${otpMatch[1]}.`
            : `Found verification email "${match.subject}" with ${verificationLinks.length || urls.length} link(s).`,
        };
      }
    } catch {
      // Transient IMAP poll hiccup; retry
    }

    await new Promise((r) => setTimeout(r, 4000));
  }

  return {
    found: false,
    verificationLinks: [],
    message: `No verification email matching "${senderOrDomain}" arrived within ${timeoutSec}s.`,
  };
}

export async function waitForHumanCheckpoint(
  reason: string,
  timeoutSec = 120,
  onCheckpoint?: (reason: string) => void
): Promise<{
  resumed: boolean;
  aborted: boolean;
  message: string;
}> {
  const page = await getActiveChromePage().catch(() => null);
  await page?.bringToFront().catch(() => {});

  setComputerCheckpoint(reason);
  onCheckpoint?.(reason);

  const deadline = Date.now() + Math.min(300, Math.max(15, timeoutSec)) * 1000;
  while (Date.now() < deadline) {
    const st = getComputerControlState();
    if (st.aborted) {
      setComputerCheckpoint(null);
      return {
        resumed: false,
        aborted: true,
        message: "Mission aborted during human checkpoint.",
      };
    }
    if (!st.checkpointReason && !st.paused) {
      return {
        resumed: true,
        aborted: false,
        message: `Checkpoint "${reason}" completed by Aashish. Resuming mission.`,
      };
    }
    await new Promise((r) => setTimeout(r, 1000));
  }

  setComputerCheckpoint(null);
  return {
    resumed: false,
    aborted: false,
    message: `Human checkpoint timed out after ${timeoutSec}s.`,
  };
}
