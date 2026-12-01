import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateEmailApiKey } from "@/lib/email-api";
import { getSmtpRuntimeConfig } from "@/lib/kumo-mail";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await authenticateEmailApiKey(req, { name: "EMAIL_API_LIST", max: 120, windowSec: 60 });
  if (auth.error) return auth.error;
  const user = auth.user!;

  const [services, cfg] = await Promise.all([
    prisma.emailService.findMany({
      where: { userId: user.id, status: { not: "TERMINATED" } },
      include: {
        domains: {
          select: { id: true, domain: true, dnsVerified: true, status: true },
          orderBy: { createdAt: "desc" },
        },
        mailboxes: {
          select: { id: true, email: true, quotaMb: true, isActive: true, isSuspended: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    getSmtpRuntimeConfig(),
  ]);

  return NextResponse.json({
    success: true,
    smtp: {
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      imapHost: cfg.imapHost,
      imapPort: cfg.imapPort,
    },
    data: services,
  });
}
