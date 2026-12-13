import { NextResponse } from "next/server";
import { listMissions } from "@/lib/agent/mission-runner";

export async function GET() {
  const missions = await listMissions(15);
  return NextResponse.json({ missions });
}
