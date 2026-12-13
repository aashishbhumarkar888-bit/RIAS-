import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import * as cheerio from "cheerio";
import { recordSolvedChallenge, SOLUTIONS_DIR } from "./streak-store";

const execFileAsync = promisify(execFile);

export interface CodingProblemDetails {
  platform: "leetcode" | "gfg" | "hackerrank";
  title: string;
  difficulty: string;
  url: string;
  tags: string[];
  promptText: string;
  starterCodeCpp: string;
  starterCodePython: string;
  starterCodeJs: string;
  sampleTestcases: string;
}

export async function fetchLeetCodeProblem(
  slugOrUrl?: string
): Promise<CodingProblemDetails> {
  let titleSlug = "";
  let dailyDate = "";

  if (slugOrUrl && slugOrUrl.trim()) {
    const cleaned = slugOrUrl.trim();
    const urlMatch = cleaned.match(/leetcode\.com\/problems\/([^/?#]+)/i);
    titleSlug = urlMatch
      ? urlMatch[1]
      : cleaned
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, "-")
          .replace(/^-+|-+$/g, "");
  }

  if (!titleSlug) {
    const dailyRes = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
        Referer: "https://leetcode.com/problemset/",
      },
      body: JSON.stringify({
        query: `query questionOfToday {
          activeDailyCodingChallengeQuestion {
            date
            link
            question {
              title
              titleSlug
              difficulty
            }
          }
        }`,
      }),
    });

    if (!dailyRes.ok) {
      throw new Error(`LeetCode API returned HTTP ${dailyRes.status}`);
    }
    const dailyJson = (await dailyRes.json()) as {
      data?: {
        activeDailyCodingChallengeQuestion?: {
          date: string;
          question: { titleSlug: string };
        };
      };
    };
    const daily = dailyJson.data?.activeDailyCodingChallengeQuestion;
    if (!daily?.question?.titleSlug) {
      throw new Error("Could not fetch today's LeetCode daily challenge.");
    }
    titleSlug = daily.question.titleSlug;
    dailyDate = daily.date;
  }

  const qRes = await fetch("https://leetcode.com/graphql", {
    method: "POST",
    signal: AbortSignal.timeout(12000),
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0",
      Referer: `https://leetcode.com/problems/${titleSlug}/`,
    },
    body: JSON.stringify({
      query: `query questionData($titleSlug: String!) {
        question(titleSlug: $titleSlug) {
          questionId
          title
          titleSlug
          difficulty
          content
          exampleTestcases
          topicTags { name }
          codeSnippets { langSlug code }
        }
      }`,
      variables: { titleSlug },
    }),
  });

  if (!qRes.ok) {
    throw new Error(`LeetCode problem fetch failed: HTTP ${qRes.status}`);
  }

  const qJson = (await qRes.json()) as {
    data?: {
      question?: {
        questionId: string;
        title: string;
        titleSlug: string;
        difficulty: string;
        content: string;
        exampleTestcases: string;
        topicTags: Array<{ name: string }>;
        codeSnippets: Array<{ langSlug: string; code: string }>;
      };
    };
  };

  const q = qJson.data?.question;
  if (!q) {
    throw new Error(`LeetCode problem "${titleSlug}" not found.`);
  }

  const $ = cheerio.load(q.content || "");
  const promptText = $.text().replace(/\s+/g, " ").trim().slice(0, 3200);
  const cppSnippet =
    q.codeSnippets?.find((s) => s.langSlug === "cpp")?.code || "";
  const pySnippet =
    q.codeSnippets?.find((s) => s.langSlug === "python3")?.code || "";
  const jsSnippet =
    q.codeSnippets?.find((s) => s.langSlug === "javascript")?.code || "";

  return {
    platform: "leetcode",
    title: dailyDate ? `[Daily ${dailyDate}] ${q.title}` : q.title,
    difficulty: q.difficulty || "Medium",
    url: `https://leetcode.com/problems/${q.titleSlug}/`,
    tags: (q.topicTags || []).map((t) => t.name).slice(0, 6),
    promptText,
    starterCodeCpp: cppSnippet,
    starterCodePython: pySnippet,
    starterCodeJs: jsSnippet,
    sampleTestcases: (q.exampleTestcases || "").slice(0, 800),
  };
}

