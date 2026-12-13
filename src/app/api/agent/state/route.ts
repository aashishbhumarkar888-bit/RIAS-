import { NextResponse } from "next/server";
import { loadAgentState } from "@/lib/agent/streak-store";

export async function GET() {
  const state = await loadAgentState();
  return NextResponse.json(state);
}
