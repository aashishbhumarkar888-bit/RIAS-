import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "./mongodb";

export interface CreatorProfile {
  id: "primary";
  creatorName: string;
  greetingTemplate: string;
  voiceConfig: {
    voiceName: string;
    pitch: number;
    rate: number;
    autoSpeak: boolean;
    alwaysOnVad: boolean;
    customVoiceSampleDataUrl?: string;
  };
  handles: {
    leetcode: string;
    gfg: string;
    codechef: string;
    hackerrank: string;
  };
  updatedAt: string;
}

export interface PlatformStat {
  platform: "leetcode" | "gfg" | "codechef" | "hackerrank";
  handle: string;
  ok: boolean;
  profileUrl: string;
  totalSolved?: number;
  easySolved?: number;
  mediumSolved?: number;
  hardSolved?: number;
  rating?: number | string;
  rank?: string;
  streak?: number;
  badges?: number;
  extra?: string;
  error?: string;
}

export interface CodingStatsSnapshot {
  id: string;
  fetchedAt: string;
  combinedSolved: number;
  platforms: PlatformStat[];
}

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  channel: "voice" | "console";
  toolsUsed?: string[];
  createdAt: string;
}

export interface OngoingTask {
  id: string;
  title: string;
  status: "active" | "completed";
  updatedAt: string;
}

export interface UserPreferences {
  preferredLanguage: "cpp17" | "python" | "javascript";
  communicationStyle: string;
  toneNotes: string[];
  updatedAt: string;
}

export interface PendingConfirmation {
  id: string;
  actionType:
    | "submit_leetcode"
    | "submit_coding"
    | "send_gmail"
    | "browser_action"
    | "account_signup";
  summary: string;
  payload: Record<string, unknown>;
  status: "pending" | "confirmed" | "cancelled";
  createdAt: string;
  resultMessage?: string;
}

export interface PersistentMemoryState {
  messages: ConversationMessage[];
  sessionSummary: string;
  ongoingTasks: OngoingTask[];
  preferences: UserPreferences;
  pendingConfirmations: PendingConfirmation[];
}

const DATA_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data")
    : path.join(process.cwd(), ".rias-data");

const PROFILE_FILE = path.join(DATA_DIR, "creator-profile.json");
const STATS_FILE = path.join(DATA_DIR, "coding-stats.json");
const MEMORY_FILE = path.join(DATA_DIR, "memory.json");

export const DEFAULT_CREATOR_PROFILE: CreatorProfile = {
  id: "primary",
  creatorName: "Aashish Bhumarkar",
  greetingTemplate:
    "Welcome back, Aashish. RIAS online and listening.",
  voiceConfig: {
    voiceName: "",
    pitch: 1.02,
    rate: 1.03,
    autoSpeak: true,
    alwaysOnVad: true,
  },
  handles: {
    leetcode: "",
    gfg: "",
    codechef: "",
    hackerrank: "",
  },
  updatedAt: new Date().toISOString(),
};

const DEFAULT_MEMORY_STATE: PersistentMemoryState = {
  messages: [],
  sessionSummary: "",
  ongoingTasks: [],
  preferences: {
    preferredLanguage: "cpp17",
    communicationStyle:
      "Direct, proactive, conversational, zero fluff. Default to C++17 STL for DSA.",
    toneNotes: [
      "User is Aashish Bhumarkar, a student & competitive programmer.",
      "Prefers concise, natural JARVIS-like responses suitable for fluent female voice.",
      "Always default coding solutions to C++17 STL unless asked otherwise.",
    ],
    updatedAt: new Date().toISOString(),
  },
  pendingConfirmations: [],
};