export async function fetchGfgProblem(
  queryOrUrl?: string
): Promise<CodingProblemDetails> {
  const cleaned = (queryOrUrl || "").trim();
  const hasExplicitUrl = /^https?:\/\//i.test(cleaned);
  const isDailyIntent =
    !cleaned ||
    (!hasExplicitUrl && /\b(potd|today|daily)\b/i.test(cleaned));

  if (isDailyIntent) {
    return fetchGfgDailyProblem();
  }

  let slug = "";
  let canonicalUrl = cleaned;

  const urlMatch = cleaned.match(
    /geeksforgeeks\.org\/problems\/([^/?#]+)/i
  );
  if (urlMatch) {
    slug = urlMatch[1];
  } else {
    // Slugify natural problem name first (e.g. "Kadane's Algorithm" -> "kadanes-algorithm")
    const candidateSlug = cleaned
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    slug = candidateSlug;
    canonicalUrl = `https://www.geeksforgeeks.org/problems/${candidateSlug}/1`;
  }

  // Query GFG Practice API for full structured problem data + C++ Solution starter
  if (slug) {
    const apiRes = await fetch(
      `https://practiceapi.geeksforgeeks.org/api/latest/problems/${encodeURIComponent(slug)}/`,
      {
        signal: AbortSignal.timeout(12000),
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
          Accept: "application/json",
        },
      }
    ).catch(() => null);

    if (apiRes?.ok) {
      const json = (await apiRes.json()) as {
        results?: {
          problem_name?: string;
          slug?: string;
          difficulty?: string;
          problem_question?: string;
          constraints_display?: string;
          expected_time_complexity?: string;
          expected_auxiliary_space?: string;
          tags?: { topic_tags?: string[] };
          extra?: {
            input?: string;
            initial_user_func?: {
              cpp?: { user_code?: string; initial_code?: string };
              python3?: { user_code?: string };
              javascript?: { user_code?: string };
            };
          };
        };
      };
      const r = json.results;
      if (r) {
        const $ = cheerio.load(r.problem_question || "");
        const bodyText = $.text().replace(/\s+/g, " ").trim();
        const extras = [
          r.constraints_display ? `Constraints: ${r.constraints_display}` : "",
          r.expected_time_complexity
            ? `Expected Time: ${r.expected_time_complexity}`
            : "",
          r.expected_auxiliary_space
            ? `Expected Space: ${r.expected_auxiliary_space}`
            : "",
        ]
          .filter(Boolean)
          .join(" | ");

        const problemSlug = r.slug || slug;
        const starterCpp =
          r.extra?.initial_user_func?.cpp?.user_code?.trim() ||
          "#include <bits/stdc++.h>\nusing namespace std;\nclass Solution {\n  public:\n    // Write solution here\n};";

        return {
          platform: "gfg",
          title: r.problem_name || slug,
          difficulty: r.difficulty || "Practice",
          url: canonicalUrl.startsWith("http")
            ? canonicalUrl
            : `https://www.geeksforgeeks.org/problems/${problemSlug}/1`,
          tags: r.tags?.topic_tags?.slice(0, 6) || ["gfg"],
          promptText: `${bodyText}${extras ? `\n${extras}` : ""}`.slice(0, 3400),
          starterCodeCpp: starterCpp,
          starterCodePython:
            r.extra?.initial_user_func?.python3?.user_code?.trim() ||
            "# Write Solution class",
          starterCodeJs:
            r.extra?.initial_user_func?.javascript?.user_code?.trim() ||
            "// Write Solution class",
          sampleTestcases: String(r.extra?.input || "").slice(0, 800),
        };
      }
    }

    // If direct slug failed and query wasn't a URL, search GFG Practice catalog
    if (!urlMatch) {
      const searchRes = await fetch(
        `https://practiceapi.geeksforgeeks.org/api/vr/problems/?pageMode=explore&search=${encodeURIComponent(cleaned)}&page=1`,
        {
          signal: AbortSignal.timeout(12000),
          headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
        }
      ).catch(() => null);
      if (searchRes?.ok) {
        const sJson = (await searchRes.json()) as {
          results?: Array<{ slug?: string }>;
        };
        const firstSlug = sJson.results?.[0]?.slug;
        if (firstSlug && firstSlug !== slug) {
          return fetchGfgProblem(
            `https://www.geeksforgeeks.org/problems/${firstSlug}/1`
          );
        }
      }
    }
  }

  return fetchWebProblemPage("gfg", canonicalUrl);
}

export async function fetchGfgDailyProblem(): Promise<CodingProblemDetails> {
  const res = await fetch(
    "https://practiceapi.geeksforgeeks.org/api/vr/problems-of-day/problem/today/",
    {
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
        Accept: "application/json",
      },
    }
  );

  if (!res.ok) {
    throw new Error(`GFG POTD API returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    problem_name?: string;
    problem_url?: string;
    difficulty?: string;
    tags?: { topic_tags?: string[] };
  };

  if (!data.problem_url) {
    throw new Error("Could not locate today's GFG Problem of the Day URL.");
  }

  const slugMatch = data.problem_url.match(/\/problems\/([^/?#]+)/i);
  const details = slugMatch
    ? await fetchGfgProblem(data.problem_url)
    : await fetchWebProblemPage("gfg", data.problem_url);

  return {
    ...details,
    title: data.problem_name
      ? `[GFG POTD] ${data.problem_name}`
      : details.title,
    difficulty: data.difficulty || details.difficulty,
    tags: data.tags?.topic_tags?.slice(0, 6) || details.tags,
  };
}

export async function fetchWebProblemPage(
  platform: "gfg" | "hackerrank",
  url: string
): Promise<CodingProblemDetails> {
  const cleaned = url.trim();
  if (!cleaned && platform === "gfg") {
    return fetchGfgDailyProblem();
  }
  if (!/^https?:\/\//i.test(cleaned)) {
    throw new Error(
      `Pass a full ${platform.toUpperCase()} problem URL (https://...) to fetch.`
    );
  }

  const res = await fetch(cleaned, {
    signal: AbortSignal.timeout(12000),
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
    },
  });

  if (!res.ok) {
    throw new Error(`${platform.toUpperCase()} returned HTTP ${res.status}`);
  }

  const html = await res.text();
  const $ = cheerio.load(html);
  const title =
    $("h1").first().text().trim() ||
    $("title").first().text().trim() ||
    `${platform.toUpperCase()} Challenge`;

  $("script, style, nav, footer").remove();
  const promptText = $("body").text().replace(/\s+/g, " ").trim().slice(0, 3200);

  return {
    platform,
    title,
    difficulty: "Practice",
    url: cleaned,
    tags: [platform],
    promptText,
    starterCodeCpp:
      "#include <bits/stdc++.h>\nusing namespace std;\n// Write Solution and main() assert tests",
    starterCodePython: "# Write solution function and local assert tests",
    starterCodeJs: "// Write solution function and local assert tests",
    sampleTestcases: "",
  };
}

