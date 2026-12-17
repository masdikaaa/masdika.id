import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { encryptDeterministic, decryptDeterministic } from "@/lib/encryption";
import { checkRateLimit } from "@/lib/rate-limit";
import { ProxmoxClient } from "@/lib/proxmox";
import { Address4 } from "ip-address";
import { getBandwidthOptions, bandwidthHourlyCost, BASE_BANDWIDTH_MBPS } from "@/lib/vps-bandwidth";
import { JobQueueService } from "@/lib/job-queue";
import { getAppById, matchTemplateForApp, sanitizeAppConfig } from "@/lib/vps-apps";
import { assertSufficientCommitmentBalance } from "@/lib/billing-commitment";
import {
  normalizeVoucherCode,
  redeemVoucherAtomicallyTx,
  resolveStoredServicePricing,
  scheduleFirstMonthPaygVoucherRevertTx,
  VoucherValidationError,
  type RedeemedVoucherResult,
} from "@/lib/vouchers";

// Security: Hostname validation regex (RFC 1123)
const HOSTNAME_REGEX = /^[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;

export async function POST(req: NextRequest) {
  try {
    const vpsEnabledSetting = await prisma.setting.findUnique({ where: { key: 'vps_enabled' } });
    if (vpsEnabledSetting && vpsEnabledSetting.value === 'false') {
      return NextResponse.json({ error: "Cloud VPS deployment is currently disabled. Coming soon!" }, { status: 403 });
    }

    let {
      hostname, username, rootPassword, password, sshKey, templateId, billingMode, planId,
      cpuCores, ramGb, diskGb, diskType, backupGb, bandwidthMbps, ipv4Count = 1, ipv6Count = 0, paymentMethodCode,
      useIpv4, useIpv6, isKubernetes, kubernetesVersion, action, kubernetesClusterId, billingCycle = 1, reservedIpId, firewallRules, vpcId, privateIpAddress, targetNode,
      appId, appVersion, appConfig, voucherCode
    } = await req.json();

    if (isKubernetes) {
      return NextResponse.json({ error: "Kubernetes K3s cluster creation is discontinued. Please deploy Managed Database or Managed Applications instead." }, { status: 400 });
    }

    // Support both rootPassword and password for backward compatibility
    const finalPassword = rootPassword || password;

    // Rate Limit: Max 5 orders per 10 minutes per unspoofable client IP
    const ip =
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-real-ip") ||
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown";
    const allowed = await checkRateLimit("VPS_ORDER", ip, 5, 600);
    if (!allowed) {
      return NextResponse.json({ error: "Too many orders. Please try again later." }, { status: 429 });
    }

    const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN'] });
    if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const userId = auth.userId!;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
    if (user.role !== "ADMIN" && user.isSuspended) {
      return NextResponse.json(
        { error: user.suspendReason || "Your account is currently suspended." },
        { status: 403 }
      );
    }

    const targetApp = appId ? getAppById(appId) : undefined;
    if (appId && !targetApp) {
      return NextResponse.json({ error: "Invalid application identifier." }, { status: 400 });
    }

    if (!hostname || typeof hostname !== "string" || !hostname.trim()) {
      return NextResponse.json({ error: "Hostname is required. Please configure Hostname in Section 9." }, { status: 400 });
    }

    if (!finalPassword || typeof finalPassword !== "string" || !finalPassword.trim()) {
      return NextResponse.json({ error: "Root/Admin Password is required. Please set password in Section 9." }, { status: 400 });
    }

    if (!templateId && !targetApp && !isKubernetes) {
      return NextResponse.json({ error: "Operating system template is required." }, { status: 400 });
    }

    // Security: Validate hostname format (prevent injection)
    if (!HOSTNAME_REGEX.test(hostname) || hostname.length > 63) {
      return NextResponse.json({ error: "Invalid hostname. Use only letters, numbers, and hyphens (max 63 chars)." }, { status: 400 });
    }

    // Security: Enforce password length & strength bounds
    if (finalPassword.length < 8 || finalPassword.length > 128) {
      return NextResponse.json({ error: "Password must be between 8 and 128 characters long." }, { status: 400 });
    }
    if (!/[a-zA-Z]/.test(finalPassword) || !/[0-9]/.test(finalPassword)) {
      return NextResponse.json({ error: "Password must contain both letters and numbers." }, { status: 400 });
    }

    if (sshKey !== undefined && sshKey !== null && sshKey !== "") {
      if (typeof sshKey !== "string" || sshKey.length > 4096 || /[\r\n]/.test(sshKey.trim())) {
        return NextResponse.json({ error: "Invalid SSH public key format." }, { status: 400 });
      }
    }

    const validatedNode = typeof targetNode === "string" && targetNode.trim() ? targetNode.trim() : "proxmox";
    if (!/^[a-zA-Z0-9-]+$/.test(validatedNode) || validatedNode.length > 63) {
      return NextResponse.json({ error: "Invalid target region/node identifier." }, { status: 400 });
    }
    targetNode = validatedNode;

    if (kubernetesVersion !== undefined && kubernetesVersion !== null && kubernetesVersion !== "") {
      if (typeof kubernetesVersion !== "string" || !/^[a-zA-Z0-9.+ _-]{1,40}$/.test(kubernetesVersion.trim())) {
        return NextResponse.json({ error: "Invalid Kubernetes version format." }, { status: 400 });
      }
      kubernetesVersion = kubernetesVersion.trim();
    }

    // Server-side strict minimum specs validation to prevent OOM-kills or failed deployments
    if (targetApp && targetApp.minSpecs) {
      if (Number(cpuCores) < targetApp.minSpecs.cpu) {
        return NextResponse.json({
          error: `${targetApp.name} requires at least ${targetApp.minSpecs.cpu} vCPU core(s).`
        }, { status: 400 });
      }
      if (Number(ramGb) < targetApp.minSpecs.ram) {
        return NextResponse.json({
          error: `${targetApp.name} requires at least ${targetApp.minSpecs.ram} GB RAM.`
        }, { status: 400 });
      }
      if (Number(diskGb) < targetApp.minSpecs.disk) {
        return NextResponse.json({
          error: `${targetApp.name} requires at least ${targetApp.minSpecs.disk} GB storage.`
        }, { status: 400 });
      }
    }

    if (useIpv4 !== undefined) ipv4Count = useIpv4 ? 1 : 0;
    if (useIpv6 !== undefined) ipv6Count = useIpv6 ? 1 : 0;

    // Strict integer validation (reject negatives, floats, NaN, Infinity, or out-of-range specs)
    const parsedIpv4Count = ipv4Count === undefined || ipv4Count === null || ipv4Count === "" ? 0 : Number(ipv4Count);
    const parsedIpv6Count = ipv6Count === undefined || ipv6Count === null || ipv6Count === "" ? 0 : Number(ipv6Count);
    if (
      !Number.isSafeInteger(parsedIpv4Count) || parsedIpv4Count < 0 || parsedIpv4Count > 5 ||
      !Number.isSafeInteger(parsedIpv6Count) || parsedIpv6Count < 0 || parsedIpv6Count > 5
    ) {
      return NextResponse.json({ error: "Invalid IP count (must be an integer between 0 and 5)." }, { status: 400 });
    }
    ipv4Count = parsedIpv4Count;
    ipv6Count = parsedIpv6Count;

    let validatedReservedIpId: number | undefined = undefined;
    if (reservedIpId !== undefined && reservedIpId !== null && reservedIpId !== "") {
      const parsedReservedIpId = Number(reservedIpId);
      if (!Number.isSafeInteger(parsedReservedIpId) || parsedReservedIpId <= 0) {
        return NextResponse.json({ error: "Invalid reserved IP identifier." }, { status: 400 });
      }
      const ownedReservedIp = await prisma.reservedIp.findFirst({
        where: { id: parsedReservedIpId, userId, vpsId: null, isAttached: false },
        include: { ipPool: { select: { version: true } } },
      });
      if (!ownedReservedIp) {
        return NextResponse.json({ error: "Selected Reserved IP is unavailable or does not belong to you." }, { status: 400 });
      }
      if (targetApp && ownedReservedIp.ipPool?.version !== 4) {
        return NextResponse.json({ error: "1-Click Applications require a Reserved Public IPv4 address." }, { status: 400 });
      }
      validatedReservedIpId = ownedReservedIp.id;
    }

    // Strict Enforcement: 1-Click Applications require Public IPv4 address
    if (targetApp && !validatedReservedIpId && ipv4Count < 1) {
      return NextResponse.json({ error: "A dedicated Public IPv4 address is strictly required to deploy 1-Click Applications." }, { status: 400 });
    }

    const activeTemplates = await prisma.vpsTemplate.findMany({
      where: { isActive: true },
      orderBy: { id: "asc" }
    });

    let parsedTemplateId: number | undefined = undefined;
    if (templateId !== undefined && templateId !== null && templateId !== "") {
      const n = Number(templateId);
      if (!Number.isSafeInteger(n) || n <= 0) {
        return NextResponse.json({ error: "Invalid OS template identifier." }, { status: 400 });
      }
      parsedTemplateId = n;
    }
    let template = parsedTemplateId ? activeTemplates.find(t => t.id === parsedTemplateId) || null : null;

    // Enforce base OS template for 1-Click Applications based on target app requirements
    if (targetApp) {
      const matchedName = matchTemplateForApp(targetApp, activeTemplates);
      const matchedTpl = matchedName ? activeTemplates.find(t => t.name === matchedName) : null;
      if (matchedTpl) {
        template = matchedTpl;
        templateId = matchedTpl.id;
      }
    }

    // Enforce Debian-13 template for Kubernetes
    if (isKubernetes && !targetApp) {
      const debian13 = activeTemplates.find(t => t.name.toLowerCase().includes("debian-13")) ||
        activeTemplates.find(t => t.name.toLowerCase().includes("debian"));
      if (debian13) {
        template = debian13;
        templateId = debian13.id;
      }
    }

    if (!template) return NextResponse.json({ error: "Template not found" }, { status: 404 });

    let amount = 0;
    const serverConfig = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
    if (!serverConfig) return NextResponse.json({ error: "No active Proxmox server configured" }, { status: 500 });

    const normalizedDiskType = diskType === undefined || diskType === null || diskType === ""
      ? "HDD"
      : String(diskType).trim().toUpperCase();
    if (normalizedDiskType !== "HDD" && normalizedDiskType !== "SSD") {
      return NextResponse.json({ error: "Invalid diskType. Allowed values: HDD, SSD." }, { status: 400 });
    }
    diskType = normalizedDiskType;

    const defaultBridge = serverConfig.networkBridge || "vmbr0";
    if (diskType === "HDD" && serverConfig.mainDiskStorageEnabled === false) {
      return NextResponse.json({ error: "HDD storage is currently disabled by administrator." }, { status: 503 });
    }
    if (diskType === "SSD" && serverConfig.mainDiskStorageSsdEnabled === false) {
      return NextResponse.json({ error: "SSD storage is currently disabled by administrator." }, { status: 503 });
    }
    const defaultStorage = diskType === "SSD" && serverConfig.mainDiskStorageSsd ? serverConfig.mainDiskStorageSsd : serverConfig.mainDiskStorage;

    if (!defaultStorage) {
      return NextResponse.json({ error: `VPS storage (${diskType}) is not configured by the administrator.` }, { status: 400 });
    }

    const pricingItems = await prisma.vpsPricing.findMany();
    const pricing: Record<string, number> = {};
    pricingItems.forEach(item => {
      pricing[item.key] = item.pricePerHour;
    });

    const parsedBackup = backupGb === undefined || backupGb === null || backupGb === "" ? 0 : Number(backupGb);
    if (!Number.isSafeInteger(parsedBackup) || parsedBackup < 0 || parsedBackup > 500) {
      return NextResponse.json({ error: "Invalid backup size (must be an integer between 0 and 500 GB)." }, { status: 400 });
    }
    const safeBackup = parsedBackup;
    if (safeBackup > 0 && (!serverConfig.backupStorage || serverConfig.backupStorageEnabled === false)) {
      return NextResponse.json({ error: "Backup storage is currently disabled by administrator." }, { status: 503 });
    }
    if (safeBackup > 0 && (!Number.isSafeInteger(pricing.backup) || pricing.backup <= 0)) {
      return NextResponse.json({ error: "Backup storage pricing is not configured." }, { status: 503 });
    }
    if (ipv4Count > 0 && (!Number.isSafeInteger(pricing.ipv4) || pricing.ipv4 <= 0)) {
      return NextResponse.json({ error: "Public IPv4 pricing is not configured." }, { status: 503 });
    }
    if (ipv6Count > 0 && (!Number.isSafeInteger(pricing.ipv6) || pricing.ipv6 <= 0)) {
      return NextResponse.json({ error: "Public IPv6 pricing is not configured." }, { status: 503 });
    }
    const backupCost = safeBackup * (pricing.backup || 0);
    const ipCost = (ipv4Count > 0 ? ipv4Count * (pricing.ipv4 || 0) : 0)
      + (ipv6Count > 0 ? ipv6Count * (pricing.ipv6 || 0) : 0);

    // Security: bandwidth must be one of the admin-approved tiers (blocks values like 149 Mbps for free)
    const allowedBandwidth = await getBandwidthOptions();
    const requestedBandwidth = bandwidthMbps === undefined || bandwidthMbps === null || bandwidthMbps === ""
      ? BASE_BANDWIDTH_MBPS
      : Number(bandwidthMbps);
    if (!Number.isInteger(requestedBandwidth) || !allowedBandwidth.includes(requestedBandwidth)) {
      return NextResponse.json({ error: `Invalid bandwidth tier. Allowed: ${allowedBandwidth.join(", ")} Mbps` }, { status: 400 });
    }
    const safeBandwidth = requestedBandwidth;
    const bandwidthCost = bandwidthHourlyCost(safeBandwidth, pricing);

    // Build strictly sanitized app configuration for 1-Click Applications
    let cleanAppConfig: Record<string, any> | null = null;
    if (targetApp) {
      cleanAppConfig = sanitizeAppConfig(targetApp, appConfig, {
        email: user.email,
        password: finalPassword,
        vpsUsername: username
      });
    }

    let vpsData: any = {
      userId,
      hostname,
      username: template.name.toLowerCase().includes("windows") ? "Administrator" : (username || "root"),
      osTemplate: template.name,
      rootPassword: encryptDeterministic(finalPassword),
      sshKey: sshKey ? sshKey.trim() : null,
      status: "PENDING_PAYMENT",
      node: targetNode || "proxmox", // dynamically selected node or default
      networkBridge: defaultBridge,
      storageId: defaultStorage,
      diskType: diskType || "HDD",
      backupGb: safeBackup,
      bandwidthMbps: safeBandwidth,
      vpcId: vpcId ? Number(vpcId) : undefined,
      vpcIp: privateIpAddress ? privateIpAddress.trim() : null,
      appName: targetApp ? targetApp.name : null,
      appVersion: targetApp ? (appVersion || targetApp.appVersion) : null,
      appStatus: targetApp ? "INSTALLING" : "NONE",
      appCredentials: cleanAppConfig ? JSON.stringify(cleanAppConfig) : null
    };

    // Security: Validate VPC ownership to prevent IDOR (attaching VPS to another user's VPC)
    // Enforce VPC as mandatory
    const parsedVpcId = Number(vpcId);
    if (!vpcId || !Number.isSafeInteger(parsedVpcId) || parsedVpcId <= 0) {
      return NextResponse.json({ error: "Virtual Private Cloud (VPC) is mandatory for deployment. Please select or create a VPC." }, { status: 400 });
    }
    vpcId = parsedVpcId;
    vpsData.vpcId = parsedVpcId;

    // Enforce Public IPv4 as mandatory for K3s deployments (except worker nodes)
    if (isKubernetes && action !== "add_node" && !validatedReservedIpId && ipv4Count < 1) {
      return NextResponse.json({ error: "A Public IPv4 address is strictly required for Kubernetes Master Nodes." }, { status: 400 });
    }

    if (parsedVpcId) {
      const vpc = await prisma.vpcNetwork.findUnique({
        where: { id: parsedVpcId },
        include: {
          vpsServices: {
            where: { status: { notIn: ["TERMINATED", "TERMINATING"] } },
            select: { vpcIp: true }
          }
        }
      });
      if (!vpc) {
        return NextResponse.json({ error: "VPC not found" }, { status: 404 });
      }
      if (vpc.userId !== userId) {
        return NextResponse.json({ error: "Unauthorized: VPC does not belong to you" }, { status: 403 });
      }

      if (privateIpAddress) {
        const ip = privateIpAddress.trim();

        try {
          const requestedIp = new Address4(ip);
          const vpcSubnet = new Address4(vpc.cidr);

          if (!requestedIp.isInSubnet(vpcSubnet)) {
            return NextResponse.json({ error: `The requested IP address (${ip}) is outside the VPC network bounds (${vpc.cidr}).` }, { status: 400 });
          }
        } catch (e) {
          return NextResponse.json({ error: "Invalid private IP address format." }, { status: 400 });
        }

        if (ip === vpc.gateway) {
          return NextResponse.json({ error: "IP address is reserved for the VPC Gateway." }, { status: 400 });
        }
        const isIpUsed = vpc.vpsServices?.some(v => v.vpcIp === ip);
        if (isIpUsed) {
          return NextResponse.json({ error: "IP address is already in use by another VM in this VPC." }, { status: 400 });
        }
      }
    }


    // Security: Validate resource limits strictly to prevent negative/float/overflow tampering
    const parsedCpu = Number(cpuCores);
    const parsedRam = Number(ramGb);
    const parsedDisk = Number(diskGb);
    if (!Number.isSafeInteger(parsedCpu) || parsedCpu < 1 || parsedCpu > 32) {
      return NextResponse.json({ error: "Invalid CPU cores (must be an integer between 1 and 32)." }, { status: 400 });
    }
    if (!Number.isSafeInteger(parsedRam) || parsedRam < 1 || parsedRam > 128) {
      return NextResponse.json({ error: "Invalid RAM size (must be an integer between 1 and 128 GB)." }, { status: 400 });
    }
    if (!Number.isSafeInteger(parsedDisk) || parsedDisk < 10 || parsedDisk > 2000) {
      return NextResponse.json({ error: "Invalid disk size (must be an integer between 10 and 2000 GB)." }, { status: 400 });
    }
    const safeCpu = parsedCpu;
    const safeRam = parsedRam;
    const safeDisk = parsedDisk;
    // safeBackup is already defined and validated earlier

    // Strictly enforce minimum system requirements for 1-Click Applications to avoid OOM kills and install failures
    if (targetApp?.minSpecs) {
      if (safeCpu < targetApp.minSpecs.cpu || safeRam < targetApp.minSpecs.ram || safeDisk < targetApp.minSpecs.disk) {
        return NextResponse.json({
          error: `Application ${targetApp.name} strictly requires at least ${targetApp.minSpecs.cpu} vCPU, ${targetApp.minSpecs.ram} GB RAM, and ${targetApp.minSpecs.disk} GB Disk to operate reliably without OOM crashes.`
        }, { status: 400 });
      }
    }

    // --- Node Capacity & Allowlist Check ---
    try {
      const proxmox = new ProxmoxClient(serverConfig.host, serverConfig.tokenId, decryptDeterministic(serverConfig.tokenSecret));
      const activeNode = targetNode || "proxmox";

      const clusterNodes = await proxmox.getNodes();
      if (Array.isArray(clusterNodes) && clusterNodes.length > 0 && !clusterNodes.some((n: any) => n.node === activeNode)) {
        return NextResponse.json({ error: "Selected region/node does not exist in cluster." }, { status: 400 });
      }

      const nodeStatus = await proxmox.getNodeStatus(activeNode);
      if (nodeStatus && nodeStatus.memory && nodeStatus.cpuinfo) {
        const totalRam = nodeStatus.memory.total;
        const usedRam = nodeStatus.memory.used;
        const requestedRamBytes = safeRam * 1024 * 1024 * 1024;

        if ((usedRam + requestedRamBytes) / totalRam > 0.95) {
          return NextResponse.json({ error: "The target region is currently at maximum memory capacity. Please try again later." }, { status: 503 });
        }

        // For CPU we can just check if cpu usage is very high (e.g., > 95%)
        if (nodeStatus.cpu > 0.95) {
          return NextResponse.json({ error: "The target region is currently experiencing high CPU load. Please try again later." }, { status: 503 });
        }
      }

      const storages = await proxmox.getStorages(activeNode);
      const targetStorageData = storages.find((s: any) => s.storage === defaultStorage);
      if (targetStorageData && targetStorageData.total) {
        const requestedDiskBytes = safeDisk * 1024 * 1024 * 1024;
        if ((targetStorageData.used + requestedDiskBytes) / targetStorageData.total > 0.95) {
          return NextResponse.json({ error: "The target region is currently out of disk storage capacity. Please try again later." }, { status: 503 });
        }
      }
    } catch (err) {
      console.error("Failed to check node capacity:", err);
      // We log the error but don't strictly block if API fails occasionally, 
      // or we can choose to block:
      // return NextResponse.json({ error: "Failed to verify region capacity. Please try again." }, { status: 500 });
    }
    // --- End Node Capacity Check ---

    const currentDiskPrice = diskType === "SSD" ? (pricing.diskSsd || pricing.disk || 0) : (pricing.disk || 0);
    if (!Number.isSafeInteger(pricing.vcpu) || pricing.vcpu <= 0 || !Number.isSafeInteger(pricing.ram) || pricing.ram <= 0 || !Number.isSafeInteger(currentDiskPrice) || currentDiskPrice <= 0) {
      return NextResponse.json({ error: "VPS compute/storage pricing is not configured by the administrator." }, { status: 503 });
    }
    const diskCost = safeDisk * currentDiskPrice;

    // Continuous Resource Billing: All physical hypervisor resources (CPU, RAM, Disk, Backup, IPs, Bandwidth) remain dedicated and billed even when STOPPED.
    const cpuCost = safeCpu * (pricing.vcpu || 0);
    const ramCost = safeRam * (pricing.ram || 0);
    const hourlyRate = diskCost + backupCost + ipCost + bandwidthCost + cpuCost + ramCost;
    const stoppedRate = hourlyRate;

    // Security: Enforce accumulated active services commitment + 1 month new VPS estimation atomically inside transaction
    const newVpsMonthly = Math.round(hourlyRate * 730);
    let requiredBalance = newVpsMonthly;
    const cleanVoucherCode = normalizeVoucherCode(voucherCode);

    vpsData.cpuCores = safeCpu;
    vpsData.ramGb = safeRam;
    vpsData.diskGb = safeDisk;
    vpsData.backupGb = safeBackup; // Save the backup capacity to the VPS service model
    vpsData.hourlyRate = hourlyRate;
    vpsData.stoppedRate = stoppedRate;
    vpsData.accumulatedCost = hourlyRate; // First hour is charged upfront

    // Set billing cycle to exactly 1 month from now
    const expiresAt = new Date();
    expiresAt.setMonth(expiresAt.getMonth() + 1);
    vpsData.expiresAt = expiresAt;
    vpsData.status = "PENDING"; // Instantly start provisioning since no upfront payment is needed

    // Pre-validate existing cluster ownership before opening the billing transaction
    if (isKubernetes && action === "add_node" && kubernetesClusterId) {
      const cluster = await prisma.kubernetesCluster.findFirst({
        where: { id: Number(kubernetesClusterId), userId }
      });
      if (!cluster) {
        return NextResponse.json({ error: "Kubernetes cluster not found or access denied" }, { status: 404 });
      }
      if (cluster.status !== "RUNNING") {
        return NextResponse.json({ error: "Cannot add nodes while the cluster is not in RUNNING state. Please wait for the master node to finish provisioning." }, { status: 400 });
      }
    }

    let vpsService: any;
    let k3sClusterId: number | undefined = undefined;
    let finalHourlyRate = hourlyRate;
    try {
      const txResult = await prisma.$transaction(async (tx) => {
        // Serialize concurrent VPS orders per user so commitment checks cannot race
        await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;

        let redeemedVoucher: RedeemedVoucherResult | null = null;

        if (cleanVoucherCode) {
          redeemedVoucher = await redeemVoucherAtomicallyTx(tx, {
            code: cleanVoucherCode,
            userId,
            serviceType: "CLOUD_VPS",
            planName: null,
            baseMonthlyPrice: newVpsMonthly,
            baseHourlyRate: hourlyRate,
          });
        }

        const voucherPricing = resolveStoredServicePricing({
          billingMode: "PAYG",
          baseMonthlyPrice: newVpsMonthly,
          baseHourlyRate: hourlyRate,
          redeemedVoucher,
        });
        const effectiveMonthly = voucherPricing.upfrontMonthlyPrice;
        const effectiveHourly = voucherPricing.storedHourlyRate;

        vpsData.hourlyRate = effectiveHourly;
        vpsData.stoppedRate = effectiveHourly;
        vpsData.accumulatedCost = effectiveHourly;

        const freshUser = await tx.user.findUnique({
          where: { id: userId },
          select: { balance: true, isSuspended: true }
        });
        if (!freshUser || (user.role !== "ADMIN" && freshUser.isSuspended)) {
          throw new Error("USER_SUSPENDED");
        }

        const commitmentCheck = await assertSufficientCommitmentBalance({
          userId,
          userBalance: freshUser?.balance || 0,
          newServiceMonthly: effectiveMonthly,
          serviceName: `Cloud VPS (${hostname})`,
          tx,
        });
        requiredBalance = commitmentCheck.requiredBalance;

        let txClusterId: number | undefined = undefined;
        if (isKubernetes) {
          if (action === "add_node" && kubernetesClusterId) {
            txClusterId = Number(kubernetesClusterId);
            vpsData.kubernetesClusterId = txClusterId;
            vpsData.kubernetesRole = "WORKER";
          } else {
            const k3s = await tx.kubernetesCluster.create({
              data: {
                name: hostname,
                userId,
                version: kubernetesVersion || "v1.31",
                status: "PENDING"
              }
            });
            txClusterId = k3s.id;
            vpsData.kubernetesClusterId = txClusterId;
            vpsData.kubernetesRole = "MASTER"; // First node is master
          }
        }

        const createdVps = await tx.vpsService.create({
          data: vpsData
        });

        if (voucherPricing.shouldSchedulePaygRevert) {
          await scheduleFirstMonthPaygVoucherRevertTx(tx, {
            serviceModel: "vpsService",
            serviceId: createdVps.id,
            normalMonthlyPrice: newVpsMonthly,
            normalHourlyRate: hourlyRate,
          });
        }

        // SECURITY: Enforce full 730h minimum balance requirement atomically inside transaction
        const updateResult = await tx.user.updateMany({
          where: { id: userId, ...(user.role !== "ADMIN" ? { isSuspended: false } : {}), balance: { gte: requiredBalance } },
          data: {
            ...(effectiveHourly > 0 ? { balance: { decrement: effectiveHourly } } : {})
          }
        });

        if (updateResult.count === 0) {
          throw new Error("INSUFFICIENT_BALANCE");
        }

        const invoiceNumber = `INV-PAYG-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        // Create the running invoice — this single invoice will be updated every hour by the cron
        await tx.invoice.create({
          data: {
            invoiceNumber,
            userId,
            vpsServiceId: createdVps.id,
            amount: effectiveHourly,
            status: "PAID",
            merchantOrderId: invoiceNumber,
            type: "VPS",
            paymentMethod: "Account Balance",
            paidAt: new Date(),
            reference: "PAYG_RUNNING",
            ...(redeemedVoucher
              ? {
                details: JSON.stringify({
                  vpsServiceId: createdVps.id,
                  hostname,
                  voucherCode: redeemedVoucher.voucherCode,
                  discountType: redeemedVoucher.discountType,
                  discountLabel: redeemedVoucher.discountLabel,
                  originalHourlyRate: hourlyRate,
                  discountedHourlyRate: effectiveHourly,
                  originalMonthlyPrice: newVpsMonthly,
                  discountedMonthlyPrice: effectiveMonthly,
                }),
              }
              : {}),
          }
        });

        return { vpsService: createdVps, k3sClusterId: txClusterId, effectiveHourly };
      });
      vpsService = txResult.vpsService;
      k3sClusterId = txResult.k3sClusterId;
      finalHourlyRate = txResult.effectiveHourly;
    } catch (txError: any) {
      if (txError instanceof VoucherValidationError) {
        return NextResponse.json({ error: txError.message, code: txError.code }, { status: txError.status });
      }
      if (txError?.message === "USER_SUSPENDED") {
        return NextResponse.json({ error: "Your account is currently suspended." }, { status: 403 });
      }
      if (txError?.message?.startsWith("Insufficient account balance")) {
        return NextResponse.json({ error: txError.message }, { status: 400 });
      }
      if (txError.message === "INSUFFICIENT_BALANCE") {
        return NextResponse.json(
          { error: `A minimum balance of Rp ${requiredBalance.toLocaleString("id-ID")} (1 month estimation) is required.` },
          { status: 400 }
        );
      }
      throw txError;
    }

    // Trigger the provisioning via Job Queue (guaranteed persisted before HTTP response)
    await JobQueueService.enqueue('PROVISION_VPS', {
      vpsId: vpsService.id,
      options: { ipv4Count, ipv6Count, reservedIpId: validatedReservedIpId, firewallRules, vpcId },
      userId,
      hourlyRate: finalHourlyRate,
      k3sClusterId,
      action
    });

    return NextResponse.json({ success: true, vpsId: vpsService.id, k3sClusterId });


  } catch (error) {
    console.error("VPS Order Error:", error);
    return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
  }
}