export async function getCreatorProfile(): Promise<CreatorProfile> {
  let profile: CreatorProfile | null = null;

  try {
    const db = await getMongoDb();
    if (db) {
      const doc = await db
        .collection<CreatorProfile>("creator_profiles")
        .findOne({ id: "primary" }, { projection: { _id: 0 } });
      if (doc) profile = doc;
    }
  } catch (err) {
    console.warn("Mongo getCreatorProfile fallback:", err);
  }

  if (!profile) {
    try {
      const raw = await readFile(PROFILE_FILE, "utf8");
      profile = JSON.parse(raw) as CreatorProfile;
    } catch {
      profile = null;
    }
  }

  if (!profile) return DEFAULT_CREATOR_PROFILE;

  const isLegacyDefaultName =
    !profile.creatorName || profile.creatorName.trim() === "Creator";

  const isLegacyDefaultGreeting =
    !profile.greetingTemplate ||
    profile.greetingTemplate.includes("{name}") ||
    profile.greetingTemplate.includes("RIYA online");

  return {
    ...DEFAULT_CREATOR_PROFILE,
    ...profile,
    creatorName: isLegacyDefaultName
      ? DEFAULT_CREATOR_PROFILE.creatorName
      : profile.creatorName,
    greetingTemplate: isLegacyDefaultGreeting
      ? DEFAULT_CREATOR_PROFILE.greetingTemplate
      : profile.greetingTemplate,
    voiceConfig: {
      ...DEFAULT_CREATOR_PROFILE.voiceConfig,
      ...(profile.voiceConfig || {}),
    },
    handles: {
      ...DEFAULT_CREATOR_PROFILE.handles,
      ...(profile.handles || {}),
    },
  };
}

export async function saveCreatorProfile(
  patch: Partial<Omit<CreatorProfile, "id">>
): Promise<CreatorProfile> {
  const current = await getCreatorProfile();
  const next: CreatorProfile = {
    ...current,
    ...patch,
    id: "primary",
    voiceConfig: {
      ...current.voiceConfig,
      ...(patch.voiceConfig || {}),
    },
    handles: {
      ...current.handles,
      ...(patch.handles || {}),
    },
    updatedAt: new Date().toISOString(),
  };

  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection<CreatorProfile>("creator_profiles")
        .updateOne({ id: "primary" }, { $set: next }, { upsert: true });
    }
  } catch (err) {
    console.warn("Mongo saveCreatorProfile fallback:", err);
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(PROFILE_FILE, JSON.stringify(next, null, 2), "utf8");
  return next;
}

export async function saveCodingStatsSnapshot(
  snapshot: CodingStatsSnapshot
): Promise<void> {
  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection<CodingStatsSnapshot>("coding_stats_snapshots")
        .insertOne({ ...snapshot });
    }
  } catch (err) {
    console.warn("Mongo saveCodingStatsSnapshot fallback:", err);
  }

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(STATS_FILE, JSON.stringify(snapshot, null, 2), "utf8");
}

export async function getLatestCodingStatsSnapshot(): Promise<CodingStatsSnapshot | null> {
  try {
    const db = await getMongoDb();
    if (db) {
      const doc = await db
        .collection<CodingStatsSnapshot>("coding_stats_snapshots")
        .find({}, { projection: { _id: 0 } })
        .sort({ fetchedAt: -1 })
        .limit(1)
        .next();
      if (doc) return doc;
    }
  } catch (err) {
    console.warn("Mongo getLatestCodingStatsSnapshot fallback:", err);
  }

  try {
    const raw = await readFile(STATS_FILE, "utf8");
    return JSON.parse(raw) as CodingStatsSnapshot;
  } catch {
    return null;
  }
}

