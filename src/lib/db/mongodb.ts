import dns from "node:dns";
import { Resolver } from "node:dns/promises";
import { MongoClient, type Db, type MongoClientOptions } from "mongodb";

declare global {
  var _riasMongoClientPromise: Promise<MongoClient> | undefined;
  var _riasMongoUri: string | undefined;
  var _riasLastMongoFailureAt: number | undefined;
  var _riasLastMongoError: string | undefined;
}

const FAILURE_COOLDOWN_MS = 60_000;

const MONGO_CLIENT_OPTIONS: MongoClientOptions = {
  tls: true,
  family: 4,
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 5000,
  socketTimeoutMS: 15000,
  maxPoolSize: 10,
};

export function getConfiguredMongoUri(overrideUri?: string): string {
  return (overrideUri || process.env.MONGODB_URI || "").trim();
}

export function getMongoDbName(): string {
  return (process.env.MONGODB_DB_NAME || "rias_os").trim();
}

export function getLastMongoStatus(): {
  inCooldown: boolean;
  lastError?: string;
} {
  const failedAt = globalThis._riasLastMongoFailureAt;
  if (!failedAt) return { inCooldown: false };
  const elapsed = Date.now() - failedAt;
  if (elapsed < FAILURE_COOLDOWN_MS) {
    return { inCooldown: true, lastError: globalThis._riasLastMongoError };
  }
  return { inCooldown: false };
}

function clearMongoFailureCooldown() {
  globalThis._riasLastMongoFailureAt = undefined;
  globalThis._riasLastMongoError = undefined;
}

function markMongoFailure(err: unknown) {
  globalThis._riasLastMongoFailureAt = Date.now();
  globalThis._riasLastMongoError =
    err instanceof Error ? err.message : "MongoDB connection failed";
}

async function expandSrvUriViaPublicDns(srvUri: string): Promise<string> {
  const parsed = new URL(srvUri);
  const resolver = new Resolver();
  resolver.setServers(["8.8.8.8", "1.1.1.1"]);

  const srvRecords = await resolver.resolveSrv(`_mongodb._tcp.${parsed.hostname}`);
  if (!srvRecords.length) {
    throw new Error(`No SRV records found for ${parsed.hostname}`);
  }

  let txtQuery = "";
  try {
    const txtRecords = await resolver.resolveTxt(parsed.hostname);
    txtQuery = txtRecords.flat().join("&");
  } catch {
    txtQuery = "";
  }

  // Preserve original Atlas replicaSet shard hostnames so TLS SNI validates cleanly
  const hosts = srvRecords.map((r) => `${r.name}:${r.port}`).join(",");
  const params = new URLSearchParams(txtQuery);
  parsed.searchParams.forEach((v, k) => params.set(k, v));

  if (!params.has("tls") && !params.has("ssl")) {
    params.set("tls", "true");
  }
  if (!params.has("retryWrites")) {
    params.set("retryWrites", "true");
  }
  if (!params.has("w")) {
    params.set("w", "majority");
  }

  const auth = parsed.username
    ? `${parsed.username}:${parsed.password}@`
    : "";
  const dbPath =
    parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "/";
  return `mongodb://${auth}${hosts}${dbPath}?${params.toString()}`;
}

async function connectWithSrvFallback(rawUri: string): Promise<MongoClient> {
  try {
    if (rawUri.startsWith("mongodb+srv://")) {
      try {
        dns.setServers(["8.8.8.8", "1.1.1.1"]);
      } catch {
        // Ignore if active DNS queries prevent setServers
      }
    }
    const client = new MongoClient(rawUri, MONGO_CLIENT_OPTIONS);
    return await client.connect();
  } catch (primaryErr) {
    if (rawUri.startsWith("mongodb+srv://")) {
      try {
        const expandedUri = await expandSrvUriViaPublicDns(rawUri);
        const fallbackClient = new MongoClient(expandedUri, MONGO_CLIENT_OPTIONS);
        return await fallbackClient.connect();
      } catch (fallbackErr) {
        throw fallbackErr instanceof Error ? fallbackErr : primaryErr;
      }
    }
    throw primaryErr;
  }
}

