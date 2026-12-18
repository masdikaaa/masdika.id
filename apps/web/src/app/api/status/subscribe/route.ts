import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendStatusSubscriptionWelcomeEmail } from "@/lib/email";
import { getClientIp } from "@/lib/get-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { encryptDeterministic } from "@/lib/encryption";

const MAX_EMAIL_LENGTH = 254;

export function isBlockedStatusEmailDomain(email: string): boolean {
  const atIdx = email.lastIndexOf("@");
  if (atIdx < 1) return true;
  const domain = email.slice(atIdx + 1).trim().toLowerCase();
  if (!domain || !domain.includes(".")) return true;

  // Block internal Masdika domains and non-routable local domains to prevent mail loops / spoofing
  if (
    domain === "masdika.id" ||
    domain.endsWith(".masdika.id") ||
    domain === "localhost" ||
    domain.endsWith(".local") ||
    domain.endsWith(".internal") ||
    domain.endsWith(".arpa") ||
    domain.endsWith(".example") ||
    domain.endsWith(".invalid") ||
    domain.endsWith(".test")
  ) {
    return true;
  }

  return false;
}

export function isValidStatusSubscribeEmail(email: string): boolean {
  if (!email || email.length > MAX_EMAIL_LENGTH) return false;
  if (/[\r\n\s<>]/.test(email)) return false;

  const atIdx = email.lastIndexOf("@");
  if (atIdx < 1) return false;
  const local = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);

  if (!local || local.length > 64 || local.includes("@")) return false;
  if (!domain || domain.length > 253 || !domain.includes(".")) return false;
  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return false;

  return !isBlockedStatusEmailDomain(email);
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const allowed = await checkRateLimit("STATUS_SUBSCRIBE", ip, 5, 3600);
    if (!allowed) {
      return NextResponse.json(
        { error: "Too many subscription attempts. Please try again later." },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => null);
    const rawEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!rawEmail) {
      return NextResponse.json(
        { error: "Email address is required." },
        { status: 400 }
      );
    }

    if (isBlockedStatusEmailDomain(rawEmail) && rawEmail.includes("@")) {
      return NextResponse.json(
        { error: "Internal or reserved email domains (such as @masdika.id) cannot be subscribed." },
        { status: 400 }
      );
    }

    if (!isValidStatusSubscribeEmail(rawEmail)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    // Block admin emails (both env-configured and DB ADMIN accounts)
    const configuredAdminEmails = [
      process.env.ADMIN_EMAIL,
      process.env.SMTP_FROM,
      process.env.FROM_EMAIL,
    ]
      .filter((v): v is string => Boolean(v))
      .map((v) => v.trim().toLowerCase());

    if (configuredAdminEmails.includes(rawEmail)) {
      return NextResponse.json(
        { error: "Administrative email addresses cannot be subscribed." },
        { status: 400 }
      );
    }

    const adminAccount = await prisma.user
      .findUnique({
        where: { email: encryptDeterministic(rawEmail) },
        select: { role: true },
      })
      .catch(() => null);

    if (adminAccount?.role === "ADMIN") {
      return NextResponse.json(
        { error: "Administrative email addresses cannot be subscribed." },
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
