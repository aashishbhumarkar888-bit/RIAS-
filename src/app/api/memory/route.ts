import { NextResponse } from "next/server";
import { z } from "zod";
import {
  loadPersistentMemory,
  upsertOngoingTask,
} from "@/lib/db/rias-repo";

export async function GET() {
  const memory = await loadPersistentMemory();
  return NextResponse.json({
    messages: memory.messages.slice(-30),
    ongoingTasks: memory.ongoingTasks,
    preferences: memory.preferences,
    pendingConfirmations: memory.pendingConfirmations.filter(
      (p) => p.status === "pending"
    ),
  });
}

const TaskSchema = z.object({
  title: z.string().min(1).max(200),
  status: z.enum(["active", "completed"]),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = TaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid task payload." }, { status: 400 });
    }
    const ongoingTasks = await upsertOngoingTask(
      parsed.data.title,
      parsed.data.status
    );
    return NextResponse.json({ ongoingTasks });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Memory update failed." },
      { status: 500 }
    );
  }
}
