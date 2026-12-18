import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendStatusSubscriptionWelcomeEmail } from "@/lib/email";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const rawEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!rawEmail || rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    const existing = await prisma.statusSubscriber.findUnique({
      where: { email: rawEmail },
    });

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://www.masdika.id";

    if (existing) {
      if (existing.isActive) {
        return NextResponse.json({
          success: true,
          alreadySubscribed: true,
          message: "This email is already subscribed to Masdika Service Status alerts.",
        });
      }

      const reactivated = await prisma.statusSubscriber.update({
        where: { id: existing.id },
        data: { isActive: true },
      });

      const unsubscribeUrl = `${baseUrl}/api/status/unsubscribe?token=${encodeURIComponent(reactivated.unsubscribeToken)}`;
      sendStatusSubscriptionWelcomeEmail(reactivated.email, unsubscribeUrl).catch((err) =>
        console.error("[StatusSubscribe] Welcome email failed:", err)
      );

      return NextResponse.json({
        success: true,
        message: "Subscribed! You will receive email alerts on service disruptions and recoveries.",
      });
    }

    const token = crypto.randomBytes(24).toString("hex");
    const created = await prisma.statusSubscriber.create({
      data: {
        email: rawEmail,
        isActive: true,
        unsubscribeToken: token,
      },
    });

    const unsubscribeUrl = `${baseUrl}/api/status/unsubscribe?token=${encodeURIComponent(created.unsubscribeToken)}`;
    sendStatusSubscriptionWelcomeEmail(created.email, unsubscribeUrl).catch((err) =>
      console.error("[StatusSubscribe] Welcome email failed:", err)
    );

    return NextResponse.json({
      success: true,
      message: "Subscribed! You will receive email alerts on service disruptions and recoveries.",
    });
  } catch (error) {
    console.error("[StatusSubscribe] Failed:", error);
    return NextResponse.json(
      { error: "Unable to subscribe right now. Please try again." },
      { status: 500 }
    );
  }
}