export async function loadPersistentMemory(): Promise<PersistentMemoryState> {
  try {
    const db = await getMongoDb();
    if (db) {
      const [messages, prefsDoc, summaryDoc, pending] = await Promise.all([
        db
          .collection<ConversationMessage>("conversation_sessions")
          .find({}, { projection: { _id: 0 } })
          .sort({ createdAt: -1 })
          .limit(60)
          .toArray(),
        db
          .collection<{
            id: string;
            preferences: UserPreferences;
            ongoingTasks: OngoingTask[];
          }>("user_preferences")
          .findOne({ id: "primary" }, { projection: { _id: 0 } }),
        db
          .collection<{ id: string; summary: string }>("session_summaries")
          .findOne({ id: "primary" }, { projection: { _id: 0 } }),
        db
          .collection<PendingConfirmation>("pending_actions")
          .find({}, { projection: { _id: 0 } })
          .sort({ createdAt: -1 })
          .limit(15)
          .toArray(),
      ]);

      if (messages.length || prefsDoc || pending.length || summaryDoc) {
        return {
          messages: messages.reverse(),
          sessionSummary: summaryDoc?.summary || "",
          ongoingTasks: prefsDoc?.ongoingTasks || [],
          preferences: prefsDoc?.preferences || DEFAULT_MEMORY_STATE.preferences,
          pendingConfirmations: pending,
        };
      }
    }
  } catch (err) {
    console.warn("Mongo loadPersistentMemory fallback:", err);
  }

  try {
    const raw = await readFile(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<PersistentMemoryState>;
    return {
      messages: parsed.messages || [],
      sessionSummary: parsed.sessionSummary || "",
      ongoingTasks: parsed.ongoingTasks || [],
      preferences: {
        ...DEFAULT_MEMORY_STATE.preferences,
        ...(parsed.preferences || {}),
      },
      pendingConfirmations: parsed.pendingConfirmations || [],
    };
  } catch {
    return {
      ...DEFAULT_MEMORY_STATE,
      preferences: { ...DEFAULT_MEMORY_STATE.preferences },
    };
  }
}

export async function updateSessionSummary(summary: string): Promise<void> {
  // Keep rolling session summary strictly bounded to ~180 tokens (<= 720 chars)
  const cleaned = summary.trim().slice(-720);
  if (!cleaned) return;

  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection("session_summaries").updateOne(
        { id: "primary" },
        {
          $set: {
            id: "primary",
            summary: cleaned,
            updatedAt: new Date().toISOString(),
          },
        },
        { upsert: true }
      );
    }
  } catch (err) {
    console.warn("Mongo updateSessionSummary fallback:", err);
  }

  const state = await loadPersistentMemory();
  state.sessionSummary = cleaned;
  await saveMemoryLocalFallback(state);
}

async function saveMemoryLocalFallback(
  state: PersistentMemoryState
): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(MEMORY_FILE, JSON.stringify(state, null, 2), "utf8");
}

export async function appendConversationTurn(
  turn: Omit<ConversationMessage, "id" | "createdAt">
): Promise<ConversationMessage> {
  const msg: ConversationMessage = {
    ...turn,
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  };

  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection<ConversationMessage>("conversation_sessions").insertOne({
        ...msg,
      });
    }
  } catch (err) {
    console.warn("Mongo appendConversationTurn fallback:", err);
  }

  const state = await loadPersistentMemory();
  if (!state.messages.some((m) => m.id === msg.id)) {
    state.messages.push(msg);
  }
  state.messages = state.messages.slice(-80);
  await saveMemoryLocalFallback(state);
  return msg;
}

export async function learnFromUserUtterance(
  utterance: string
): Promise<UserPreferences> {
  const state = await loadPersistentMemory();
  const prefs = { ...state.preferences };
  const lower = utterance.toLowerCase();
  let changed = false;

  if (/\b(use|switch to|prefer)\s+(python|py)\b/i.test(lower)) {
    prefs.preferredLanguage = "python";
    changed = true;
  } else if (/\b(use|switch to|prefer)\s+(c\+\+|cpp)\b/i.test(lower)) {
    prefs.preferredLanguage = "cpp17";
    changed = true;
  } else if (/\b(use|switch to|prefer)\s+(javascript|js)\b/i.test(lower)) {
    prefs.preferredLanguage = "javascript";
    changed = true;
  }

  if (/\b(be briefer|shorter|keep it short|less talk|faster)\b/i.test(lower)) {
    const note = "Keep spoken & text replies ultra-brief (1-2 sentences max).";
    if (!prefs.toneNotes.includes(note)) {
      prefs.toneNotes = [note, ...prefs.toneNotes].slice(0, 10);
      changed = true;
    }
  }

  if (/\b(more detail|explain step|detailed)\b/i.test(lower)) {
    const note = "Include concise technical reasoning when explaining solutions.";
    if (!prefs.toneNotes.includes(note)) {
      prefs.toneNotes = [note, ...prefs.toneNotes].slice(0, 10);
      changed = true;
    }
  }

  if (changed) {
    prefs.updatedAt = new Date().toISOString();
    state.preferences = prefs;
    try {
      const db = await getMongoDb();
      if (db) {
        await db.collection("user_preferences").updateOne(
          { id: "primary" },
          { $set: { id: "primary", preferences: prefs, ongoingTasks: state.ongoingTasks } },
          { upsert: true }
        );
      }
    } catch (err) {
      console.warn("Mongo save user_preferences fallback:", err);
    }
    await saveMemoryLocalFallback(state);
  }

  return prefs;
}

