import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import {
  allocateAppPlatformPort,
  releaseReservedAppPlatformPort,
  checkAppPlatformCapacity,
  getAppPlatformClusterConfig,
  triggerAppPlatformBuild,
  trackAppPlatformBuildAsync,
  validateExternalDockerImage,
} from "@/lib/k8s-app-platform";
import { APP_PLATFORM_PLANS, getAppPlatformPlan } from "@/lib/app-platform-plans";
import { assertSufficientCommitmentBalance } from "@/lib/billing-commitment";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-ip";
import { logClientActivity } from "@/lib/activity-log";
import { isServiceEnabled } from "@/lib/service-availability";
import { createServiceOrderInvoice } from "@/lib/payg-invoice";
import { decryptDeterministic, encryptDeterministic } from "@/lib/encryption";
import {
  normalizeVoucherCode,
  redeemVoucherAtomicallyTx,
  resolveStoredServicePricing,
  scheduleFirstMonthPaygVoucherRevertTx,
  VoucherValidationError,
  type RedeemedVoucherResult,
} from "@/lib/vouchers";
import crypto from "crypto";

export async function GET(req: NextRequest) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const user = authResult.user!;

    const apps = await prisma.appPlatformService.findMany({
      where: user.role === "ADMIN" ? { status: { not: "TERMINATED" } } : { userId: user.id, status: { not: "TERMINATED" } },
      orderBy: { createdAt: "desc" },
    });

    const clusterConfig = await getAppPlatformClusterConfig().catch(() => null);
    const baseDomain = clusterConfig?.publicDomain || "app.masdikacloud.my.id";
    const publicIp = clusterConfig?.publicIp || "206.237.98.230";

    const enriched = apps.map((app) => {
      const fullDomain = `${app.subdomain}.${baseDomain}`;
      const plan = getAppPlatformPlan(app.planName);
      const { registryPassword: _regPwd, ...safeApp } = app as any;
      return {
        ...safeApp,
        hasRegistryPassword: Boolean((app as any).registryPassword),
        gitUrl: (app.gitUrl || "").replace(/\/\/[^/@]+@/, "//"),
        fullDomain,
        publicIp,
        httpsUrl: `https://${fullDomain}`,
        nodePortUrl: `http://${publicIp}:${app.port}`,
        plan,
      };
    });

    return NextResponse.json({ success: true, data: enriched });
  } catch (error: any) {
    console.error("[AppPlatform] Error fetching apps:", error);
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }
    const authUser = authResult.user!;

    const enabled = await isServiceEnabled("app_platform_enabled");
    if (!enabled && authUser.role !== "ADMIN") {
      return NextResponse.json(
        { error: "App Platform is currently disabled. Coming soon!" },
        { status: 403 }
      );
    }

    // Rate Limiting (5 requests per 30 seconds)
    const clientIp = getClientIp(req);
    const rateLimitAllowed = await checkRateLimit(
      "APP_PLATFORM_DEPLOY",
      `${authUser.id}:${clientIp}`,
      5,
      30
    );
    if (!rateLimitAllowed) {
      return NextResponse.json(
        { error: "Too many deployment requests. Please wait a moment before trying again." },
        { status: 429 }
      );
    }

    // Fresh User Balance & Suspension Check
    const user = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: { id: true, email: true, name: true, role: true, balance: true, isSuspended: true, suspendReason: true, githubAccessToken: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User account not found" }, { status: 401 });
    }

    if (user.isSuspended) {
      return NextResponse.json(
        { error: user.suspendReason || "Your account is currently suspended. Deployment is disabled." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload format" }, { status: 400 });
    }

    const {
      name,
      gitUrl,
      branch = "main",
      buildType = "DOCKERFILE",
      dockerfilePath = "Dockerfile",
      rootDirectory = "/",
      buildCommand = "",
      startCommand = "",
      preDeployCommand = "",
      dockerImage = "",
      registryUsername = "",
      registryPassword = "",
      envVars = "",
      subdomain: customSubdomain = "",
      planCode = "1C1G",
      billingMode = "PAYG",
      appPort = 3000,
      voucherCode,
    } = body;
    const cleanVoucherCode = normalizeVoucherCode(voucherCode);

    if (billingMode !== undefined && billingMode !== null && typeof billingMode !== "string") {
      return NextResponse.json({ error: "Invalid billing mode. Only PAYG is supported." }, { status: 400 });
    }
    const normalizedBillingMode = typeof billingMode === "string" ? billingMode.trim().toUpperCase() : "PAYG";
    if (normalizedBillingMode !== "PAYG") {
      return NextResponse.json({ error: "Monthly billing is discontinued. Only Pay-As-You-Go (PAYG) hourly billing is supported." }, { status: 400 });
    }

    // Strict Name Validation
    const cleanName = typeof name === "string" ? name.trim() : "";
    if (!cleanName || cleanName.length < 2 || cleanName.length > 50) {
      return NextResponse.json({ error: "App name must be between 2 and 50 characters." }, { status: 400 });
    }

    const cleanPreDeployCmd = typeof preDeployCommand === "string" ? preDeployCommand.trim() : "";
    if (cleanPreDeployCmd.length > 1000) {
      return NextResponse.json({ error: "Pre-deploy command cannot exceed 1000 characters." }, { status: 400 });
    }

    const requestedBuildMode = typeof body.buildMode === "string" ? body.buildMode.trim().toUpperCase() : "DOCKERFILE";
    const isImageDeploy =
      requestedBuildMode === "IMAGE" ||
      String(buildType || "").trim().toUpperCase() === "IMAGE" ||
      Boolean(typeof dockerImage === "string" && dockerImage.trim());

    let cleanGitUrl = typeof gitUrl === "string" ? gitUrl.trim() : "";
    let cleanDockerImage: string | null = null;
    let cleanRegistryUsername: string | null = null;
    let encryptedRegistryPassword: string | null = null;

    if (isImageDeploy) {
      const rawImage = (typeof dockerImage === "string" && dockerImage.trim()) ? dockerImage.trim() : cleanGitUrl;
      const validatedImg = validateExternalDockerImage(rawImage);
      if (!validatedImg.valid || !validatedImg.normalized) {
        return NextResponse.json({ error: validatedImg.error || "Please enter a valid Docker image reference." }, { status: 400 });
      }
      cleanDockerImage = validatedImg.normalized;
      cleanGitUrl = `docker://${cleanDockerImage}`;
      if (typeof registryUsername === "string" && registryUsername.trim()) {
        cleanRegistryUsername = registryUsername.trim();
      }
      if (typeof registryPassword === "string" && registryPassword.trim()) {
        encryptedRegistryPassword = encryptDeterministic(registryPassword.trim());
      }
    } else {
      // Git URL Validation (public git repos: https:// or git://)
      if (!cleanGitUrl || !/^(https?|git):\/\/[^\s$.?#].[^\s]*$/.test(cleanGitUrl)) {
        return NextResponse.json({ error: "Please enter a valid Git repository URL (e.g. https://github.com/username/repository.git)." }, { status: 400 });
      }

      // Automatically inject connected GitHub/GitLab/Bitbucket token if no inline credentials are already present
      if (user.githubAccessToken && !cleanGitUrl.includes("@")) {
        try {
          const decryptedToken = decryptDeterministic(user.githubAccessToken);
          if (decryptedToken.startsWith("gitlab:") && cleanGitUrl.startsWith("https://gitlab.com/")) {
            const glTok = decryptedToken.slice("gitlab:".length);
            cleanGitUrl = cleanGitUrl.replace(
              "https://gitlab.com/",
              `https://oauth2:${encodeURIComponent(glTok)}@gitlab.com/`
            );
          } else if (decryptedToken.startsWith("bitbucket:") && cleanGitUrl.startsWith("https://bitbucket.org/")) {
            const bbTok = decryptedToken.slice("bitbucket:".length);
            cleanGitUrl = cleanGitUrl.replace(
              "https://bitbucket.org/",
              `https://x-token-auth:${encodeURIComponent(bbTok)}@bitbucket.org/`
            );
          } else if (
            !decryptedToken.startsWith("gitlab:") &&
            !decryptedToken.startsWith("bitbucket:") &&
            cleanGitUrl.startsWith("https://github.com/")
          ) {
            cleanGitUrl = cleanGitUrl.replace(
              "https://github.com/",
              `https://x-access-token:${encodeURIComponent(decryptedToken)}@github.com/`
            );
          }
        } catch {}
      }
    }

    const cleanBranch = isImageDeploy ? "registry" : (typeof branch === "string" && branch.trim() ? branch.trim() : "main");
    const allowedBuildTypes = [
      "IMAGE",
      "DOCKERFILE",
      "NODEJS",
      "NEXTJS",
      "NESTJS",
      "LARAVEL",
      "PYTHON",
      "FASTAPI",
      "DJANGO",
      "GOLANG",
      "PHP",
      "RUBY",
      "RAILS",
      "RUST",
      "STATIC",
      "VITE",
      "ASTRO",
      "SVELTE",
      "REMIX",
      "WORDPRESS",
    ];
    if (typeof buildType !== "string" && buildType !== undefined && buildType !== null) {
      return NextResponse.json({ error: "Invalid buildType format." }, { status: 400 });
    }
    const normalizedBuildType = (typeof buildType === "string" ? buildType : "DOCKERFILE").toUpperCase().trim();
    if (!allowedBuildTypes.includes(normalizedBuildType)) {
      return NextResponse.json({ error: `Invalid build type. Allowed: ${allowedBuildTypes.join(", ")}` }, { status: 400 });
    }

    const allowedBuildModes = ["DOCKERFILE", "NIXPACKS", "BUILDPACKS", "DOCKER", "IMAGE"];
    if (body.buildMode !== undefined && body.buildMode !== null && typeof body.buildMode !== "string") {
      return NextResponse.json({ error: "Invalid buildMode format." }, { status: 400 });
    }
    const normalizedBuildMode = typeof body.buildMode === "string" ? body.buildMode.toUpperCase().trim() : "DOCKERFILE";
    if (!allowedBuildModes.includes(normalizedBuildMode)) {
      return NextResponse.json({ error: `Invalid buildMode. Allowed: ${allowedBuildModes.join(", ")}` }, { status: 400 });
    }

    if (typeof planCode !== "string" || !planCode.trim()) {
      return NextResponse.json({ error: "Plan code is required." }, { status: 400 });
    }
    const normalizedPlanCode = planCode.trim().toUpperCase();
    const { findStrictAppPlatformPlan, OFFICIAL_APP_PLATFORM_PLANS } = await import("@/lib/app-platform-plans");

    // Resolve Plan Specs strictly from exact DB plan match or official catalog (never substring match or silent fallback)
    const dbAppPlans = await prisma.plan.findMany({
      where: { service: "APP_PLATFORM", isActive: true },
    });
    const dbPlan = dbAppPlans.find((p) => {
      if (p.name.trim().toUpperCase() === normalizedPlanCode) return true;
      try {
        const parsed = JSON.parse(p.limits || "{}");
        return typeof parsed.planCode === "string" && parsed.planCode.trim().toUpperCase() === normalizedPlanCode;
      } catch {
        return false;
      }
    });

    const catalogPlan = findStrictAppPlatformPlan(normalizedPlanCode);
    if (!dbPlan && !catalogPlan) {
      return NextResponse.json({ error: `Invalid App Platform plan code '${normalizedPlanCode}'.` }, { status: 400 });
    }

    const plan = catalogPlan || OFFICIAL_APP_PLATFORM_PLANS[1];
    let cpuShares = plan.cpuShares;
    let memoryMb = plan.memoryMb;
    let storageGb = plan.storageGb;
    let monthlyPrice = plan.monthlyPrice;
    let hourlyRate = plan.hourlyRate;
    let planName = plan.name;
    let resolvedPlanCode = plan.planCode;

    if (dbPlan) {
      planName = dbPlan.name;
      monthlyPrice = dbPlan.price;
      hourlyRate = dbPlan.hourlyPrice || Math.max(1, Math.ceil(dbPlan.price / 720));
      try {
        const parsed = JSON.parse(dbPlan.limits);
        resolvedPlanCode = parsed.planCode || resolvedPlanCode;
        cpuShares = Number(parsed.cpuShares) || parseFloat(parsed.cpu || "1") || cpuShares;
        memoryMb = Number(parsed.memoryMb) || (parsed.ram?.includes("GB") ? parseFloat(parsed.ram) * 1024 : memoryMb);
        storageGb = Number(parsed.storageGb) || (parsed.storage ? parseInt(parsed.storage, 10) : storageGb);
      } catch {
        // fallback to defaults
      }
    }

    // Cluster Hardware Capacity Pre-Flight Check (8 Core / 16 GB RAM / 96 GB SSD)
    const clusterCapacity = await checkAppPlatformCapacity(cpuShares, memoryMb, storageGb);
    if (!clusterCapacity.available) {
      return NextResponse.json({
        error: clusterCapacity.userMessage || "The App Platform cluster is currently at capacity. Deployments are temporarily paused.",
      }, { status: 400 });
    }

    // Subdomain Sanitization & Generation
    let resolvedSubdomain = "";
    if (customSubdomain && typeof customSubdomain === "string") {
      let sub = customSubdomain.toLowerCase().trim().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
      if (sub.length >= 3 && sub.length <= 32) {
        resolvedSubdomain = sub;
      }
    }
    if (!resolvedSubdomain) {
      resolvedSubdomain = `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16) || "app"}-${crypto.randomBytes(3).toString("hex")}`;
    }

    // Port Allocation (Range 30000..32767)
    const port = await allocateAppPlatformPort();

    // Strict Container Port & Persistent Volume Validation
    let finalAppPort = 3000;
    if (appPort !== undefined && appPort !== null && appPort !== "") {
      const parsedPort = Number(appPort);
      if (!Number.isSafeInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        return NextResponse.json({ error: "Invalid application port (must be integer 1..65535)." }, { status: 400 });
      }
      finalAppPort = parsedPort;
    } else {
      if (["PHP", "LARAVEL", "WORDPRESS", "STATIC", "VITE"].includes(normalizedBuildType)) finalAppPort = 80;
      else if (["GOLANG", "RUST"].includes(normalizedBuildType)) finalAppPort = 8080;
      else if (["FASTAPI", "DJANGO"].includes(normalizedBuildType)) finalAppPort = 8000;
      else if (normalizedBuildType === "ASTRO") finalAppPort = 4321;
    }

    let safePersistentVolumeGb = 0;
    if (body.persistentVolumeGb !== undefined && body.persistentVolumeGb !== null && body.persistentVolumeGb !== "") {
      const parsedPv = Number(body.persistentVolumeGb);
      if (!Number.isSafeInteger(parsedPv) || parsedPv < 0 || parsedPv > 50) {
        return NextResponse.json({ error: "Invalid persistent volume size (must be integer 0..50 GB)." }, { status: 400 });
      }
      safePersistentVolumeGb = parsedPv;
    }

    let appRecord: any;
    let redeemedVoucherId: number | null = null;
    let effectiveUpfrontPaid = 0;
    try {
      const txOutcome = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;

        let redeemedVoucher: RedeemedVoucherResult | null = null;

        if (cleanVoucherCode) {
          redeemedVoucher = await redeemVoucherAtomicallyTx(tx, {
            code: cleanVoucherCode,
            userId: user.id,
            serviceType: "APP_PLATFORM",
            planName: resolvedPlanCode,
            baseMonthlyPrice: monthlyPrice,
            baseHourlyRate: hourlyRate,
          });
        }

        const voucherPricing = resolveStoredServicePricing({
          billingMode: normalizedBillingMode,
          baseMonthlyPrice: monthlyPrice,
          baseHourlyRate: hourlyRate,
          redeemedVoucher,
        });
        const effectiveMonthly = voucherPricing.storedMonthlyPrice;
        const effectiveHourly = voucherPricing.storedHourlyRate;

        const freshUser = await tx.user.findUnique({
          where: { id: user.id },
          select: { id: true, balance: true, isSuspended: true, suspendReason: true },
        });
        if (!freshUser) throw new Error("USER_NOT_FOUND");
        if (freshUser.isSuspended) throw new Error(`ACCOUNT_SUSPENDED:${freshUser.suspendReason || "Your account is suspended."}`);

        // Billing commitment check
        await assertSufficientCommitmentBalance({
          userId: user.id,
          userBalance: freshUser.balance,
          newServiceMonthly: voucherPricing.upfrontMonthlyPrice,
          serviceName: `App Platform (${cleanName} - ${planName})`,
          tx,
        });

        // Ensure subdomain uniqueness across both Cloud Apps and Managed Apps
        let candidate = resolvedSubdomain;
        while (
          (await tx.appPlatformService.findUnique({ where: { subdomain: candidate } })) ||
          (await tx.appService.findUnique({ where: { subdomain: candidate } }))
        ) {
          candidate = `${resolvedSubdomain.slice(0, 20)}-${crypto.randomBytes(2).toString("hex")}`;
        }
        resolvedSubdomain = candidate;

        const webhookSecret = crypto.randomBytes(24).toString("hex");

        const created = await tx.appPlatformService.create({
          data: {
            userId: user.id,
            name: cleanName,
            gitUrl: cleanGitUrl,
            branch: cleanBranch,
            buildType: isImageDeploy ? "IMAGE" : normalizedBuildType,
            dockerfilePath: dockerfilePath || "Dockerfile",
            rootDirectory: rootDirectory || "/",
            buildCommand: isImageDeploy ? null : (buildCommand || null),
            startCommand: startCommand || null,
            preDeployCommand: cleanPreDeployCmd || null,
            dockerImage: cleanDockerImage,
            registryUsername: cleanRegistryUsername,
            registryPassword: encryptedRegistryPassword,
            envVars: envVars || null,
            subdomain: resolvedSubdomain,
            host: "app.masdikacloud.my.id",
            port,
            appPort: finalAppPort,
            planName: resolvedPlanCode,
            cpuShares,
            memoryMb,
            storageGb,
            billingMode: normalizedBillingMode,
            monthlyPrice: effectiveMonthly,
            hourlyRate: effectiveHourly,
            accumulatedCost: 0,
            status: "PROVISIONING",
            lastBuildStatus: "QUEUED",
            webhookSecret,
            autoDeploy: !isImageDeploy,
            deployOnPush: !isImageDeploy,
            buildMode: isImageDeploy ? "IMAGE" : normalizedBuildMode,
            healthCheckPath: typeof body.healthCheckPath === "string" && body.healthCheckPath.trim() ? body.healthCheckPath.trim() : null,
            persistentVolumePath: typeof body.persistentVolumePath === "string" && body.persistentVolumePath.trim() ? body.persistentVolumePath.trim() : null,
            persistentVolumeGb: safePersistentVolumeGb,
            enableBuildCache: body.enableBuildCache !== false,
            prPreviewEnabled: Boolean(body.prPreviewEnabled),
            node: "cloudapps",
            k8sNamespace: "app-platform",
            k8sDeployment: `app-${resolvedSubdomain}`,
            k8sService: `app-${resolvedSubdomain}`,
            k8sIngress: `app-${resolvedSubdomain}`,
          },
        });

        if (voucherPricing.shouldSchedulePaygRevert) {
          await scheduleFirstMonthPaygVoucherRevertTx(tx, {
            serviceModel: "appPlatformService",
            serviceId: created.id,
            normalMonthlyPrice: monthlyPrice,
            normalHourlyRate: hourlyRate,
          });
        }

        // Create unified invoice per AGENTS.md
        await createServiceOrderInvoice(tx, {
          userId: user.id,
          serviceIdField: "appPlatformServiceId",
          serviceId: created.id,
          type: "APP_PLATFORM",
          amount: 0,
          billingMode: normalizedBillingMode,
          serviceName: cleanName,
          extraDetails: {
            gitUrl: cleanGitUrl,
            branch: cleanBranch,
            buildType: normalizedBuildType,
            planName: resolvedPlanCode,
            cpuShares,
            memoryMb,
            storageGb,
            billingMode: normalizedBillingMode,
            ...(redeemedVoucher ? { voucherCode: redeemedVoucher.voucherCode, discountLabel: redeemedVoucher.discountLabel } : {}),
          },
        });

        return {
          created,
          voucherId: redeemedVoucher?.voucherId || null,
          upfrontCharge: 0,
        };
      });

      appRecord = txOutcome.created;
      redeemedVoucherId = txOutcome.voucherId;
      effectiveUpfrontPaid = txOutcome.upfrontCharge;
    } catch (txErr: any) {
      releaseReservedAppPlatformPort(port);
      if (txErr instanceof VoucherValidationError) {
        return NextResponse.json({ error: txErr.message, code: txErr.code }, { status: txErr.status });
      }
      const msg = txErr?.message || "Order transaction failed.";
      if (msg === "USER_NOT_FOUND") return NextResponse.json({ error: "User account not found." }, { status: 401 });
      if (msg.startsWith("ACCOUNT_SUSPENDED:")) return NextResponse.json({ error: msg.slice("ACCOUNT_SUSPENDED:".length) }, { status: 403 });
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    // Trigger Kaniko build in cluster
    try {
      const { jobName, imageTag, deploymentId } = await triggerAppPlatformBuild(appRecord);

      // Asynchronously track build and deploy resources when complete
      trackAppPlatformBuildAsync(appRecord.id, jobName, imageTag, deploymentId).catch((err) => {
        console.error("[AppPlatform] Async build tracking error:", err);
      });
    } catch (buildErr: any) {
      console.error("[AppPlatform] Failed to trigger build job, rolling back:", buildErr);
      releaseReservedAppPlatformPort(port);
      await prisma.$transaction(async (tx) => {
        if (redeemedVoucherId) {
          const { releaseRedeemedVoucherTx } = await import("@/lib/vouchers");
          await releaseRedeemedVoucherTx(tx, user.id, redeemedVoucherId).catch(() => {});
        }
        if (effectiveUpfrontPaid > 0) {
          await tx.user.update({
            where: { id: user.id },
            data: { balance: { increment: effectiveUpfrontPaid } },
          });
        }
        await tx.invoice.deleteMany({
          where: { userId: user.id, type: "APP_PLATFORM", appPlatformServiceId: appRecord.id },
        }).catch(() => {});
        await tx.appPlatformService.delete({ where: { id: appRecord.id } }).catch(() => {});
      }).catch(() => {});
      return NextResponse.json(
        { error: `Failed to trigger build job: ${buildErr?.message || "Cluster error"}` },
        { status: 500 }
      );
    }

    await logClientActivity({
      userId: user.id,
      description: `Deployed App Platform application ${cleanName} (${resolvedSubdomain}) from ${cleanGitUrl}`,
      category: "service",
    }).catch(() => {});

    const baseDomain = "app.masdikacloud.my.id";
    const fullDomain = `${resolvedSubdomain}.${baseDomain}`;

    const { registryPassword: _rawRegPwd, ...safeAppRecord } = appRecord as any;
    return NextResponse.json({
      success: true,
      data: {
        ...safeAppRecord,
        hasRegistryPassword: Boolean(appRecord?.registryPassword),
        gitUrl: (appRecord?.gitUrl || "").replace(/\/\/[^/@]+@/, "//"),
        fullDomain,
        httpsUrl: `https://${fullDomain}`,
        nodePortUrl: `http://206.237.98.230:${port}`,
      },
    });
  } catch (error: any) {
    console.error("[AppPlatform] Unexpected deploy error:", error);
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
  }
}
