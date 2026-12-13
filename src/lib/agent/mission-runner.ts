import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "@/lib/db/mongodb";

export interface MissionStepItem {
  title: string;
  status: "pending" | "in_progress" | "done" | "failed";
  note?: string;
}

export interface MissionRecord {
  id: string;
  goal: string;
  status: "running" | "paused" | "completed" | "failed" | "aborted";
  steps: MissionStepItem[];
  currentStepIndex: number;
  createdAt: string;
  updatedAt: string;
  summary?: string;
}

const DATA_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data")
    : path.join(process.cwd(), ".rias-data");
const MISSIONS_FILE = path.join(DATA_DIR, "missions.json");

async function readLocalMissions(): Promise<MissionRecord[]> {
  try {
    const raw = await readFile(MISSIONS_FILE, "utf8");
    return JSON.parse(raw) as MissionRecord[];
  } catch {
    return [];
  }
}

async function saveLocalMissions(list: MissionRecord[]): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(MISSIONS_FILE, JSON.stringify(list.slice(0, 30), null, 2), "utf8");
}

export async function createMissionRecord(
  goal: string,
  stepTitles: string[]
): Promise<MissionRecord> {
  const now = new Date().toISOString();
  const mission: MissionRecord = {
    id: `msn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    goal,
    status: "running",
    steps: stepTitles.map((t, i) => ({
      title: t,
      status: i === 0 ? "in_progress" : "pending",
    })),
    currentStepIndex: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection<MissionRecord>("missions").insertOne({ ...mission });
    }
  } catch {
    // Fallback below
  }

  const local = await readLocalMissions();
  local.unshift(mission);
  await saveLocalMissions(local);
  return mission;
}

export async function updateMissionRecord(
  id: string,
  patch: Partial<MissionRecord>
): Promise<MissionRecord | null> {
  const updatedAt = new Date().toISOString();

  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection<MissionRecord>("missions")
        .updateOne({ id }, { $set: { ...patch, updatedAt } });
    }
  } catch {
    // Fallback below
  }

  const local = await readLocalMissions();
  const idx = local.findIndex((m) => m.id === id);
  if (idx !== -1) {
    local[idx] = { ...local[idx], ...patch, updatedAt };
    await saveLocalMissions(local);
    return local[idx];
  }
  return null;
}

export async function listMissions(limit = 15): Promise<MissionRecord[]> {
  try {
    const db = await getMongoDb();
    if (db) {
      const docs = await db
        .collection<MissionRecord>("missions")
        .find({}, { projection: { _id: 0 } })
        .sort({ updatedAt: -1 })
        .limit(limit)
        .toArray();
      if (docs.length > 0) return docs;
    }
  } catch {
    // Fallback below
  }

  return (await readLocalMissions()).slice(0, limit);
}
