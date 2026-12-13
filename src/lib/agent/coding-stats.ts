import * as cheerio from "cheerio";
import {
  getCreatorProfile,
  saveCodingStatsSnapshot,
  type CodingStatsSnapshot,
  type CreatorProfile,
  type PlatformStat,
} from "@/lib/db/rias-repo";

export async function fetchLeetCodeStats(handle: string): Promise<PlatformStat> {
  const clean = handle.trim();
  const profileUrl = `https://leetcode.com/u/${clean}/`;
  if (!clean) {
    return {
      platform: "leetcode",
      handle: "",
      ok: false,
      profileUrl: "https://leetcode.com/",
      error: "Handle not linked",
    };
  }

  try {
    const res = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
        Referer: profileUrl,
      },
      body: JSON.stringify({
        query: `query userStats($username: String!) {
          matchedUser(username: $username) {
            username
            profile { ranking }
            userCalendar { streak totalActiveDays }
            submitStatsGlobal {
              acSubmissionNum { difficulty count }
            }
          }
          userContestRanking(username: $username) {
            rating
            globalRanking
          }
        }`,
        variables: { username: clean },
      }),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      data?: {
        matchedUser?: {
          profile?: { ranking?: number };
          userCalendar?: { streak?: number; totalActiveDays?: number };
          submitStatsGlobal?: {
            acSubmissionNum?: Array<{ difficulty: string; count: number }>;
          };
        };
        userContestRanking?: { rating?: number; globalRanking?: number };
      };
    };

    const user = json.data?.matchedUser;
    if (!user) throw new Error(`User "${clean}" not found on LeetCode`);

    const ac = user.submitStatsGlobal?.acSubmissionNum || [];
    const byDiff = (d: string) =>
      ac.find((x) => x.difficulty === d)?.count ?? 0;
    const totalSolved = byDiff("All");

    return {
      platform: "leetcode",
      handle: clean,
      ok: true,
      profileUrl,
      totalSolved,
      easySolved: byDiff("Easy"),
      mediumSolved: byDiff("Medium"),
      hardSolved: byDiff("Hard"),
      rating: json.data?.userContestRanking?.rating
        ? Math.round(json.data.userContestRanking.rating)
        : undefined,
      rank: user.profile?.ranking ? `#${user.profile.ranking.toLocaleString()}` : undefined,
      streak: user.userCalendar?.streak ?? 0,
      extra: `${user.userCalendar?.totalActiveDays ?? 0} active days`,
    };
  } catch (err) {
    return {
      platform: "leetcode",
      handle: clean,
      ok: false,
      profileUrl,
      error: err instanceof Error ? err.message : "Failed to fetch LeetCode stats",
    };
  }
}

