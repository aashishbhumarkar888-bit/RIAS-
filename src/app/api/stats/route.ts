import { NextResponse } from "next/server";
import { pullAllCodingStats } from "@/lib/agent/coding-stats";
import { getLatestCodingStatsSnapshot } from "@/lib/db/rias-repo";

export async function GET() {
  const snapshot = await getLatestCodingStatsSnapshot();
  return NextResponse.json({ snapshot });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      handles?: {
        leetcode?: string;
        gfg?: string;
        codechef?: string;
        hackerrank?: string;
      };
    };

    const snapshot = await pullAllCodingStats(body.handles);
    return NextResponse.json({ snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to pull stats." },
      { status: 500 }
    );
  }
}
