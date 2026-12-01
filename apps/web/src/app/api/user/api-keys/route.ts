import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-middleware";
import { prisma } from "@/lib/prisma";
import { LIVE_VPS_STATUSES } from "@/lib/vps-api";
import crypto from "crypto";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const user = auth.user!;

    const [apiKeys, vpsCount, emailCount] = await Promise.all([
      prisma.apiKey.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.vpsService.count({
        where: {
          userId: user.id,
          status: { in: LIVE_VPS_STATUSES },
        },
      }),
      prisma.emailService.count({
        where: {
          userId: user.id,
          status: { not: 'TERMINATED' },
        },
      }),
    ]);

    return NextResponse.json({ 
      success: true, 
      apiKeys,
      hasVps: vpsCount > 0,
      hasEmail: emailCount > 0,
      balance: user.balance,
      isReseller: user.isReseller
    });
  } catch (error) {
    console.error("API Keys GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (auth.impersonatedBy) {
      return NextResponse.json({ error: "API Key generation is disabled during impersonation" }, { status: 403 });
    }
    const user = auth.user!;

    const body = await req.json();
    const { name, service = "VPS" } = body;
    const normalizedService = typeof service === "string" ? service.trim().toUpperCase() : "VPS";

    if (
      normalizedService !== "VPS" &&
      normalizedService !== "RESELLER" &&
      normalizedService !== "AI" &&
      normalizedService !== "ALL" &&
      normalizedService !== "MCP" &&
      normalizedService !== "EMAIL" &&
      normalizedService !== "WHATSAPP"
    ) {
      return NextResponse.json({ error: "Unsupported API key service type" }, { status: 400 });
    }

    const safeName = typeof name === "string" && name.trim().length > 0
      ? name.trim().slice(0, 64)
      : normalizedService === "MCP"
      ? "Masdika MCP Key"
      : normalizedService === "EMAIL"
      ? "Email & SMTP API Key"
      : normalizedService === "WHATSAPP"
      ? "WhatsApp OTP API Key"
      : normalizedService === "AI"
      ? "AI Management Key"
      : normalizedService === "ALL"
      ? "Account Master Key"
      : "VPS API Key";

    const key = `masdika_${crypto.randomBytes(24).toString('hex')}`;

    const newKey = await prisma.$transaction(async (tx) => {
      // Lock per user to prevent concurrent race-condition bypass of key limits
      if (typeof (tx as any).$executeRaw === "function") {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id + 5000000})`;
      }

      if (normalizedService === "VPS" || normalizedService === "RESELLER") {
        const vpsCount = await tx.vpsService.count({
          where: {
            userId: user.id,
            status: { in: LIVE_VPS_STATUSES },
          },
        });
        if (vpsCount === 0) {
          throw new Error("NO_VPS_ORDERED");
        }
      }

      if (normalizedService === "EMAIL") {
        const emailCount = await tx.emailService.count({
          where: {
            userId: user.id,
            status: { not: "TERMINATED" },
          },
        });
        if (emailCount === 0) {
          throw new Error("NO_EMAIL_ORDERED");
        }
        const existingEmailKeyCount = await tx.apiKey.count({
          where: {
            userId: user.id,
            service: "EMAIL",
          },
        });
        if (existingEmailKeyCount >= 1) {
          throw new Error("EMAIL_KEY_LIMIT_REACHED");
        }
      }

      if (normalizedService === "WHATSAPP") {
        const waCount = await tx.whatsAppService.count({
          where: {
            userId: user.id,
            status: { not: "TERMINATED" },
          },
        });
        if (waCount === 0) {
          throw new Error("NO_WHATSAPP_ORDERED");
        }
        const existingWaKeyCount = await tx.apiKey.count({
          where: {
            userId: user.id,
            service: "WHATSAPP",
          },
        });
        if (existingWaKeyCount >= 1) {
          throw new Error("WHATSAPP_KEY_LIMIT_REACHED");
        }
      }

      if (normalizedService === "MCP") {
        const mcpCount = await tx.apiKey.count({
          where: {
            userId: user.id,
            service: "MCP",
          },
        });
        if (mcpCount >= 1) {
          throw new Error("MCP_KEY_LIMIT_REACHED");
        }
      }

      const existingCount = await tx.apiKey.count({
        where: { userId: user.id }
      });
      if (existingCount >= 5) {
        throw new Error("KEY_LIMIT_REACHED");
      }

      return tx.apiKey.create({
        data: {
          name: safeName,
          key,
          userId: user.id,
          service: normalizedService
        }
      });
    });

    return NextResponse.json({ success: true, apiKey: newKey });
  } catch (error: any) {
    if (error?.message === "EMAIL_KEY_LIMIT_REACHED") {
      return NextResponse.json({
        error: "Only 1 active Email & SMTP API key is allowed per account. Please revoke your existing key to generate a new one."
      }, { status: 400 });
    }
    if (error?.message === "NO_EMAIL_ORDERED") {
      return NextResponse.json({
        error: "You must order at least one Email & SMTP Relay service before generating an Email API key."
      }, { status: 403 });
    }
    if (error?.message === "WHATSAPP_KEY_LIMIT_REACHED") {
      return NextResponse.json({
        error: "Only 1 active WhatsApp OTP API key is allowed per account. Please revoke your existing key to generate a new one."
      }, { status: 400 });
    }
    if (error?.message === "NO_WHATSAPP_ORDERED") {
      return NextResponse.json({
        error: "You must order at least one WhatsApp OTP Gateway service before generating a WhatsApp API key."
      }, { status: 403 });
    }
    if (error?.message === "NO_VPS_ORDERED") {
      return NextResponse.json({
        error: "You must order at least one Cloud VPS instance before generating an API key."
      }, { status: 403 });
    }
    if (error?.message === "MCP_KEY_LIMIT_REACHED") {
      return NextResponse.json({
        error: "Only 1 active MCP API key is allowed per account. Please revoke your existing key to generate a new one."
      }, { status: 400 });
    }
    if (error?.message === "KEY_LIMIT_REACHED") {
      return NextResponse.json({ 
        error: "Maximum limit of 5 API keys reached. Please revoke an existing key before generating a new one." 
      }, { status: 400 });
    }
    console.error("API Keys POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (auth.impersonatedBy) {
      return NextResponse.json({ error: "API Key deletion is disabled during impersonation" }, { status: 403 });
    }
    const user = auth.user!;

    const { id } = await req.json();
    const keyId = Number(id);
    if (!Number.isSafeInteger(keyId) || keyId <= 0) {
      return NextResponse.json({ error: "Valid Key ID required" }, { status: 400 });
    }

    await prisma.apiKey.deleteMany({
      where: {
        id: keyId,
        userId: user.id
      }
    });

    return NextResponse.json({ success: true, message: "API Key deleted successfully" });
  } catch (error) {
    console.error("API Keys DELETE error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
