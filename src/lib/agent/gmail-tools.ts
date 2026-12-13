import nodemailer from "nodemailer";
import { fetchInboxEmails, type ImapConfig } from "./imap-client";

export interface GmailCredentials {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  user: string;
  pass: string;
}

export function resolveGmailCredentials(
  override?: Partial<ImapConfig>
): GmailCredentials | null {
  const user = override?.user?.trim() || process.env.IMAP_USER?.trim() || "";
  const pass = override?.pass?.trim() || process.env.IMAP_PASS?.trim() || "";
  if (!user || !pass) return null;

  return {
    imapHost:
      override?.host?.trim() || process.env.IMAP_HOST?.trim() || "imap.gmail.com",
    imapPort: Number(override?.port || process.env.IMAP_PORT || 993),
    smtpHost: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
    smtpPort: Number(process.env.SMTP_PORT || 465),
    user,
    pass,
  };
}

export async function readGmailInbox(
  override?: Partial<ImapConfig>,
  limit = 10
) {
  const creds = resolveGmailCredentials(override);
  if (!creds) {
    throw new Error(
      "Gmail credentials missing. Set IMAP_USER and a 16-character Google App Password in IMAP_PASS inside .env.local."
    );
  }
  return fetchInboxEmails(
    {
      host: creds.imapHost,
      port: creds.imapPort,
      user: creds.user,
      pass: creds.pass,
    },
    limit
  );
}

export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  body: string;
  override?: Partial<ImapConfig>;
}): Promise<{ messageId: string; accepted: string[] }> {
  const creds = resolveGmailCredentials(params.override);
  if (!creds) {
    throw new Error(
      "Gmail SMTP credentials missing. Add IMAP_USER and your 16-character Google App Password in IMAP_PASS inside .env.local."
    );
  }

  const transporter = nodemailer.createTransport({
    host: creds.smtpHost,
    port: creds.smtpPort,
    secure: creds.smtpPort === 465,
    auth: {
      user: creds.user,
      pass: creds.pass,
    },
  });

  const info = await transporter.sendMail({
    from: creds.user,
    to: params.to,
    subject: params.subject,
    text: params.body,
  });

  return {
    messageId: info.messageId,
    accepted: info.accepted.map(String),
  };
}

export async function verifyGmailSmtp(
  override?: Partial<ImapConfig>
): Promise<{ ok: boolean; user?: string; host?: string; message: string }> {
  const creds = resolveGmailCredentials(override);
  if (!creds) {
    return {
      ok: false,
      message: "Missing IMAP_USER / IMAP_PASS in .env.local.",
    };
  }
  const transporter = nodemailer.createTransport({
    host: creds.smtpHost,
    port: creds.smtpPort,
    secure: creds.smtpPort === 465,
    auth: { user: creds.user, pass: creds.pass },
  });
  await transporter.verify();
  return {
    ok: true,
    user: creds.user,
    host: `${creds.smtpHost}:${creds.smtpPort}`,
    message: `SMTP TLS verify OK (${creds.user} -> ${creds.smtpHost}:${creds.smtpPort})`,
  };
}
