import tls from "node:tls";

export interface EmailSummary {
  seq: number;
  unread: boolean;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export interface ImapConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
}

function escapeImapString(val: string): string {
  return `"${val.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function decodeHeaderSnippet(raw: string): string {
  return raw
    .replace(/\r?\n[ \t]+/g, " ")
    .replace(/=\?utf-8\?b\?([^?]+)\?=/gi, (_, b64: string) => {
      try {
        return Buffer.from(b64, "base64").toString("utf8");
      } catch {
        return b64;
      }
    })
    .replace(/=\?utf-8\?q\?([^?]+)\?=/gi, (_, qp: string) => {
      try {
        const normalized = qp
          .replace(/_/g, " ")
          .replace(/=([0-9A-F]{2})/gi, (_, hex: string) =>
            String.fromCharCode(parseInt(hex, 16))
          );
        return normalized;
      } catch {
        return qp;
      }
    })
    .trim();
}

export async function fetchInboxEmails(
  config: ImapConfig,
  limit = 10
): Promise<{ totalMessages: number; unreadCount: number; emails: EmailSummary[] }> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host: config.host,
        port: config.port,
        servername: config.host,
        rejectUnauthorized: true,
      },
      () => {}
    );

    socket.setTimeout(15000);
    let buffer = "";
    let tagCounter = 1;
    let settled = false;

    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    const waitForTag = (tag: string): Promise<string> =>
      new Promise((res, rej) => {
        const onData = (chunk: Buffer) => {
          buffer += chunk.toString("utf8");
          const lines = buffer.split("\r\n");
          const matchLineIdx = lines.findIndex(
            (l, idx) => idx < lines.length - 1 && l.startsWith(`${tag} `)
          );
          if (matchLineIdx !== -1) {
            const responseBlock = lines.slice(0, matchLineIdx + 1).join("\r\n");
            buffer = lines.slice(matchLineIdx + 1).join("\r\n");
            socket.off("data", onData);
            socket.off("error", onErr);
            const statusLine = lines[matchLineIdx];
            if (!statusLine.startsWith(`${tag} OK`)) {
              rej(new Error(`IMAP error: ${statusLine}`));
            } else {
              res(responseBlock);
            }
          }
        };
        const onErr = (e: Error) => {
          socket.off("data", onData);
          rej(e);
        };
        socket.on("data", onData);
        socket.on("error", onErr);
      });

    const waitGreeting = (): Promise<string> =>
      new Promise((res, rej) => {
        const onData = (chunk: Buffer) => {
          buffer += chunk.toString("utf8");
          const idx = buffer.indexOf("\r\n");
          if (idx !== -1) {
            const line = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            socket.off("data", onData);
            socket.off("error", onErr);
            res(line);
          }
        };
        const onErr = (e: Error) => {
          socket.off("data", onData);
          rej(e);
        };
        socket.on("data", onData);
        socket.on("error", onErr);
      });

    const sendCmd = async (cmd: string): Promise<string> => {
      const tag = `A${String(tagCounter++).padStart(4, "0")}`;
      const p = waitForTag(tag);
      socket.write(`${tag} ${cmd}\r\n`);
      return p;
    };

    socket.on("timeout", () => finishError(new Error("IMAP connection timed out.")));
    socket.on("error", (err) => finishError(err));

    (async () => {
      try {
        const greeting = await waitGreeting();
        if (!greeting.startsWith("* OK")) {
          throw new Error(`Unexpected IMAP greeting: ${greeting}`);
        }

        await sendCmd(
          `LOGIN ${escapeImapString(config.user)} ${escapeImapString(config.pass)}`
        );

        const selectBlock = await sendCmd("EXAMINE INBOX");
        const existsMatch = selectBlock.match(/\*\s+(\d+)\s+EXISTS/i);
        const totalMessages = existsMatch ? Number(existsMatch[1]) : 0;

        const unseenBlock = await sendCmd("SEARCH UNSEEN");
        const unseenLine = unseenBlock
          .split("\r\n")
          .find((l) => l.startsWith("* SEARCH"));
        const unseenSeqs = unseenLine
          ? unseenLine
              .replace("* SEARCH", "")
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map(Number)
          : [];

        const unreadSet = new Set(unseenSeqs);
        const emails: EmailSummary[] = [];

        if (totalMessages > 0) {
          const startSeq = Math.max(1, totalMessages - limit + 1);
          const fetchBlock = await sendCmd(
            `FETCH ${startSeq}:${totalMessages} (FLAGS BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)] BODY.PEEK[TEXT]<0.2800>)`
          );

          const chunks = fetchBlock.split(/\*\s+(\d+)\s+FETCH\s+/i);
          for (let i = 1; i < chunks.length; i += 2) {
            const seq = Number(chunks[i]);
            const body = chunks[i + 1] || "";

            const fromMatch = body.match(/^From:\s*(.+)$/im);
            const subjMatch = body.match(/^Subject:\s*(.+)$/im);
            const dateMatch = body.match(/^Date:\s*(.+)$/im);
            const flagsMatch = body.match(/FLAGS\s*\(([^)]*)\)/i);
            const isSeen = flagsMatch?.[1]?.includes("\\Seen") ?? false;

            // Extract plain snippet after headers
            const textSectionIdx = body.indexOf("BODY[TEXT]");
            let snippet = "";
            if (textSectionIdx !== -1) {
              snippet = body
                .slice(textSectionIdx)
                .replace(/^BODY\[TEXT\][^\r\n]*\r?\n/, "")
                .replace(/<\/?[^>]+(>|$)/g, " ")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 2200);
            }

            emails.push({
              seq,
              unread: unreadSet.has(seq) || !isSeen,
              from: decodeHeaderSnippet(fromMatch?.[1] || "(unknown sender)"),
              subject: decodeHeaderSnippet(subjMatch?.[1] || "(no subject)"),
              date: decodeHeaderSnippet(dateMatch?.[1] || ""),
              snippet,
            });
          }
        }

        await sendCmd("LOGOUT").catch(() => {});
        if (!settled) {
          settled = true;
          socket.end();
          resolve({
            totalMessages,
            unreadCount: unseenSeqs.length,
            emails: emails.reverse(),
          });
        }
      } catch (err) {
        finishError(err instanceof Error ? err : new Error("IMAP fetch failed."));
      }
    })();
  });
}
