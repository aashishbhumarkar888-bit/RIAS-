import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const WORKSPACE_ROOT = process.cwd();

function resolveWorkspacePath(relPath: string): string {
  const cleaned = (relPath || ".").trim();
  const abs = path.resolve(WORKSPACE_ROOT, cleaned);
  if (!abs.startsWith(WORKSPACE_ROOT)) {
    throw new Error("Access denied: path must remain inside workspace.");
  }
  return abs;
}

export async function listWorkspaceDir(relPath = "."): Promise<string[]> {
  const abs = resolveWorkspacePath(relPath);
  const entries = await readdir(abs, { withFileTypes: true });
  return entries
    .filter((e) => e.name !== "node_modules" && e.name !== ".next")
    .slice(0, 80)
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
}

export async function readWorkspaceFile(relPath: string): Promise<string> {
  const abs = resolveWorkspacePath(relPath);
  const base = path.basename(abs).toLowerCase();
  if (base.startsWith(".env")) {
    throw new Error("Protected file: .env files cannot be read by agent tools.");
  }
  const info = await stat(abs);
  if (info.size > 200_000) {
    const content = await readFile(abs, "utf8");
    return content.slice(0, 12000) + "\n... [truncated]";
  }
  return readFile(abs, "utf8");
}

export async function writeWorkspaceFile(
  relPath: string,
  content: string
): Promise<string> {
  const abs = resolveWorkspacePath(relPath);
  const base = path.basename(abs).toLowerCase();
  if (base.startsWith(".env") || base === "package-lock.json") {
    throw new Error(`Protected file: ${base} cannot be modified by agent.`);
  }
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content, "utf8");
  return `Wrote ${content.length} bytes to ${path.relative(WORKSPACE_ROOT, abs)}`;
}

const BLOCKED_CMD_PATTERNS = [
  /remove-item\s+.*-recurse.*-force\s+[a-z]:\\/i,
  /\bformat\b/i,
  /\bshutdown\b/i,
  /\bdel\s+\/s/i,
  /rm\s+-rf\s+\//i,
];

export async function runLocalPowerShell(command: string): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
}> {
  const trimmed = command.trim();
  if (!trimmed) {
    throw new Error("Command cannot be empty.");
  }
  if (BLOCKED_CMD_PATTERNS.some((re) => re.test(trimmed))) {
    throw new Error("Blocked potentially destructive system command.");
  }

  try {
    const res = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", trimmed],
      {
        cwd: WORKSPACE_ROOT,
        timeout: 15000,
        maxBuffer: 512 * 1024,
      }
    );
    return {
      exitCode: 0,
      stdout: res.stdout.trim().slice(0, 3500),
      stderr: res.stderr.trim().slice(0, 1500),
    };
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof e.code === "number" ? e.code : 1,
      stdout: (e.stdout || "").trim().slice(0, 2000),
      stderr: (e.stderr || e.message || "Command failed").trim().slice(0, 2000),
    };
  }
}
