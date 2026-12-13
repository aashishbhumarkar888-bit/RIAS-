import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fetchLeetCodeProblem } from "@/lib/agent/coding-tools";
import { readGmailInbox } from "@/lib/agent/gmail-tools";
import { loadAgentState } from "@/lib/agent/streak-store";
import { getMongoDb } from "@/lib/db/mongodb";
import { upsertOngoingTask } from "@/lib/db/rias-repo";
import type { AutonomyTier } from "@/lib/skills/registry";

export interface ScheduledJob {
  id: string;
  name: string;
  description: string;
  kind: "cron_daily" | "interval" | "event_poller";
  scheduleLabel: string;
  hourIst?: number;
  minuteIst?: number;
  intervalMinutes?: number;
  autonomyTier: AutonomyTier;
  actionType:
    | "morning_briefing"
    | "leetcode_streak_guard"
    | "gmail_internship_poller"
    | "custom_prompt";
  customPrompt?: string;
  enabled: boolean;
  lastRunAt?: string;
  lastSeenUid?: number;
}

export interface AutomationRunLog {
  id: string;
  jobId: string;
  jobName: string;
  status: "ok" | "alert" | "error";
  summary: string;
  details?: string;
  startedAt: string;
}

declare global {
  var _riasDaemonStarted: boolean | undefined;
  var _riasDaemonTimer: ReturnType<typeof setInterval> | undefined;
}

const DATA_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data")
    : path.join(process.cwd(), ".rias-data");
const JOBS_FILE = path.join(DATA_DIR, "scheduled-jobs.json");
const RUNS_FILE = path.join(DATA_DIR, "automation-runs.json");

const SEED_JOBS: ScheduledJob[] = [
  {
    id: "job-morning-briefing",
    name: "Morning Executive Briefing",
    description:
      "Summarizes unread priority Gmail, today's LeetCode POTD, and active tasks at 08:30 IST.",
    kind: "cron_daily",
    scheduleLabel: "Daily 08:30 IST",
    hourIst: 8,
    minuteIst: 30,
    autonomyTier: "TIER_1_AUTO",
    actionType: "morning_briefing",
    enabled: true,
  },
  {
    id: "job-leetcode-streak-guard",
    name: "LeetCode Streak Guard",
    description:
      "Checks at 21:00 IST if today's problem is solved locally; alerts and fetches POTD if streak is at risk.",
    kind: "cron_daily",
    scheduleLabel: "Daily 21:00 IST",
    hourIst: 21,
    minuteIst: 0,
    autonomyTier: "TIER_2_NOTIFY",
    actionType: "leetcode_streak_guard",
    enabled: true,
  },
  {
    id: "job-gmail-internship-poller",
    name: "Internship & Urgent Gmail Poller",
    description:
      "Polls Gmail IMAP every 10 minutes (deduplicated) for recruiter, OA, interview, or hackathon alerts.",
    kind: "event_poller",
    scheduleLabel: "Every 10 min",
    intervalMinutes: 10,
    autonomyTier: "TIER_2_NOTIFY",
    actionType: "gmail_internship_poller",
    enabled: true,
  },
];

function nowIstParts(): { dateStr: string; hour: number; minute: number } {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  return {
    dateStr: ist.toISOString().slice(0, 10),
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
  };
}

export async function listScheduledJobs(): Promise<ScheduledJob[]> {
  try {
    const db = await getMongoDb();
    if (db) {
      const col = db.collection<ScheduledJob>("scheduled_jobs");
      const docs = await col.find({}, { projection: { _id: 0 } }).toArray();
      if (docs.length > 0) return docs;
      await col.insertMany(SEED_JOBS.map((j) => ({ ...j })));
      return SEED_JOBS;
    }
  } catch (err) {
    console.warn("Mongo listScheduledJobs fallback:", err);
  }

  try {
    const raw = await readFile(JOBS_FILE, "utf8");
    const parsed = JSON.parse(raw) as ScheduledJob[];
    if (parsed.length > 0) return parsed;
  } catch {
    // Seed below
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(JOBS_FILE, JSON.stringify(SEED_JOBS, null, 2), "utf8");
  return SEED_JOBS;
}

export async function saveScheduledJobs(jobs: ScheduledJob[]): Promise<void> {
  try {
    const db = await getMongoDb();
    if (db) {
      const col = db.collection<ScheduledJob>("scheduled_jobs");
      for (const j of jobs) {
        await col.updateOne({ id: j.id }, { $set: j }, { upsert: true });
      }
    }
  } catch {
    // Fallback
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(JOBS_FILE, JSON.stringify(jobs, null, 2), "utf8");
}

export async function listAutomationRuns(
  limit = 20
): Promise<AutomationRunLog[]> {
  try {
    const db = await getMongoDb();
    if (db) {
      const docs = await db
        .collection<AutomationRunLog>("automation_runs")
        .find({}, { projection: { _id: 0 } })
        .sort({ startedAt: -1 })
        .limit(limit)
        .toArray();
      if (docs.length > 0) return docs;
    }
  } catch {
    // Fallback
  }

  try {
    const raw = await readFile(RUNS_FILE, "utf8");
    return (JSON.parse(raw) as AutomationRunLog[]).slice(0, limit);
  } catch {
    return [];
  }
}

async function appendAutomationRun(run: AutomationRunLog): Promise<void> {
  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection<AutomationRunLog>("automation_runs").insertOne({ ...run });
    }
  } catch {
    // Fallback
  }

  const current = await listAutomationRuns(30);
  const next = [run, ...current.filter((r) => r.id !== run.id)].slice(0, 30);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(RUNS_FILE, JSON.stringify(next, null, 2), "utf8");
}