export async function fetchGfgStats(handle: string): Promise<PlatformStat> {
  const clean = handle.trim();
  const profileUrl = `https://www.geeksforgeeks.org/user/${clean}/`;
  if (!clean) {
    return {
      platform: "gfg",
      handle: "",
      ok: false,
      profileUrl: "https://www.geeksforgeeks.org/",
      error: "Handle not linked",
    };
  }

  try {
    // Try GFG public profile page scrape + fallback API
    const res = await fetch(profileUrl, {
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const $ = cheerio.load(html);
    const bodyText = $("body").text().replace(/\s+/g, " ");

    // Extract JSON embedded in __NEXT_DATA__ if present
    const nextDataText = $("#__NEXT_DATA__").text();
    let totalSolved: number | undefined;
    let codingScore: number | string | undefined;
    let streak: number | undefined;

    if (nextDataText) {
      try {
        const parsed = JSON.parse(nextDataText) as {
          props?: {
            pageProps?: {
              userInfo?: {
                total_problems_solved?: number;
                score?: number;
                pod_solved_longest_streak?: number;
                pod_solved_global_longest_streak?: number;
                institute_rank?: number;
              };
            };
          };
        };
        const info = parsed.props?.pageProps?.userInfo;
        if (info) {
          totalSolved = info.total_problems_solved;
          codingScore = info.score;
          streak = info.pod_solved_longest_streak;
        }
      } catch {
        // Fallback to regex extraction below
      }
    }

    if (totalSolved === undefined) {
      const solvedMatch = bodyText.match(/Problem Solved\s*(\d+)/i);
      if (solvedMatch) totalSolved = Number(solvedMatch[1]);
    }
    if (codingScore === undefined) {
      const scoreMatch = bodyText.match(/Coding Score\s*(\d+)/i);
      if (scoreMatch) codingScore = Number(scoreMatch[1]);
    }

    return {
      platform: "gfg",
      handle: clean,
      ok: true,
      profileUrl,
      totalSolved: totalSolved ?? 0,
      rating: codingScore,
      streak,
      extra: codingScore !== undefined ? `Coding Score ${codingScore}` : "Profile active",
    };
  } catch (err) {
    return {
      platform: "gfg",
      handle: clean,
      ok: false,
      profileUrl,
      error: err instanceof Error ? err.message : "Failed to fetch GFG stats",
    };
  }
}

export async function fetchCodeChefStats(handle: string): Promise<PlatformStat> {
  const clean = handle.trim();
  const profileUrl = `https://www.codechef.com/users/${clean}`;
  if (!clean) {
    return {
      platform: "codechef",
      handle: "",
      ok: false,
      profileUrl: "https://www.codechef.com/",
      error: "Handle not linked",
    };
  }

  try {
    const res = await fetch(profileUrl, {
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const $ = cheerio.load(html);

    const ratingText = $(".rating-number").first().text().trim();
    const stars = $(".rating-star").first().text().trim();
    const globalRank = $(".rating-ranks ul li strong").first().text().trim();
    const solvedMatch = $("body")
      .text()
      .match(/Total Problems Solved:\s*(\d+)/i);
    const totalSolved = solvedMatch ? Number(solvedMatch[1]) : 0;

    if (!ratingText && !$("h1").text().trim()) {
      throw new Error(`User "${clean}" not found on CodeChef`);
    }

    return {
      platform: "codechef",
      handle: clean,
      ok: true,
      profileUrl,
      totalSolved,
      rating: ratingText ? `${ratingText} ${stars}`.trim() : undefined,
      rank: globalRank ? `Global #${globalRank}` : undefined,
      extra: stars ? `${stars} Coder` : "CodeChef linked",
    };
  } catch (err) {
    return {
      platform: "codechef",
      handle: clean,
      ok: false,
      profileUrl,
      error: err instanceof Error ? err.message : "Failed to fetch CodeChef stats",
    };
  }
}

export async function fetchHackerRankStats(handle: string): Promise<PlatformStat> {
  const clean = handle.trim();
  const profileUrl = `https://www.hackerrank.com/profile/${clean}`;
  if (!clean) {
    return {
      platform: "hackerrank",
      handle: "",
      ok: false,
      profileUrl: "https://www.hackerrank.com/",
      error: "Handle not linked",
    };
  }

  try {
    const [profRes, badgeRes] = await Promise.all([
      fetch(`https://www.hackerrank.com/rest/contests/master/hackers/${clean}/profile`, {
        signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      }),
      fetch(`https://www.hackerrank.com/rest/hackers/${clean}/badges`, {
        signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      }),
    ]);

    if (!profRes.ok) throw new Error(`HTTP ${profRes.status}`);
    const profJson = (await profRes.json()) as {
      model?: { username?: string; country?: string; level?: number };
    };
    const badgeJson = badgeRes.ok
      ? ((await badgeRes.json()) as {
          models?: Array<{
            badge_name?: string;
            stars?: number;
            solved?: number;
          }>;
        })
      : { models: [] };

    const badges = badgeJson.models || [];
    const totalSolved = badges.reduce((acc, b) => acc + (b.solved || 0), 0);

    return {
      platform: "hackerrank",
      handle: profJson.model?.username || clean,
      ok: true,
      profileUrl,
      totalSolved,
      badges: badges.length,
      extra: `${badges.length} badges (${badges.reduce((s, b) => s + (b.stars || 0), 0)}★)`,
    };
  } catch (err) {
    return {
      platform: "hackerrank",
      handle: clean,
      ok: false,
      profileUrl,
      error: err instanceof Error ? err.message : "Failed to fetch HackerRank stats",
    };
  }
}

export async function pullAllCodingStats(
  overrideHandles?: Partial<CreatorProfile["handles"]>
): Promise<CodingStatsSnapshot> {
  const profile = await getCreatorProfile();
  const handles = {
    ...profile.handles,
    ...(overrideHandles || {}),
  };

  const platforms = await Promise.all([
    fetchLeetCodeStats(handles.leetcode),
    fetchGfgStats(handles.gfg),
    fetchCodeChefStats(handles.codechef),
    fetchHackerRankStats(handles.hackerrank),
  ]);

  const combinedSolved = platforms.reduce(
    (sum, p) => sum + (p.ok && typeof p.totalSolved === "number" ? p.totalSolved : 0),
    0
  );

  const snapshot: CodingStatsSnapshot = {
    id: `stats-${Date.now()}`,
    fetchedAt: new Date().toISOString(),
    combinedSolved,
    platforms,
  };

  await saveCodingStatsSnapshot(snapshot);
  return snapshot;
}