export async function getMongoDb(overrideUri?: string): Promise<Db | null> {
  const uri = getConfiguredMongoUri(overrideUri);
  if (!uri) return null;

  // Fast-fail 0ms cooldown if a connection recently failed (prevents 8s+ API stalls)
  if (!overrideUri && globalThis._riasLastMongoFailureAt) {
    const elapsed = Date.now() - globalThis._riasLastMongoFailureAt;
    if (elapsed < FAILURE_COOLDOWN_MS) {
      return null;
    }
    clearMongoFailureCooldown();
  }

  if (
    !globalThis._riasMongoClientPromise ||
    globalThis._riasMongoUri !== uri
  ) {
    globalThis._riasMongoUri = uri;
    globalThis._riasMongoClientPromise = connectWithSrvFallback(uri)
      .then((client) => {
        clearMongoFailureCooldown();
        void ensureMongoIndexes(client.db(getMongoDbName())).catch(() => {});
        return client;
      })
      .catch((err) => {
        globalThis._riasMongoClientPromise = undefined;
        markMongoFailure(err);
        throw err;
      });
  }

  const connectedClient = await globalThis._riasMongoClientPromise;
  return connectedClient.db(getMongoDbName());
}

export async function ensureMongoIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("creator_profiles").createIndex({ id: 1 }, { unique: true }),
    db.collection("daily_history").createIndex({ solvedAt: -1 }),
    db.collection("coding_stats_snapshots").createIndex({ fetchedAt: -1 }),
    db.collection("roasts").createIndex({ slug: 1 }, { unique: true }),
    db.collection("conversation_sessions").createIndex({ createdAt: -1 }),
    db.collection("pending_actions").createIndex({ createdAt: -1 }),
    db.collection("session_summaries").createIndex({ updatedAt: -1 }),
    db.collection("memory_chronicles").createIndex({ id: 1 }, { unique: true }),
    db.collection("memory_chronicles").createIndex({ pinned: -1, updated_at: -1 }),
    db.collection("project_contexts").createIndex({ slug: 1 }, { unique: true }),
    db.collection("agent_skills").createIndex({ name: 1 }, { unique: true }),
    db.collection("scheduled_jobs").createIndex({ id: 1 }, { unique: true }),
    db.collection("automation_runs").createIndex({ startedAt: -1 }),
    db.collection("missions").createIndex({ updatedAt: -1 }),
  ]);
}

export async function pingLiveMongo(): Promise<{
  connected: boolean;
  dbName: string;
  error?: string;
}> {
  const uri = getConfiguredMongoUri();
  const dbName = getMongoDbName();
  if (!uri) {
    return { connected: false, dbName, error: "MONGODB_URI not set" };
  }

  const status = getLastMongoStatus();
  if (status.inCooldown) {
    return {
      connected: false,
      dbName,
      error: status.lastError || "MongoDB in 60s failure cooldown",
    };
  }

  try {
    const db = await getMongoDb();
    if (!db) return { connected: false, dbName, error: "No database handle" };
    const res = await db.admin().ping();
    clearMongoFailureCooldown();
    return { connected: Boolean(res?.ok === 1), dbName };
  } catch (err) {
    markMongoFailure(err);
    return {
      connected: false,
      dbName,
      error: err instanceof Error ? err.message : "Ping failed",
    };
  }
}

export async function testMongoConnection(uri?: string): Promise<{
  ok: boolean;
  dbName: string;
  collections: string[];
  error?: string;
}> {
  const targetUri = getConfiguredMongoUri(uri);
  const dbName = getMongoDbName();
  if (!targetUri) {
    return {
      ok: false,
      dbName,
      collections: [],
      error: "No MONGODB_URI provided.",
    };
  }

  let tempClient: MongoClient | null = null;
  try {
    tempClient = await connectWithSrvFallback(targetUri);
    const db = tempClient.db(dbName);
    const ping = await db.admin().ping();
    if (!ping?.ok) throw new Error("MongoDB admin ping returned non-ok.");
    await ensureMongoIndexes(db);
    const cols = await db.listCollections().toArray();
    clearMongoFailureCooldown();
    return {
      ok: true,
      dbName,
      collections: cols.map((c) => c.name),
    };
  } catch (err) {
    markMongoFailure(err);
    return {
      ok: false,
      dbName,
      collections: [],
      error: err instanceof Error ? err.message : "MongoDB connection failed.",
    };
  } finally {
    await tempClient?.close().catch(() => {});
  }
}
