import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMongoDb } from "@/lib/db/mongodb";

const SOUL_FILE_PATH = path.join(process.cwd(), "config", "SOUL.md");

export async function loadSoulContract(): Promise<{
  content: string;
  updatedAt: string;
  source: "mongodb" | "filesystem";
}> {
  let fileContent = "";
  try {
    fileContent = await readFile(SOUL_FILE_PATH, "utf8");
  } catch {
    fileContent = "# SOUL.md\nYou are RIAS, Aashish Bhumarkar's autonomous AI command center.";
  }

  try {
    const db = await getMongoDb();
    if (db) {
      const doc = await db
        .collection<{ id: string; content: string; updatedAt: string }>(
          "soul_contracts"
        )
        .findOne({ id: "primary" }, { projection: { _id: 0 } });
      if (doc?.content) {
        return {
          content: doc.content,
          updatedAt: doc.updatedAt,
          source: "mongodb",
        };
      }
      // Seed MongoDB from repo SOUL.md on first run
      const now = new Date().toISOString();
      await db.collection("soul_contracts").updateOne(
        { id: "primary" },
        { $set: { id: "primary", content: fileContent, updatedAt: now } },
        { upsert: true }
      );
    }
  } catch (err) {
    console.warn("Mongo loadSoulContract fallback:", err);
  }

  return {
    content: fileContent,
    updatedAt: new Date().toISOString(),
    source: "filesystem",
  };
}

export async function saveSoulContract(content: string): Promise<{
  content: string;
  updatedAt: string;
}> {
  const cleaned = content.trim() + "\n";
  const now = new Date().toISOString();

  try {
    const db = await getMongoDb();
    if (db) {
      await db
        .collection("soul_contracts")
        .updateOne(
          { id: "primary" },
          { $set: { id: "primary", content: cleaned, updatedAt: now } },
          { upsert: true }
        );
    }
  } catch (err) {
    console.warn("Mongo saveSoulContract fallback:", err);
  }

  try {
    await mkdir(path.dirname(SOUL_FILE_PATH), { recursive: true });
    await writeFile(SOUL_FILE_PATH, cleaned, "utf8");
  } catch {
    // Ignore on read-only serverless filesystems
  }

  return { content: cleaned, updatedAt: now };
}
