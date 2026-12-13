import { NextResponse } from "next/server";
import { listRecentRoasts } from "@/lib/storage";

export async function GET() {
  const roasts = await listRecentRoasts(12);
  return NextResponse.json({ roasts });
}
