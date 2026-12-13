import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "@/lib/db/mongodb";

export interface SolvedChallenge {
  id: string;
  platform: "leetcode" | "gfg" | "hackerrank" | "codechef";
  title: string;
  difficulty: string;
  url: string;
  language: string;
  solutionPath: string;
  testsPassed: boolean;
  submittedViaBrowser?: boolean;
  solvedAt: string;
}

export interface AgentMemoryState {
  streakDays: number;
  lastSolvedDate: string | null;
  solvedHistory: SolvedChallenge[];
  notes: string[];
}

const STATE_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data")
    : path.join(process.cwd(), ".rias-data");

const STATE_FILE = path.join(STATE_DIR, "agent-state.json");
export const SOLUTIONS_DIR = path.join(STATE_DIR, "solutions");

function todayLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function yesterdayLocalDate(): string {
  const dt = new Date(Date.now() - 86400000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function loadAgentState(): Promise<AgentMemoryState> {
  try {
    const db = await getMongoDb();
    if (db) {
      const [meta, history] = await Promise.all([
        db
          .collection<{
            id: string;
            streakDays: number;
            lastSolvedDate: string | null;
            notes: string[];
          }>("agent_notes")
          .findOne({ id: "primary" }, { projection: { _id: 0 } }),
        db
          .collection<SolvedChallenge>("daily_history")
          .find({}, { projection: { _id: 0 } })
          .sort({ solvedAt: -1 })
          .limit(50)
          .toArray(),
      ]);
      if (meta || history.length > 0) {
        return {
          streakDays: meta?.streakDays ?? 0,
          lastSolvedDate: meta?.lastSolvedDate ?? null,
          notes: meta?.notes ?? [],
          solvedHistory: history,
        };
      }
    }
  } catch (err) {
    console.warn("Mongo loadAgentState fallback:", err);
  }

  try {
    const raw = await readFile(STATE_FILE, "utf8");
    return JSON.parse(raw) as AgentMemoryState;
  } catch {
    return {
      streakDays: 0,
      lastSolvedDate: null,
      solvedHistory: [],
      notes: [],
    };
  }
}

export async function saveAgentState(state: AgentMemoryState): Promise<void> {
  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection("agent_notes").updateOne(
        { id: "primary" },
        {
          $set: {
            id: "primary",
            streakDays: state.streakDays,
            lastSolvedDate: state.lastSolvedDate,
            notes: state.notes,
          },
        },
        { upsert: true }
      );
    }
  } catch (err) {
    console.warn("Mongo saveAgentState fallback:", err);
  }

  await mkdir(STATE_DIR, { recursive: true });
  await writeFile(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

export async function recordSolvedChallenge(
  entry: Omit<SolvedChallenge, "id" | "solvedAt">
): Promise<AgentMemoryState> {
  const state = await loadAgentState();
  const today = todayLocalDate();
  const yesterday = yesterdayLocalDate();

  if (entry.testsPassed) {
    if (state.lastSolvedDate === today) {
      // Streak already counted today
    } else if (state.lastSolvedDate === yesterday) {
      state.streakDays += 1;
    } else {
      state.streakDays = 1;
    }
    state.lastSolvedDate = today;
  }

  const newEntry: SolvedChallenge = {
    ...entry,
    id: `${entry.platform}-${Date.now()}`,
    solvedAt: new Date().toISOString(),
  };

  state.solvedHistory.unshift(newEntry);
  state.solvedHistory = state.solvedHistory.slice(0, 50);

  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection<SolvedChallenge>("daily_history").insertOne({ ...newEntry });
    }
  } catch (err) {
    console.warn("Mongo insert daily_history fallback:", err);
  }

  await saveAgentState(state);
  return state;
}

export async function appendAgentNote(note: string): Promise<AgentMemoryState> {
  const state = await loadAgentState();
  state.notes.unshift(`[${new Date().toISOString()}] ${note}`);
  state.notes = state.notes.slice(0, 30);
  await saveAgentState(state);
  return state;
}
