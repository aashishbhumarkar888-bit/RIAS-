import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAutonomyPolicy,
  setToolAutonomyTier,
} from "@/lib/agent/autonomy-policy";
import {
  createScheduledJob,
  ensureProactiveDaemonRunning,
  executeAutomationJob,
  listAutomationRuns,
  listScheduledJobs,
  toggleScheduledJob,
} from "@/lib/scheduler/daemon";

export async function GET() {
  ensureProactiveDaemonRunning();
  const [jobs, runs, policy] = await Promise.all([
    listScheduledJobs(),
    listAutomationRuns(20),
    getAutonomyPolicy(),
  ]);
  return NextResponse.json({ jobs, runs, policy });
}

const ActionSchema = z.object({
  action: z.enum(["run_now", "create_job"]),
  jobId: z.string().optional(),
  job: z
    .object({
      name: z.string().min(2).max(100),
      description: z.string().max(240),
      kind: z.enum(["cron_daily", "interval", "event_poller"]),
      scheduleLabel: z.string(),
      hourIst: z.number().min(0).max(23).optional(),
      minuteIst: z.number().min(0).max(59).optional(),
      intervalMinutes: z.number().min(1).max(1440).optional(),
      autonomyTier: z.enum(["TIER_1_AUTO", "TIER_2_NOTIFY", "TIER_3_CONFIRM"]),
      customPrompt: z.string().optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = ActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid automation action." }, { status: 400 });
    }

    if (parsed.data.action === "run_now" && parsed.data.jobId) {
      const run = await executeAutomationJob(parsed.data.jobId);
      return NextResponse.json({ run });
    }

    if (parsed.data.action === "create_job" && parsed.data.job) {
      const created = await createScheduledJob({
        ...parsed.data.job,
        actionType: "custom_prompt",
        enabled: true,
      });
      return NextResponse.json({ job: created }, { status: 201 });
    }

    return NextResponse.json({ error: "Missing parameters." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Automation action failed." },
      { status: 500 }
    );
  }
}

const PatchSchema = z.object({
  jobId: z.string().optional(),
  enabled: z.boolean().optional(),
  tool: z.string().optional(),
  tier: z.enum(["TIER_1_AUTO", "TIER_2_NOTIFY", "TIER_3_CONFIRM"]).optional(),
});

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const parsed = PatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid patch payload." }, { status: 400 });
    }

    if (parsed.data.jobId && parsed.data.enabled !== undefined) {
      const job = await toggleScheduledJob(parsed.data.jobId, parsed.data.enabled);
      return NextResponse.json({ job });
    }

    if (parsed.data.tool && parsed.data.tier) {
      const policy = await setToolAutonomyTier(parsed.data.tool, parsed.data.tier);
      return NextResponse.json({ policy });
    }

    return NextResponse.json({ error: "Nothing updated." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Update failed." },
      { status: 400 }
    );
  }
}
