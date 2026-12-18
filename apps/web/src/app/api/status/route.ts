import { NextRequest, NextResponse } from "next/server";
import { getLiveSystemStatus } from "@/lib/service-status";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
    const snapshot = await getLiveSystemStatus(forceRefresh);
    return NextResponse.json(snapshot, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("[Status API] Failed to compute system status:", error);
    return NextResponse.json(
      { error: "Unable to probe system status" },
      { status: 500 }
    );
  }
}