export async function upsertOngoingTask(
  title: string,
  status: "active" | "completed"
): Promise<OngoingTask[]> {
  const state = await loadPersistentMemory();
  const existing = state.ongoingTasks.find(
    (t) => t.title.toLowerCase() === title.toLowerCase()
  );
  if (existing) {
    existing.status = status;
    existing.updatedAt = new Date().toISOString();
  } else {
    state.ongoingTasks.unshift({
      id: `task-${Date.now()}`,
      title,
      status,
      updatedAt: new Date().toISOString(),
    });
  }
  state.ongoingTasks = state.ongoingTasks.slice(0, 15);

  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection("user_preferences").updateOne(
        { id: "primary" },
        {
          $set: {
            id: "primary",
            preferences: state.preferences,
            ongoingTasks: state.ongoingTasks,
          },
        },
        { upsert: true }
      );
    }
  } catch (err) {
    console.warn("Mongo upsertOngoingTask fallback:", err);
  }

  await saveMemoryLocalFallback(state);
  return state.ongoingTasks;
}

export async function createPendingConfirmation(
  actionType: PendingConfirmation["actionType"],
  summary: string,
  payload: Record<string, unknown>
): Promise<PendingConfirmation> {
  const record: PendingConfirmation = {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    actionType,
    summary,
    payload,
    status: "pending",
    createdAt: new Date().toISOString(),
  };

  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection<PendingConfirmation>("pending_actions").insertOne({
        ...record,
      });
    }
  } catch (err) {
    console.warn("Mongo createPendingConfirmation fallback:", err);
  }

  const state = await loadPersistentMemory();
  if (!state.pendingConfirmations.some((p) => p.id === record.id)) {
    state.pendingConfirmations.unshift(record);
  }
  state.pendingConfirmations = state.pendingConfirmations.slice(0, 15);
  await saveMemoryLocalFallback(state);
  return record;
}

export async function getPendingConfirmationById(
  id?: string
): Promise<PendingConfirmation | null> {
  const state = await loadPersistentMemory();
  if (id) {
    return state.pendingConfirmations.find((p) => p.id === id) || null;
  }
  return (
    state.pendingConfirmations.find((p) => p.status === "pending") || null
  );
}

export async function resolvePendingConfirmation(
  id: string,
  status: "confirmed" | "cancelled",
  resultMessage?: string
): Promise<PendingConfirmation | null> {
  try {
    const db = await getMongoDb();
    if (db) {
      await db.collection<PendingConfirmation>("pending_actions").updateOne(
        { id },
        { $set: { status, ...(resultMessage ? { resultMessage } : {}) } }
      );
    }
  } catch (err) {
    console.warn("Mongo resolvePendingConfirmation fallback:", err);
  }

  const state = await loadPersistentMemory();
  const item = state.pendingConfirmations.find((p) => p.id === id);
  if (item) {
    item.status = status;
    if (resultMessage) item.resultMessage = resultMessage;
    await saveMemoryLocalFallback(state);
    return item;
  }
  return null;
}