export async function createScheduledJob(
  input: Omit<ScheduledJob, "id">
): Promise<ScheduledJob> {
  const job: ScheduledJob = {
    ...input,
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
  };
  const all = await listScheduledJobs();
  all.push(job);
  await saveScheduledJobs(all);
  return job;
}

export async function toggleScheduledJob(
  id: string,
  enabled: boolean
): Promise<ScheduledJob | null> {
  const all = await listScheduledJobs();
  const target = all.find((j) => j.id === id);
  if (!target) return null;
  target.enabled = enabled;
  await saveScheduledJobs(all);
  return target;
}

export async function executeAutomationJob(
  jobId: string
): Promise<AutomationRunLog> {
  const jobs = await listScheduledJobs();
  const job = jobs.find((j) => j.id === jobId);
  if (!job) {
    throw new Error(`Automation job "${jobId}" not found.`);
  }

  const startedAt = new Date().toISOString();
  let status: AutomationRunLog["status"] = "ok";
  let summary = "";
  let details = "";

  try {
    if (job.actionType === "morning_briefing") {
      const [potd, state, inbox] = await Promise.all([
        fetchLeetCodeProblem().catch(() => null),
        loadAgentState(),
        readGmailInbox(undefined, 6).catch(() => null),
      ]);
      const unread = inbox ? `${inbox.unreadCount} unread Gmail` : "Gmail offline";
      const lc = potd ? `${potd.title} (${potd.difficulty})` : "LeetCode unreachable";
      summary = `Briefing ready: ${unread} • POTD: ${lc} • Streak: ${state.streakDays}d`;
      details = potd ? `POTD URL: ${potd.url}` : "";
    } else if (job.actionType === "leetcode_streak_guard") {
      const state = await loadAgentState();
      const { dateStr } = nowIstParts();
      if (state.lastSolvedDate === dateStr) {
        summary = `Streak safe (${state.streakDays}d) — already solved a challenge today.`;
      } else {
        const potd = await fetchLeetCodeProblem();
        status = "alert";
        summary = `Streak Guard Alert: Solve "${potd.title}" (${potd.difficulty}) tonight to keep streak alive.`;
        details = potd.url;
        await upsertOngoingTask(`Solve today's LeetCode: ${potd.title}`, "active");
      }
    } else if (job.actionType === "gmail_internship_poller") {
      const inbox = await readGmailInbox(undefined, 8);
      const maxSeq = inbox.emails.reduce((m, e) => Math.max(m, e.seq), job.lastSeenUid || 0);
      const fresh = inbox.emails.filter(
        (e) => e.seq > (job.lastSeenUid || 0) && e.unread
      );
      const urgent = fresh.filter((e) =>
        /intern|assessment|oa|interview|hackathon|nerdconf|deadline|shortlist|offer/i.test(
          `${e.subject} ${e.snippet}`
        )
      );

      job.lastSeenUid = maxSeq;
      if (urgent.length > 0) {
        status = "alert";
        summary = `Detected ${urgent.length} urgent recruiter/hackathon email(s): ${urgent
          .map((u) => u.subject)
          .slice(0, 2)
          .join(" | ")}`;
        for (const u of urgent.slice(0, 2)) {
          await upsertOngoingTask(`Review email: ${u.subject}`, "active");
        }
      } else {
        summary = `Polled Gmail (${inbox.unreadCount} unread) — ${fresh.length} new, 0 urgent alerts.`;
      }
    } else {
      summary = `Custom schedule executed: ${job.customPrompt || job.name}`;
    }
  } catch (err) {
    status = "error";
    summary = err instanceof Error ? err.message : "Automation execution error.";
  }

  job.lastRunAt = startedAt;
  await saveScheduledJobs(jobs);

  const runLog: AutomationRunLog = {
    id: `run-${Date.now()}`,
    jobId: job.id,
    jobName: job.name,
    status,
    summary,
    details,
    startedAt,
  };
  await appendAutomationRun(runLog);
  return runLog;
}

async function tickDaemon() {
  try {
    const jobs = await listScheduledJobs();
    const { dateStr, hour, minute } = nowIstParts();
    const nowMs = Date.now();

    for (const job of jobs) {
      if (!job.enabled) continue;

      if (job.kind === "cron_daily" && job.hourIst !== undefined) {
        const lastDate = job.lastRunAt
          ? new Date(new Date(job.lastRunAt).getTime() + 5.5 * 3600 * 1000)
              .toISOString()
              .slice(0, 10)
          : "";
        const targetMin = job.minuteIst ?? 0;
        if (
          lastDate !== dateStr &&
          hour === job.hourIst &&
          minute >= targetMin &&
          minute <= targetMin + 4
        ) {
          await executeAutomationJob(job.id);
        }
      } else if (
        (job.kind === "interval" || job.kind === "event_poller") &&
        job.intervalMinutes
      ) {
        const lastMs = job.lastRunAt ? new Date(job.lastRunAt).getTime() : 0;
        if (nowMs - lastMs >= job.intervalMinutes * 60_000) {
          await executeAutomationJob(job.id);
        }
      }
    }
  } catch {
    // Daemon tick must never crash Node process
  }
}

export function ensureProactiveDaemonRunning(): void {
  if (globalThis._riasDaemonStarted) return;
  globalThis._riasDaemonStarted = true;
  // Check schedules every 60 seconds
  globalThis._riasDaemonTimer = setInterval(() => {
    void tickDaemon();
  }, 60_000);
}
