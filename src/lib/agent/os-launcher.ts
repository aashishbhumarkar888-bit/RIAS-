import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { ensureChromeCdp } from "./chrome-cdp";

export type DesktopAppId =
  | "chrome"
  | "vscode"
  | "terminal"
  | "powershell"
  | "explorer"
  | "notepad"
  | "calculator"
  | "spotify";

const UNSAFE_ARG_PATTERN = /[;&|`$<>^!]/;

function sanitizeTarget(raw?: string): string | undefined {
  const clean = (raw || "").trim();
  if (!clean) return undefined;
  if (UNSAFE_ARG_PATTERN.test(clean) || clean.includes("..")) {
    throw new Error("Blocked unsafe characters in desktop app target argument.");
  }
  return clean;
}

function findLocalExe(candidates: Array<string | undefined>): string | undefined {
  return candidates.find((p): p is string => Boolean(p && existsSync(p)));
}

export async function openDesktopApp(
  app: DesktopAppId,
  target?: string
): Promise<{ ok: boolean; app: DesktopAppId; message: string }> {
  const cleanTarget = sanitizeTarget(target);

  if (app === "chrome") {
    const res = await ensureChromeCdp({
      url: cleanTarget,
      focus: true,
    });
    return {
      ok: true,
      app,
      message: `Opened ${res.browserLabel} with CDP enabled${cleanTarget ? ` at ${cleanTarget}` : ""}.`,
    };
  }

  const localAppData = process.env.LOCALAPPDATA || "";
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";

  let exe = "";
  let args: string[] = [];

  switch (app) {
    case "vscode": {
      exe =
        findLocalExe([
          localAppData
            ? path.join(localAppData, "Programs", "Microsoft VS Code", "Code.exe")
            : undefined,
          path.join(programFiles, "Microsoft VS Code", "Code.exe"),
        ]) || "code.cmd";
      args = cleanTarget ? [cleanTarget] : [process.cwd()];
      break;
    }
    case "terminal": {
      exe =
        findLocalExe([
          localAppData
            ? path.join(localAppData, "Microsoft", "WindowsApps", "wt.exe")
            : undefined,
        ]) || "wt.exe";
      args = cleanTarget ? ["-d", cleanTarget] : ["-d", process.cwd()];
      break;
    }
    case "powershell": {
      exe = "powershell.exe";
      args = ["-NoExit", "-WorkingDirectory", cleanTarget || process.cwd()];
      break;
    }
    case "explorer": {
      exe = "explorer.exe";
      args = [cleanTarget || process.cwd()];
      break;
    }
    case "notepad": {
      exe = "notepad.exe";
      if (cleanTarget) args = [cleanTarget];
      break;
    }
    case "calculator": {
      exe = "calc.exe";
      break;
    }
    case "spotify": {
      const spotifyExe = findLocalExe([
        process.env.APPDATA
          ? path.join(process.env.APPDATA, "Spotify", "Spotify.exe")
          : undefined,
      ]);
      if (spotifyExe) {
        exe = spotifyExe;
      } else {
        exe = "explorer.exe";
        args = ["spotify:"];
      }
      break;
    }
  }

  try {
    const child = spawn(exe, args, {
      detached: true,
      stdio: "ignore",
      shell: exe.endsWith(".cmd"),
      windowsHide: false,
    });
    child.unref();
    return {
      ok: true,
      app,
      message: `Launched ${app.toUpperCase()}${cleanTarget ? ` (${cleanTarget})` : ""}.`,
    };
  } catch (err) {
    return {
      ok: false,
      app,
      message: `Could not launch ${app}: ${
        err instanceof Error ? err.message : "Executable unavailable"
      }`,
    };
  }
}
