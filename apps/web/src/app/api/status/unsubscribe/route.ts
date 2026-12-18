import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim() || "";
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://www.masdika.id";

  if (!token) {
    return NextResponse.redirect(`${baseUrl}/status?unsubscribed=invalid`);
  }

  try {
    const subscriber = await prisma.statusSubscriber.findUnique({
      where: { unsubscribeToken: token },
    });

    if (subscriber) {
      await prisma.statusSubscriber.delete({
        where: { id: subscriber.id },
      });
    }

    return NextResponse.redirect(`${baseUrl}/status?unsubscribed=1`);
  } catch (error) {
    console.error("[StatusUnsubscribe] Failed:", error);
    return NextResponse.redirect(`${baseUrl}/status?unsubscribed=error`);
  }
}
