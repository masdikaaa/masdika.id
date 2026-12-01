import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

export function emailApiError(message: string, status: number) {
  return NextResponse.json({ success: false, message, error: message }, { status });
}

function getClientIp(req: NextRequest): string {
  const cfIp = req.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return "unknown";
}

function extractApiKey(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  const bearerMatch = authHeader?.match(/^Bearer\s+(masdika_[A-Za-z0-9]+)$/i);
  if (bearerMatch) return bearerMatch[1];

  const headerKey = req.headers.get("x-api-key")?.trim();
  if (headerKey && /^masdika_[A-Za-z0-9]+$/.test(headerKey)) {
    return headerKey;
  }
  return null;
}

export function parseEmailServiceId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
}

type RateConfig = { name: string; max: number; windowSec: number };

/**
 * Authenticates an Email & SMTP REST API v1 request using `Authorization: Bearer masdika_...`
 * or `x-api-key: masdika_...`. Accepts keys with service `EMAIL` or `ALL`.
 */
export async function authenticateEmailApiKey(req: NextRequest, rate: RateConfig) {
  const token = extractApiKey(req);
  const ip = getClientIp(req);

  if (!token) {
    const allowed = await checkRateLimit("EMAIL_API_BAD_AUTH", ip, 30, 60);
    if (!allowed) {
      return { error: emailApiError("Too many failed authentication attempts. Please try again later.", 429) };
    }
    return {
      error: emailApiError(
        "Missing or invalid API Key. Pass Authorization: Bearer masdika_... or x-api-key header.",
        401
      ),
    };
  }

  const apiKey = await prisma.apiKey.findUnique({
    where: { key: token },
    include: { user: true },
  });

  if (!apiKey) {
    const allowed = await checkRateLimit("EMAIL_API_BAD_AUTH", ip, 30, 60);
    if (!allowed) {
      return { error: emailApiError("Too many failed authentication attempts. Please try again later.", 429) };
    }
    return { error: emailApiError("Invalid API Key", 401) };
  }

  if (apiKey.status !== "ACTIVE") {
    return { error: emailApiError("This API Key has been suspended or revoked", 403) };
  }

  if (apiKey.service !== "EMAIL" && apiKey.service !== "ALL") {
    return { error: emailApiError("This API Key is not authorized for Email & SMTP Relay", 403) };
  }

  if (apiKey.user.isSuspended) {
    return { error: emailApiError("Your account is suspended", 403) };
  }

  const allowed = await checkRateLimit(rate.name, apiKey.userId.toString(), rate.max, rate.windowSec);
  if (!allowed) {
    return { error: emailApiError("Rate limit exceeded. Please try again later.", 429) };
  }

  prisma.apiKey
    .update({
      where: { id: apiKey.id },
      data: { lastUsed: new Date(), usageCount: { increment: 1 } },
    })
    .catch(() => {});

  return { user: apiKey.user, apiKey };
}
