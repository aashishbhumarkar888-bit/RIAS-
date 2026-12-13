import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const VAULT_DIR =
  process.env.VERCEL || process.env.READ_ONLY_FS
    ? path.join("/tmp", ".rias-data")
    : path.join(process.cwd(), ".rias-data");

const VAULT_FILE = path.join(VAULT_DIR, "vault.enc");
const VAULT_KEY_FILE = path.join(VAULT_DIR, ".vault.key");

export interface VaultEntryStored {
  domain: string;
  label: string;
  email: string;
  username: string;
  iv: string;
  tag: string;
  encryptedPassword: string;
  createdAt: string;
  lastLoginAt?: string;
}

export interface VaultPublicAccount {
  domain: string;
  label: string;
  email: string;
  username: string;
  hasPassword: true;
  createdAt: string;
  lastLoginAt?: string;
}

export function normalizeVaultDomain(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return "default";
  try {
    const u = new URL(cleaned.includes("://") ? cleaned : `https://${cleaned}`);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return cleaned.replace(/^www\./, "").split("/")[0] || "default";
  }
}

function generateStrongPassword(length = 16): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*_-+=";
  const all = upper + lower + digits + symbols;
  const bytes = randomBytes(length);
  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < length; i++) {
    chars.push(all[bytes[i] % all.length]);
  }
  // Fisher-Yates shuffle with crypto randomBytes
  const shuf = randomBytes(chars.length);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuf[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function readLocalEnvSecret(name: string): string {
  const fromProc = process.env[name]?.trim();
  if (fromProc) return fromProc;
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (!existsSync(envPath)) return "";
    const raw = readFileSync(envPath, "utf8");
    const m = raw.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*)\\s*$`, "m"));
    return m?.[1]?.trim().replace(/^["']|["']$/g, "") || "";
  } catch {
    return "";
  }
}

async function resolveVaultMasterKey(): Promise<Buffer> {
  const envKey = readLocalEnvSecret("RIAS_VAULT_KEY");
  if (envKey) {
    return createHash("sha256").update(envKey).digest();
  }

  await mkdir(VAULT_DIR, { recursive: true });
  if (existsSync(VAULT_KEY_FILE)) {
    const hex = (await readFile(VAULT_KEY_FILE, "utf8")).trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, "hex");
    }
  }

  const fresh = randomBytes(32);
  await writeFile(VAULT_KEY_FILE, fresh.toString("hex"), {
    encoding: "utf8",
    mode: 0o600,
  });
  return fresh;
}

function encryptSecret(plain: string, key: Buffer): {
  iv: string;
  tag: string;
  cipherHex: string;
} {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("hex"),
    tag: tag.toString("hex"),
    cipherHex: encrypted.toString("hex"),
  };
}

function decryptSecret(
  record: { iv: string; tag: string; encryptedPassword: string },
  key: Buffer
): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(record.iv, "hex")
  );
  decipher.setAuthTag(Buffer.from(record.tag, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(record.encryptedPassword, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

async function readVaultStore(): Promise<Record<string, VaultEntryStored>> {
  try {
    if (!existsSync(VAULT_FILE)) return {};
    const raw = await readFile(VAULT_FILE, "utf8");
    return JSON.parse(raw) as Record<string, VaultEntryStored>;
  } catch {
    return {};
  }
}

async function writeVaultStore(
  store: Record<string, VaultEntryStored>
): Promise<void> {
  await mkdir(VAULT_DIR, { recursive: true });
  await writeFile(VAULT_FILE, JSON.stringify(store, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
}

function toPublicAccount(e: VaultEntryStored): VaultPublicAccount {
  return {
    domain: e.domain,
    label: e.label,
    email: e.email,
    username: e.username,
    hasPassword: true,
    createdAt: e.createdAt,
    lastLoginAt: e.lastLoginAt,
  };
}

export async function vaultListAccounts(): Promise<VaultPublicAccount[]> {
  const store = await readVaultStore();
  return Object.values(store).map(toPublicAccount);
}

export async function vaultSaveCredentials(
  domainRaw: string,
  params: {
    label?: string;
    email?: string;
    username?: string;
    password: string;
  }
): Promise<VaultPublicAccount> {
  const domain = normalizeVaultDomain(domainRaw);
  const key = await resolveVaultMasterKey();
  const store = await readVaultStore();
  const existing = store[domain];
  const { iv, tag, cipherHex } = encryptSecret(params.password, key);
  const now = new Date().toISOString();

  const updated: VaultEntryStored = {
    domain,
    label: params.label || existing?.label || domain,
    email: params.email ?? existing?.email ?? "",
    username: params.username ?? existing?.username ?? "",
    iv,
    tag,
    encryptedPassword: cipherHex,
    createdAt: existing?.createdAt || now,
    lastLoginAt: existing?.lastLoginAt,
  };

  store[domain] = updated;
  await writeVaultStore(store);
  return toPublicAccount(updated);
}

export async function vaultPrepareCredentials(
  domainRaw: string,
  email?: string,
  username?: string
): Promise<{
  domain: string;
  email: string;
  username: string;
  status: "existing" | "generated";
}> {
  const domain = normalizeVaultDomain(domainRaw);
  const store = await readVaultStore();
  const existing = store[domain];

  const defaultEmail =
    email?.trim() ||
    existing?.email ||
    readLocalEnvSecret("IMAP_USER") ||
    "aashishbhumarkar888@gmail.com";
  const defaultUsername =
    username?.trim() ||
    existing?.username ||
    defaultEmail.split("@")[0] ||
    "aashishbhumarkar";

  if (existing && existing.encryptedPassword) {
    return {
      domain,
      email: existing.email || defaultEmail,
      username: existing.username || defaultUsername,
      status: "existing",
    };
  }

  const generatedPassword = generateStrongPassword(16);
  await vaultSaveCredentials(domain, {
    label: domain,
    email: defaultEmail,
    username: defaultUsername,
    password: generatedPassword,
  });

  return {
    domain,
    email: defaultEmail,
    username: defaultUsername,
    status: "generated",
  };
}

/**
 * Strictly server-side in-memory decryption for Playwright field injection.
 * NEVER return this value in LLM outputs, HTTP JSON, or logs.
 */
export async function vaultGetSecretForBrowser(
  domainRaw: string,
  field: "email" | "username" | "password"
): Promise<string | null> {
  const domain = normalizeVaultDomain(domainRaw);
  const store = await readVaultStore();
  const entry = store[domain];
  if (!entry) return null;

  if (field === "email") return entry.email || null;
  if (field === "username") return entry.username || entry.email || null;

  const key = await resolveVaultMasterKey();
  const decrypted = decryptSecret(entry, key);
  entry.lastLoginAt = new Date().toISOString();
  await writeVaultStore(store).catch(() => {});
  return decrypted;
}