export async function runAndVerifyCodingSolution(params: {
  platform: "leetcode" | "gfg" | "hackerrank";
  title: string;
  difficulty: string;
  problemUrl: string;
  language: "cpp17" | "python" | "javascript";
  code: string;
}): Promise<{
  solutionPath: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  streakDays: number;
}> {
  await mkdir(SOLUTIONS_DIR, { recursive: true });
  const safeBase = params.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

  const ext =
    params.language === "cpp17"
      ? "cpp"
      : params.language === "python"
      ? "py"
      : "mjs";
  const filePath = path.join(
    SOLUTIONS_DIR,
    `${params.platform}_${safeBase}.${ext}`
  );
  await writeFile(filePath, params.code, "utf8");

  let stdout = "";
  let stderr = "";
  let exitCode = 0;

  try {
    if (params.language === "cpp17") {
      const exePath = path.join(
        SOLUTIONS_DIR,
        `${params.platform}_${safeBase}.exe`
      );
      await execFileAsync(
        "g++",
        ["-std=c++17", "-O2", filePath, "-o", exePath],
        { timeout: 15000, maxBuffer: 512 * 1024 }
      );
      const runRes = await execFileAsync(exePath, [], {
        timeout: 10000,
        maxBuffer: 512 * 1024,
      });
      stdout = runRes.stdout.trim();
      stderr = runRes.stderr.trim();
    } else {
      const bin = params.language === "python" ? "python" : "node";
      const res = await execFileAsync(bin, [filePath], {
        timeout: 10000,
        maxBuffer: 512 * 1024,
      });
      stdout = res.stdout.trim();
      stderr = res.stderr.trim();
    }
  } catch (err: unknown) {
    const e = err as {
      code?: number;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    exitCode = typeof e.code === "number" ? e.code : 1;
    stdout = (e.stdout || "").trim();
    stderr = (e.stderr || e.message || "Execution failed").trim();
  }

  const updated = await recordSolvedChallenge({
    platform: params.platform,
    title: params.title,
    difficulty: params.difficulty,
    url: params.problemUrl,
    language: params.language,
    solutionPath: filePath,
    testsPassed: exitCode === 0,
  });

  return {
    solutionPath: filePath,
    exitCode,
    stdout: stdout.slice(0, 1500),
    stderr: stderr.slice(0, 1500),
    streakDays: updated.streakDays,
  };
}

export async function openUrlInLocalBrowser(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error("Only http/https URLs can be opened.");
  }
  try {
    if (process.platform === "win32") {
      await execFileAsync("cmd.exe", ["/c", "start", "", url], {
        timeout: 5000,
      });
    } else if (process.platform === "darwin") {
      await execFileAsync("open", [url], { timeout: 5000 });
    } else {
      await execFileAsync("xdg-open", [url], { timeout: 5000 });
    }
    return `Opened ${url} in your local browser.`;
  } catch (err) {
    return `Could not auto-launch browser (${
      err instanceof Error ? err.message : "error"
    }). Open manually: ${url}`;
  }
}
