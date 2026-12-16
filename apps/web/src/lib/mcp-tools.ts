import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { decryptDeterministic, encryptDeterministic } from "@/lib/encryption";
import { validateFileUploadSecurity } from "@/lib/upload-security";

const MCP_CDN_ALLOWED_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "webp", "gif",
  "pdf", "txt", "csv", "json", "md",
  "mp4", "webm", "mp3", "wav", "zip",
]);
import { formatRupiah } from "@/lib/billing";
import { createDuitkuTransaction } from "@/lib/duitku";
import { buildPaymentReturnUrl, resolveCanonicalBaseUrl } from "@/lib/request-origin";
import { getActiveProxmoxClient, LIVE_VPS_STATUSES } from "@/lib/vps-api";
import {
  deployDatabase,
  buildConnectionDetails,
  allocateAvailablePort,
  startDatabase,
  stopDatabase,
  restartDatabase,
  deleteDatabase,
} from "@/lib/k8s-database";
import {
  deployAppService,
  allocateAppPort,
  startAppService,
  stopAppService,
  restartAppService,
  deleteAppService,
  getAppK8sClients,
} from "@/lib/k8s-app";
import { JobQueueService } from "@/lib/job-queue";
import { generateAiGatewayKey } from "@/lib/ai-gateway";
import { createServiceOrderInvoice, upsertPaygRunningInvoice } from "@/lib/payg-invoice";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  DEFAULT_SHARED_MAIL_DOMAIN,
  deleteMailboxOnNode,
  getSmtpRuntimeConfig,
  provisionMailboxOnNode,
  sendMailViaNode,
} from "@/lib/kumo-mail";
import { findStrictDynamicWaPlan, getDynamicWaPlanByIdOrName, getDynamicWaPlans } from "@/lib/wa-plans-server";
import {
  buildBrandedOtpText,
  checkWaNumberOnNode,
  connectWaSessionOnNode,
  deleteWaSessionOnNode,
  getWaDailyUsedCount,
  getWaGatewayRuntimeConfig,
  getWaGroupsOnNode,
  getWaSessionStatusOnNode,
  logoutWaSessionOnNode,
  reserveWaDailyQuota,
  resumeWaSessionOnNode,
  sendWaBulkOnNode,
  sendWaMessageOnNode,
  updateWaWebhookOnNode,
} from "@/lib/wa-gateway";
import { assertSufficientCommitmentBalance, getUserServicesCommitment } from "@/lib/billing-commitment";
import { sendAdminNewOrderEmail, sendCustomerPaymentSuccessEmail } from "@/lib/email";
import { validateClusterOrStorageEndpoint } from "@/lib/ssrf";
import { deleteWhatsAppBannerFromRustFS, readWhatsAppBannerFromRustFS, uploadWhatsAppBannerToRustFS } from "@/lib/rustfs";

import { McpToolDefinition, MASDIKA_MCP_TOOLS } from "./mcp-schema";
export type { McpToolDefinition };
export { MASDIKA_MCP_TOOLS };

export async function executeMcpTool(
  toolName: string,
  args: Record<string, any>,
  user: any
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  try {
    switch (toolName) {
      // ══════════════════════════════════════════════════════
      // 1. BILLING & ACCOUNT
      // ══════════════════════════════════════════════════════
      case "masdika_get_account": {
        const [vpsCount, dbCount, appCount, cdnCount, emailCount, waCount] = await Promise.all([
          prisma.vpsService.count({ where: { userId: user.id, status: { in: LIVE_VPS_STATUSES } } }),
          prisma.databaseService.count({ where: { userId: user.id, status: { in: ["RUNNING", "ACTIVE", "PROVISIONING"] } } }),
          prisma.appService.count({ where: { userId: user.id, status: { in: ["RUNNING", "ACTIVE", "PROVISIONING"] } } }),
          prisma.secureMedia.count({ where: { userId: user.id } }),
          prisma.emailService.count({ where: { userId: user.id, status: { in: ["RUNNING", "ACTIVE", "PROVISIONING"] } } }),
          prisma.whatsAppService?.count
            ? prisma.whatsAppService.count({ where: { userId: user.id, status: { in: ["RUNNING", "ACTIVE", "PROVISIONING"] } } })
            : Promise.resolve(0),
        ]);

        const rawName = user.name || "";
        const decryptedName = decryptDeterministic(rawName) || rawName || "Customer";
        const rawEmail = user.email || "";
        const decryptedEmail = decryptDeterministic(rawEmail) || rawEmail || "user@masdika.id";

        const summary = {
          name: decryptedName,
          email: decryptedEmail,
          walletBalance: formatRupiah(user.balance || 0),
          walletBalanceRaw: user.balance || 0,
          aiBalance: formatRupiah(user.aiBalance || 0),
          services: {
            activeVps: vpsCount,
            activeDatabases: dbCount,
            activeApps: appCount,
            storedCdnFiles: cdnCount,
            activeEmailServices: emailCount,
            activeWhatsAppServices: waCount,
          },
        };

        return {
          content: [
            {
              type: "text",
              text: `### Masdika Cloud Account Profile\n- **Name:** ${summary.name}\n- **Email:** ${summary.email}\n- **Wallet Balance:** ${summary.walletBalance}\n- **AI Gateway Balance:** ${summary.aiBalance}\n- **Active Services:**\n  - Cloud VPS: **${summary.services.activeVps}**\n  - Managed Databases: **${summary.services.activeDatabases}**\n  - Managed Applications: **${summary.services.activeApps}**\n  - Email & SMTP Relay: **${summary.services.activeEmailServices}**\n  - WhatsApp OTP Gateway: **${summary.services.activeWhatsAppServices}**\n  - CDN Files: **${summary.services.storedCdnFiles}**`,
            },
          ],
        };
      }

      case "masdika_create_topup": {
        const amount = Number(args.amount);
        if (!amount || isNaN(amount) || amount < 10000) {
          return {
            content: [{ type: "text", text: "Error: Top-up amount must be at least Rp 10,000." }],
            isError: true,
          };
        }

        const paymentMethod = String(args.paymentMethod || "QRIS").toUpperCase();
        const merchantOrderId = `TOPUP-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        const baseUrl = resolveCanonicalBaseUrl();

        const transaction = await createDuitkuTransaction({
          paymentAmount: amount,
          merchantOrderId,
          productDetails: "Masdika Wallet Top-up (MCP Agent)",
          email: user.email || "user@masdika.id",
          phoneNumber: "08123456789",
          customerVaName: user.name || "Customer",
          callbackUrl: `${baseUrl}/api/payment/callback`,
          returnUrl: buildPaymentReturnUrl(baseUrl, "/dashboard/billing"),
          paymentMethod,
          itemDetails: [
            {
              name: "Wallet Top-up",
              price: amount,
              quantity: 1,
            },
          ],
        });

        await prisma.invoice.create({
          data: {
            userId: user.id,
            invoiceNumber: merchantOrderId,
            merchantOrderId,
            amount,
            subtotal: amount,
            status: "PENDING",
            paymentMethod,
            type: "TOP_UP",
            paymentUrl: transaction.paymentUrl,
            vaNumber: transaction.vaNumber,
            qrString: transaction.qrString,
            reference: transaction.reference,
          },
        });

        let paymentInfo = `### Top-up Invoice Created: **${merchantOrderId}**\n- **Amount:** ${formatRupiah(amount)}\n- **Payment Method:** ${paymentMethod}\n- **Status:** PENDING PAYMENT`;

        if (transaction.paymentUrl) {
          paymentInfo += `\n- **Payment Link:** [Click to Pay](${transaction.paymentUrl})`;
        }

        if (transaction.vaNumber) {
          paymentInfo += `\n- **Virtual Account Number:** \`${transaction.vaNumber}\`\n*(Please transfer within 24 hours)*`;
        }

        if (transaction.qrString) {
          paymentInfo += `\n- **QRIS String:** \`${transaction.qrString}\`\n*(Scan with any Indonesian banking or e-wallet app)*`;
        }

        return {
          content: [{ type: "text", text: paymentInfo }],
        };
      }

      case "masdika_check_invoice": {
        const invNum = String(args.invoiceNumber || "").trim();
        if (!invNum) {
          return { content: [{ type: "text", text: "Error: invoiceNumber is required." }], isError: true };
        }

        const invoice = await prisma.invoice.findFirst({
          where: {
            invoiceNumber: invNum,
            userId: user.id,
          },
        });

        if (!invoice) {
          return {
            content: [{ type: "text", text: `Invoice '${invNum}' not found for your account.` }],
            isError: true,
          };
        }

        return {
          content: [
            {
              type: "text",
              text: `### Invoice Status: ${invoice.invoiceNumber}\n- **Status:** **${invoice.status}**\n- **Total Amount:** ${formatRupiah(invoice.amount)}\n- **Payment Method:** ${invoice.paymentMethod || "Account Balance"}\n- **Type:** ${invoice.type}\n- **Created At:** ${invoice.createdAt.toISOString()}${invoice.paidAt ? `\n- **Paid At:** ${invoice.paidAt.toISOString()}` : ""}${invoice.status === "PENDING" && invoice.paymentUrl ? `\n- **Payment Link:** ${invoice.paymentUrl}` : ""}${invoice.vaNumber ? `\n- **VA Number:** ${invoice.vaNumber}` : ""}`,
            },
          ],
        };
      }

      case "masdika_list_invoices": {
        const limit = Math.min(Number(args.limit || 10), 50);
        const statusFilter = args.status && args.status !== "ALL" ? String(args.status).toUpperCase() : undefined;

        const invoices = await prisma.invoice.findMany({
          where: {
            userId: user.id,
            ...(statusFilter ? { status: statusFilter } : {}),
          },
          orderBy: { createdAt: "desc" },
          take: limit,
        });

        if (invoices.length === 0) {
          return {
            content: [{ type: "text", text: "No invoices found for your account." }],
          };
        }

        const lines = invoices.map(
          (inv) =>
            `- **${inv.invoiceNumber}** | **${inv.status}** | ${formatRupiah(inv.amount)} | ${inv.paymentMethod || "Balance"} | ${new Date(inv.createdAt).toISOString().split("T")[0]}`
        );

        return {
          content: [
            {
              type: "text",
              text: `### Recent Invoices (${invoices.length}):\n${lines.join("\n")}`,
            },
          ],
        };
      }

      case "masdika_check_voucher": {
        const code = String(args.code || "").trim().toUpperCase();
        if (!code) {
          return { content: [{ type: "text", text: "Voucher code is required." }], isError: true };
        }

        const voucher = await prisma.voucher.findUnique({
          where: { code },
        });

        if (!voucher) {
          return { content: [{ type: "text", text: `Voucher code '${code}' is invalid or does not exist.` }], isError: true };
        }

        if (!voucher.isActive) {
          return { content: [{ type: "text", text: `Voucher '${code}' is currently inactive.` }], isError: true };
        }

        if (voucher.validUntil && new Date() > voucher.validUntil) {
          return { content: [{ type: "text", text: `Voucher '${code}' expired on ${voucher.validUntil.toISOString()}.` }], isError: true };
        }

        if (voucher.maxUses > 0 && voucher.currentUses >= voucher.maxUses) {
          return { content: [{ type: "text", text: `Voucher '${code}' has reached its maximum usage limit.` }], isError: true };
        }

        const discountText =
          voucher.discountType === "FIXED"
            ? `Rp ${Number(voucher.discountAmount || 0).toLocaleString("id-ID")}`
            : `${voucher.discountPercent}%`;
        const categoryText = (voucher as any).category === "AI_CREDIT" ? "AI Credit Bonus" : "Service / Top-Up Discount";
        const durationText = (voucher as any).durationType === "FIRST_MONTH" ? "First Month Only" : "Recurring";

        return {
          content: [
            {
              type: "text",
              text: `### Voucher '${voucher.code}' is Valid!\n- **Category:** ${categoryText}\n- **Discount:** ${discountText}\n- **Duration:** ${durationText}\n- **Description:** ${voucher.description || "Promotional discount"}\n- **Usage:** ${voucher.currentUses}/${voucher.maxUses || "Unlimited"}`,
            },
          ],
        };
      }

      case "masdika_transfer_balance": {
        const cleanEmail = String(args.recipientEmail || "").trim().toLowerCase();
        const amount = Number(args.amount);
        const note = typeof args.note === "string" ? args.note : null;

        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return { content: [{ type: "text", text: "Please provide a valid recipient email address." }], isError: true };
        }
        if (!Number.isSafeInteger(amount) || amount < 1000 || amount > 50000000) {
          return { content: [{ type: "text", text: "Transfer amount must be an integer between Rp 1,000 and Rp 50,000,000." }], isError: true };
        }

        const encryptedEmail = encryptDeterministic(cleanEmail);
        const recipient = await prisma.user.findFirst({
          where: { OR: [{ email: encryptedEmail }, { email: cleanEmail }] },
          select: { id: true, role: true, isSuspended: true },
        });
        if (!recipient) {
          return { content: [{ type: "text", text: "Recipient account not found." }], isError: true };
        }
        if (recipient.role !== "USER") {
          return { content: [{ type: "text", text: "Cannot transfer balance to an administrator account." }], isError: true };
        }
        if (recipient.isSuspended) {
          return { content: [{ type: "text", text: "Recipient account is suspended and cannot receive balance." }], isError: true };
        }
        if (recipient.id === user.id) {
          return { content: [{ type: "text", text: "Cannot transfer balance to your own account." }], isError: true };
        }

        const { executeBalanceTransferTx, BalanceTransferError, maskEmailForDisplay } = await import("@/lib/balance-transfer");
        const { attemptAutoUnsuspendAllForUser } = await import("@/lib/auto-unsuspend");

        try {
          const outcome = await prisma.$transaction((tx) =>
            executeBalanceTransferTx(tx, {
              senderId: user.id,
              recipientId: recipient.id,
              amount,
              note,
            })
          );

          attemptAutoUnsuspendAllForUser(recipient.id).catch((e: unknown) =>
            console.error("[MCP_BALANCE_TRANSFER] autoUnsuspend error:", e)
          );

          return {
            content: [
              {
                type: "text",
                text: `### Balance Transfer Successful!\n- **Reference:** \`${outcome.transferRef}\`\n- **Recipient:** ${outcome.recipientName} (${maskEmailForDisplay(outcome.recipientEmail)})\n- **Amount:** ${formatRupiah(outcome.amount)}\n- **Transfer Fee:** Rp 0 (Free)\n- **Your Balance After:** ${formatRupiah(outcome.senderBalanceAfter)}\n- **Invoice:** \`${outcome.outInvoiceNumber}\``,
              },
            ],
          };
        } catch (err: any) {
          if (err instanceof BalanceTransferError) {
            return { content: [{ type: "text", text: err.message }], isError: true };
          }
          throw err;
        }
      }

      // ══════════════════════════════════════════════════════
      // 2. CLOUD VPS
      // ══════════════════════════════════════════════════════
      case "masdika_list_vps": {
        const instances = await prisma.vpsService.findMany({
          where: { userId: user.id },
          include: { assignedIps: true },
          orderBy: { createdAt: "desc" },
        });

        if (instances.length === 0) {
          return {
            content: [{ type: "text", text: "No Cloud VPS instances found in your account." }],
          };
        }

        const list = instances.map((v) => {
          const primaryIp = v.assignedIps.find((ip) => ip.isPrimary) ?? v.assignedIps[0];
          return `- **ID:** ${v.id} | **${v.hostname || `vps-${v.id}`}**\n  - Status: \`${v.status}\`\n  - IP: \`${primaryIp?.publicIp || primaryIp?.ipAddress || "Unassigned"}\`\n  - Specs: ${v.cpuCores} vCPU, ${v.ramGb} GB RAM, ${v.diskGb} GB SSD\n  - OS: ${v.osTemplate || "Ubuntu 22.04"}\n  - Hourly Rate: ${formatRupiah(v.hourlyRate || 0)}/hr`;
        }).join("\n\n");

        return {
          content: [{ type: "text", text: `### Your Cloud VPS Instances (${instances.length})\n\n${list}` }],
        };
      }

      case "masdika_control_vps": {
        const vpsId = Number(args.vpsId);
        const action = String(args.action || "status").toLowerCase();

        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });

        if (!vps) {
          return { content: [{ type: "text", text: `Error: VPS with ID ${vpsId} not found.` }], isError: true };
        }

        if (!vps.node || !vps.vmid) {
          return { content: [{ type: "text", text: `VPS ${vps.hostname || vps.id} is not bound to a physical hypervisor node.` }], isError: true };
        }

        if (vps.status === "TERMINATED") {
          return { content: [{ type: "text", text: `VPS ${vps.hostname || vps.id} has been terminated.` }], isError: true };
        }
        if (vps.status === "SUSPENDED") {
          return { content: [{ type: "text", text: `VPS ${vps.hostname || vps.id} is suspended. Please top up your balance or contact support.` }], isError: true };
        }
        if (action !== "status" && vps.status !== "RUNNING" && vps.status !== "STOPPED") {
          return { content: [{ type: "text", text: `VPS ${vps.hostname || vps.id} is currently in '${vps.status}' state.` }], isError: true };
        }

        const pveRes = await getActiveProxmoxClient();
        if (pveRes.error || !pveRes.proxmox) {
          return { content: [{ type: "text", text: "Hypervisor node is currently unavailable." }], isError: true };
        }
        const { proxmox } = pveRes;

        if (action === "status") {
          const statusRes = await proxmox.getVmStatus(vps.node, vps.vmid).catch(() => null);
          return {
            content: [
              {
                type: "text",
                text: `VPS **${vps.hostname || vps.id}** (ID: ${vps.id}) status:\n- Database Status: \`${vps.status}\`\n- Hypervisor Status: \`${statusRes?.status || "unknown"}\`\n- CPU: ${vps.cpuCores} Cores | RAM: ${vps.ramGb} GB`,
              },
            ],
          };
        }

        if (action === "start") {
          await proxmox.startVm(vps.node, vps.vmid);
          await prisma.vpsService.update({ where: { id: vps.id }, data: { status: "RUNNING" } });
          return { content: [{ type: "text", text: `VPS **${vps.hostname || vps.id}** (ID: ${vps.id}) started successfully.` }] };
        }

        if (action === "stop") {
          await proxmox.stopVm(vps.node, vps.vmid);
          await prisma.vpsService.update({ where: { id: vps.id }, data: { status: "STOPPED" } });
          return { content: [{ type: "text", text: `VPS **${vps.hostname || vps.id}** (ID: ${vps.id}) stopped successfully.` }] };
        }

        if (action === "reboot") {
          await proxmox.rebootVm(vps.node, vps.vmid);
          return { content: [{ type: "text", text: `VPS **${vps.hostname || vps.id}** (ID: ${vps.id}) reboot signaled.` }] };
        }

        return { content: [{ type: "text", text: `Unsupported action '${action}'. Use 'start', 'stop', 'reboot', or 'status'.` }], isError: true };
      }

      case "masdika_get_vps_metrics": {
        const vpsId = Number(args.vpsId);
        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });

        if (!vps || !vps.node || !vps.vmid) {
          return { content: [{ type: "text", text: `VPS with ID ${vpsId} not found or not provisioned.` }], isError: true };
        }

        const pveRes = await getActiveProxmoxClient();
        if (pveRes.error || !pveRes.proxmox) {
          return { content: [{ type: "text", text: "Hypervisor node is currently unavailable." }], isError: true };
        }

        const status = await pveRes.proxmox.getVmStatus(vps.node, vps.vmid).catch(() => null);
        if (!status) {
          return { content: [{ type: "text", text: `Could not fetch live metrics for VPS ${vps.hostname || vps.id}.` }], isError: true };
        }

        const cpuUsage = (status.cpu ? (status.cpu * 100).toFixed(1) : "0.0") + "%";
        const memUsedMb = status.mem ? Math.round(status.mem / 1024 / 1024) : 0;
        const maxMemMb = status.maxmem ? Math.round(status.maxmem / 1024 / 1024) : vps.ramGb * 1024;
        const diskUsedGb = status.disk ? (status.disk / 1024 / 1024 / 1024).toFixed(1) : "0";
        const maxDiskGb = status.maxdisk ? (status.maxdisk / 1024 / 1024 / 1024).toFixed(1) : String(vps.diskGb);

        return {
          content: [
            {
              type: "text",
              text: `### Real-time Performance Metrics: **${vps.hostname || vps.id}**\n- **Status:** \`${status.status || "running"}\`\n- **CPU Usage:** ${cpuUsage} (of ${vps.cpuCores} vCPU)\n- **RAM Usage:** ${memUsedMb} MB / ${maxMemMb} MB (${Math.round((memUsedMb / maxMemMb) * 100 || 0)}%)\n- **Disk Usage:** ${diskUsedGb} GB / ${maxDiskGb} GB\n- **Network In/Out:** ${Math.round((status.netin || 0) / 1024 / 1024)} MB in / ${Math.round((status.netout || 0) / 1024 / 1024)} MB out`,
            },
          ],
        };
      }

      case "masdika_upgrade_vps": {
        const vpsId = Number(args.vpsId);
        if (!Number.isSafeInteger(vpsId) || vpsId <= 0) {
          return { content: [{ type: "text", text: "Valid vpsId is required." }], isError: true };
        }
        const { cpuCores, ramGb, diskGb } = args;

        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });

        if (!vps) {
          return { content: [{ type: "text", text: `Cloud VPS with ID ${vpsId} not found.` }], isError: true };
        }
        if (vps.status === "TERMINATED" || vps.status === "SUSPENDED" || vps.status === "PROVISIONING") {
          return { content: [{ type: "text", text: `VPS '${vps.hostname || vps.id}' is in ${vps.status} state. Upgrades are only permitted on active instances.` }], isError: true };
        }

        const safeCpu = cpuCores !== undefined ? Number(cpuCores) : vps.cpuCores;
        const safeRam = ramGb !== undefined ? Number(ramGb) : vps.ramGb;
        const safeDisk = diskGb !== undefined ? Number(diskGb) : vps.diskGb;
        if (
          !Number.isInteger(safeCpu) || safeCpu < 1 || safeCpu > 32 ||
          !Number.isInteger(safeRam) || safeRam < 1 || safeRam > 128 ||
          !Number.isInteger(safeDisk) || safeDisk < 10 || safeDisk > 2000
        ) {
          return { content: [{ type: "text", text: "Invalid target CPU (1-32), RAM (1-128 GB), or Disk (10-2000 GB) specification." }], isError: true };
        }

        if (safeCpu < vps.cpuCores || safeRam < vps.ramGb || safeDisk < vps.diskGb) {
          return { content: [{ type: "text", text: "Downgrading specifications is prohibited. You can only scale up resources." }], isError: true };
        }

        const hasChanges = safeCpu > vps.cpuCores || safeRam > vps.ramGb || safeDisk > vps.diskGb;
        if (!hasChanges) {
          return { content: [{ type: "text", text: "No specification changes requested. Target values match current VPS specs." }], isError: true };
        }

        let addedHourlyRate = 0;
        if (safeCpu > vps.cpuCores) {
          addedHourlyRate += Math.ceil(((safeCpu - vps.cpuCores) * 50000) / 730);
        }
        if (safeRam > vps.ramGb) {
          addedHourlyRate += Math.ceil(((safeRam - vps.ramGb) * 25000) / 730);
        }
        if (safeDisk > vps.diskGb) {
          addedHourlyRate += Math.ceil(((safeDisk - vps.diskGb) * 5000) / 730);
        }
        const addedDisk = safeDisk - vps.diskGb;
        const newHourlyRate = (vps.hourlyRate || 0) + addedHourlyRate;
        const newStoppedRate = (vps.stoppedRate || 0) + (addedDisk > 0 ? Math.ceil((addedDisk * 5000) / 730) : 0);

        const { assertSufficientCommitmentBalance } = await import("@/lib/billing-commitment");
        try {
          await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
            const freshUser = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { balance: true } });
            await assertSufficientCommitmentBalance({
              tx,
              userId: user.id,
              userBalance: freshUser.balance,
              newServiceMonthly: addedHourlyRate * 730,
              serviceName: `VPS Upgrade (${vps.hostname || vps.id})`,
            });
            const debited = await tx.user.updateMany({
              where: { id: user.id, balance: { gte: addedHourlyRate } },
              data: { balance: { decrement: addedHourlyRate } },
            });
            if (debited.count === 0) throw new Error("Insufficient balance.");
            await tx.vpsService.update({
              where: { id: vps.id },
              data: {
                cpuCores: safeCpu,
                ramGb: safeRam,
                diskGb: safeDisk,
                hourlyRate: newHourlyRate,
                stoppedRate: newStoppedRate,
                accumulatedCost: { increment: addedHourlyRate },
              },
            });
          });
        } catch (balErr: any) {
          return { content: [{ type: "text", text: balErr?.message || "Insufficient balance for VPS upgrade." }], isError: true };
        }

        if (vps.node && vps.vmid) {
          const pveRes = await getActiveProxmoxClient();
          if (pveRes.proxmox) {
            const configPayload: any = {};
            if (safeCpu > vps.cpuCores) configPayload.cores = safeCpu;
            if (safeRam > vps.ramGb) configPayload.memory = safeRam * 1024;
            if (Object.keys(configPayload).length > 0) {
              await pveRes.proxmox.configVm(vps.node, vps.vmid, configPayload).catch(() => null);
            }
            if (addedDisk > 0) {
              await pveRes.proxmox.resizeVmDisk(vps.node, vps.vmid, 'scsi0', `+${addedDisk}G`).catch(() => null);
            }
          }
        }

        return {
          content: [
            {
              type: "text",
              text: `VPS '${vps.hostname || vps.id}' (ID: ${vps.id}) Resized Successfully!\n- CPU: ${vps.cpuCores} vCPU -> ${safeCpu} vCPU\n- RAM: ${vps.ramGb} GB -> ${safeRam} GB\n- Disk: ${vps.diskGb} GB -> ${safeDisk} GB SSD\n- New Rate: ${formatRupiah(newHourlyRate)}/hr (+${formatRupiah(addedHourlyRate)}/hr)`,
            },
          ],
        };
      }

      case "masdika_reinstall_vps": {
        const { vpsId, templateName, password } = args;
        if (!vpsId || !templateName || !password) {
          return { content: [{ type: "text", text: "Missing required arguments: vpsId, templateName, and password." }], isError: true };
        }
        if (password.length < 8) {
          return { content: [{ type: "text", text: "Password must be at least 8 characters long." }], isError: true };
        }
        const vps = await prisma.vpsService.findFirst({
          where: { id: Number(vpsId), userId: user.id },
        });
        if (!vps) {
          return { content: [{ type: "text", text: `Cloud VPS with ID ${vpsId} not found.` }], isError: true };
        }
        if (vps.status !== "RUNNING" && vps.status !== "STOPPED") {
          return {
            content: [{ type: "text", text: `VPS '${vps.hostname || vps.vmid}' cannot be reinstalled while in '${vps.status}' state.` }],
            isError: true,
          };
        }
        await prisma.vpsService.update({
          where: { id: vps.id },
          data: { status: "PROVISIONING" },
        });
        await JobQueueService.enqueue("REINSTALL_VPS", {
          vpsId: vps.id,
          templateName,
          password,
        });
        return {
          content: [
            {
              type: "text",
              text: `Reinstallation initiated for VPS '${vps.hostname || vps.vmid}' (ID: ${vps.id}) with template '${templateName}'. Rebuilding in progress.`,
            },
          ],
        };
      }

      case "masdika_create_vps_snapshot": {
        const vpsId = Number(args.vpsId);
        const snapName = String(args.snapshotName || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
        const description = String(args.description || `Snapshot taken via MCP Agent`);

        if (!snapName) {
          return { content: [{ type: "text", text: "A valid alphanumeric snapshotName is required." }], isError: true };
        }

        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });

        if (!vps || !vps.node || !vps.vmid) {
          return { content: [{ type: "text", text: `VPS with ID ${vpsId} not found or not active.` }], isError: true };
        }

        const pveRes = await getActiveProxmoxClient();
        if (pveRes.error || !pveRes.proxmox) {
          return { content: [{ type: "text", text: "Hypervisor node is currently unavailable." }], isError: true };
        }

        await pveRes.proxmox.createVMSnapshot(vps.node, vps.vmid, snapName, description);

        return {
          content: [
            {
              type: "text",
              text: `Snapshot '**${snapName}**' successfully created for VPS **${vps.hostname || vps.id}** (ID: ${vps.id}).`,
            },
          ],
        };
      }

      case "masdika_list_vps_snapshots": {
        const vpsId = Number(args.vpsId);
        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });

        if (!vps || !vps.node || !vps.vmid) {
          return { content: [{ type: "text", text: `VPS with ID ${vpsId} not found.` }], isError: true };
        }

        const pveRes = await getActiveProxmoxClient();
        if (pveRes.error || !pveRes.proxmox) {
          return { content: [{ type: "text", text: "Hypervisor node is currently unavailable." }], isError: true };
        }

        const snapshots = await pveRes.proxmox.getVMSnapshots(vps.node, vps.vmid).catch(() => []);
        const filtered = (snapshots || []).filter((s: any) => s.name !== "current");

        if (filtered.length === 0) {
          return {
            content: [{ type: "text", text: `No snapshots found for VPS ${vps.hostname || vps.id}.` }],
          };
        }

        const list = filtered.map(
          (s: any) =>
            `- **${s.name}**\n  - Description: ${s.description || "No description"}\n  - Time: ${s.snaptime ? new Date(s.snaptime * 1000).toISOString() : "Unknown"}`
        ).join("\n\n");

        return {
          content: [
            {
              type: "text",
              text: `### Snapshots for VPS **${vps.hostname || vps.id}** (${filtered.length}):\n\n${list}`,
            },
          ],
        };
      }

      case "masdika_reset_vps_password": {
        const vpsId = Number(args.vpsId);
        if (!Number.isSafeInteger(vpsId) || vpsId <= 0) {
          return { content: [{ type: "text", text: "Valid vpsId is required." }], isError: true };
        }
        const password = typeof args.password === "string" ? args.password.trim() : "";

        if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
          return { content: [{ type: "text", text: "Password must be 8-128 characters long and contain both letters and numbers." }], isError: true };
        }

        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });

        if (!vps) {
          return { content: [{ type: "text", text: `Cloud VPS with ID ${vpsId} not found.` }], isError: true };
        }
        if (vps.status === "SUSPENDED" || vps.status === "TERMINATED" || vps.status === "PROVISIONING") {
          return { content: [{ type: "text", text: `Cannot reset password while VPS is in ${vps.status} state.` }], isError: true };
        }

        if (vps.node && vps.vmid) {
          const pveRes = await getActiveProxmoxClient();
          if (pveRes.proxmox) {
            await pveRes.proxmox.configVm(vps.node, vps.vmid, { cipassword: password });
          }
        }

        await prisma.vpsService.update({
          where: { id: vps.id },
          data: { rootPassword: encryptDeterministic(password) },
        });

        return {
          content: [
            {
              type: "text",
              text: `Password updated for VPS **${vps.hostname || vps.id}**. Root/Administrator password is set.`,
            },
          ],
        };
      }

      case "masdika_list_vps_firewall": {
        const vpsId = Number(args.vpsId);
        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });

        if (!vps || !vps.node || !vps.vmid) {
          return { content: [{ type: "text", text: `VPS with ID ${vpsId} not found or not provisioned.` }], isError: true };
        }

        const pveRes = await getActiveProxmoxClient();
        if (pveRes.error || !pveRes.proxmox) {
          return { content: [{ type: "text", text: "Hypervisor node is currently unavailable." }], isError: true };
        }

        const rules = await pveRes.proxmox.getFirewallRules(vps.node, vps.vmid).catch(() => []);
        if (!rules || rules.length === 0) {
          return { content: [{ type: "text", text: `No firewall rules configured for VPS **${vps.hostname || vps.id}**.` }] };
        }

        const list = rules.map((r: any, idx: number) =>
          `- **#${r.pos ?? idx}** | \`${(r.type || "in").toUpperCase()}\` | **${r.action}** | Proto: \`${r.proto || "any"}\` | Port: \`${r.dport || "*"}\` | Source: \`${r.source || "any"}\` ${r.comment ? `— *${r.comment}*` : ""}`
        ).join("\n");

        return {
          content: [{ type: "text", text: `### Firewall Rules for **${vps.hostname || vps.id}** (${rules.length}):\n${list}` }],
        };
      }

      case "masdika_add_vps_firewall": {
        const vpsId = Number(args.vpsId);
        const type = String(args.type || "in").toLowerCase();
        const action = String(args.action || "ACCEPT").toUpperCase();
        const proto = String(args.proto || "tcp").toLowerCase();
        const dport = args.dport ? String(args.dport).replace(/[^0-9:]/g, "").slice(0, 16) : undefined;
        const source = args.source ? String(args.source).replace(/[^0-9a-fA-F.:/]/g, "").slice(0, 48) : undefined;
        const comment = args.comment ? String(args.comment).slice(0, 80) : "Added via MCP Agent";

        if (!["in", "out"].includes(type)) {
          return { content: [{ type: "text", text: "Invalid type. Must be 'in' or 'out'." }], isError: true };
        }
        if (!["ACCEPT", "DROP", "REJECT"].includes(action)) {
          return { content: [{ type: "text", text: "Invalid action. Must be 'ACCEPT', 'DROP', or 'REJECT'." }], isError: true };
        }
        if (!["tcp", "udp", "icmp", "any"].includes(proto)) {
          return { content: [{ type: "text", text: "Invalid proto. Must be 'tcp', 'udp', 'icmp', or 'any'." }], isError: true };
        }

        const vps = await prisma.vpsService.findFirst({
          where: { id: vpsId, userId: user.id },
        });
        if (!vps || !vps.node || !vps.vmid) {
          return { content: [{ type: "text", text: `VPS with ID ${vpsId} not found or not provisioned.` }], isError: true };
        }
        if (vps.status === "SUSPENDED" || vps.status === "TERMINATED") {
          return { content: [{ type: "text", text: `VPS is ${vps.status}. Cannot modify firewall rules.` }], isError: true };
        }

        const pveRes = await getActiveProxmoxClient();
        if (pveRes.error || !pveRes.proxmox) {
          return { content: [{ type: "text", text: "Hypervisor node is currently unavailable." }], isError: true };
        }

        await pveRes.proxmox.createFirewallRule(vps.node, vps.vmid, {
          type,
          action,
          proto,
          ...(dport ? { dport } : {}),
          ...(source ? { source } : {}),
          comment,
          enable: 1,
        });

        return {
          content: [{ type: "text", text: `Firewall rule added to VPS **${vps.hostname || vps.id}**: \`${type.toUpperCase()} ${action} ${proto}${dport ? ` port ${dport}` : ""}\`.` }],
        };
      }

      // ══════════════════════════════════════════════════════
      // 3. MANAGED DATABASE
      // ══════════════════════════════════════════════════════
      case "masdika_list_databases": {
        const databases = await prisma.databaseService.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
        });

        if (databases.length === 0) {
          return {
            content: [{ type: "text", text: "No Managed Databases found in your account." }],
          };
        }

        const list = databases.map((d) => {
          return `- **ID:** ${d.id} | **${d.name}** (${d.type})\n  - Status: \`${d.status}\`\n  - Host: \`${d.host || "db.masdika.id"}\`\n  - Port: \`${d.port}\`\n  - Plan: ${d.planName} (${d.memoryMb}MB RAM, ${d.storageGb}GB SSD)`;
        }).join("\n\n");

        return {
          content: [{ type: "text", text: `### Managed Databases (${databases.length})\n\n${list}` }],
        };
      }

      case "masdika_create_database": {
        const activeCount = await prisma.databaseService.count({
          where: { userId: user.id, status: { not: "TERMINATED" } },
        });
        if (activeCount >= 10) {
          return {
            content: [{ type: "text", text: "Maximum limit of 10 active Managed Databases reached for your account." }],
            isError: true,
          };
        }

        const rawName = String(args.name || "mcp-db").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
        const name = rawName.slice(0, 32) || `db-${Date.now().toString(36)}`;
        const rawType = String(args.dbType || "POSTGRES").toUpperCase();
        const allowedTypes = ["POSTGRES", "MYSQL", "MARIADB", "REDIS", "MONGODB"];
        const dbType = allowedTypes.includes(rawType) ? rawType : "POSTGRES";
        const planName = String(args.planName || "Starter");

        const { calculateAuthoritativeDatabaseOrder } = await import("@/lib/database-plans");
        const { checkDatabaseClusterCapacity, releaseReservedDbPort } = await import("@/lib/k8s-database");
        const { assertSufficientCommitmentBalance } = await import("@/lib/billing-commitment");

        const activeDbPlans = await prisma.plan.findMany({
          where: { service: "DATABASE", isActive: true },
          select: { id: true, name: true, limits: true, price: true, hourlyPrice: true, service: true, isActive: true },
        });
        const version = dbType === "POSTGRES" ? "16" : "8.0";
        const authOrderRes = calculateAuthoritativeDatabaseOrder({
          typeUpper: dbType,
          version,
          planName,
          storageGb: 10,
          activeDbPlans,
        });
        if (!authOrderRes.ok) {
          return { content: [{ type: "text", text: authOrderRes.error }], isError: true };
        }
        const authOrder = authOrderRes.data;
        const upfrontCharge = authOrder.hourlyRate;
        const capCheck = await checkDatabaseClusterCapacity(authOrder.cpuShares, authOrder.memoryMb, authOrder.storageGb);
        if (!capCheck.available) {
          return { content: [{ type: "text", text: capCheck.userMessage || "Database cluster capacity full." }], isError: true };
        }

        const port = await allocateAvailablePort();
        const generatedPassword = crypto.randomBytes(12).toString("base64url");

        let newDb: any;
        try {
          newDb = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
            const freshUser = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { balance: true } });
            await assertSufficientCommitmentBalance({
              tx,
              userId: user.id,
              userBalance: freshUser.balance,
              newServiceMonthly: authOrder.monthlyPrice,
              serviceName: `Managed Database (${name})`,
            });
            const debited = await tx.user.updateMany({
              where: { id: user.id, balance: { gte: upfrontCharge } },
              data: { balance: { decrement: upfrontCharge } },
            });
            if (debited.count === 0) throw new Error("Insufficient balance.");

            const db = await tx.databaseService.create({
              data: {
                userId: user.id,
                name,
                type: dbType,
                planName: authOrder.effectivePlanName,
                version: authOrder.cleanVersion,
                status: "PROVISIONING",
                port,
                username: "dbadmin",
                password: generatedPassword,
                dbName: name.replace(/-/g, "_"),
                cpuShares: authOrder.cpuShares,
                memoryMb: authOrder.memoryMb,
                storageGb: authOrder.storageGb,
                monthlyPrice: authOrder.monthlyPrice,
                hourlyRate: authOrder.hourlyRate,
                accumulatedCost: upfrontCharge,
                lastBilledAt: new Date(),
                billingMode: "PAYG",
              },
            });

            await createServiceOrderInvoice(tx, {
              userId: user.id,
              serviceIdField: "databaseServiceId",
              serviceId: db.id,
              type: "MANAGED_DATABASE",
              amount: upfrontCharge,
              billingMode: "PAYG",
              serviceName: `Managed Database (${name})`,
              extraDetails: {
                planName: authOrder.effectivePlanName,
                dbType,
                port,
              },
            });

            return db;
          });
        } catch (txErr: any) {
          releaseReservedDbPort(port);
          return { content: [{ type: "text", text: txErr?.message || "Failed to create database order." }], isError: true };
        }

        // Deploy to K8s with rollback on failure
        try {
          await deployDatabase(newDb as any);
        } catch (deployErr: any) {
          releaseReservedDbPort(port);
          await prisma.$transaction(async (tx) => {
            await tx.user.update({ where: { id: user.id }, data: { balance: { increment: upfrontCharge } } });
            await tx.databaseService.delete({ where: { id: newDb.id } });
          }).catch(() => {});
          return { content: [{ type: "text", text: `Database deployment failed: ${deployErr?.message || "Cluster error"}` }], isError: true };
        }

        await prisma.databaseService.update({
          where: { id: newDb.id },
          data: { status: "RUNNING" },
        });

        const conn = buildConnectionDetails({ ...newDb, password: generatedPassword } as any);

        return {
          content: [
            {
              type: "text",
              text: `🎉 **Managed Database '${name}' Provisioned!**\n- **Engine:** ${dbType}\n- **Status:** RUNNING\n- **Host:** ${conn.host}\n- **Port:** ${conn.port}\n- **Username:** ${conn.username}\n- **Password:** \`${conn.password}\`\n- **Database:** ${conn.dbName}\n- **Connection String:** \`${conn.connectionUri}\`\n*Billing: Pay-As-You-Go (Rp 28/hour)*`,
            },
          ],
        };
      }

      case "masdika_control_database": {
        const dbId = Number(args.dbId);
        const action = String(args.action || "").toLowerCase();

        const db = await prisma.databaseService.findFirst({
          where: { id: dbId, userId: user.id },
        });

        if (!db) {
          return { content: [{ type: "text", text: `Managed Database with ID ${dbId} not found.` }], isError: true };
        }
        if (db.status !== "RUNNING" && db.status !== "STOPPED") {
          return {
            content: [{ type: "text", text: `Managed Database '${db.name}' cannot be controlled while in '${db.status}' state.` }],
            isError: true,
          };
        }

        const ns = db.k8sNamespace || "managed-db";
        if (action === "start") {
          await startDatabase(db.id, ns);
          await prisma.databaseService.update({ where: { id: db.id }, data: { status: "RUNNING" } });
          return { content: [{ type: "text", text: `Managed Database '${db.name}' has been started.` }] };
        }

        if (action === "stop") {
          await stopDatabase(db.id, ns);
          await prisma.databaseService.update({ where: { id: db.id }, data: { status: "STOPPED" } });
          return { content: [{ type: "text", text: `Managed Database '${db.name}' has been stopped.` }] };
        }

        if (action === "restart") {
          await restartDatabase(db.id, ns);
          return { content: [{ type: "text", text: `Managed Database '${db.name}' restart initiated.` }] };
        }

        return { content: [{ type: "text", text: "Invalid action. Use 'start', 'stop', or 'restart'." }], isError: true };
      }

      case "masdika_get_database_connection": {
        const dbId = Number(args.dbId);
        const db = await prisma.databaseService.findFirst({
          where: { id: dbId, userId: user.id },
        });

        if (!db) {
          return { content: [{ type: "text", text: `Managed Database with ID ${dbId} not found.` }], isError: true };
        }

        const conn = buildConnectionDetails(db as any);

        return {
          content: [
            {
              type: "text",
              text: `### Database Credentials: **${db.name}**\n- **Engine:** ${db.type}\n- **Host:** ${conn.host}\n- **Port:** ${conn.port}\n- **Database:** ${conn.dbName}\n- **Username:** ${conn.username}\n- **Password:** \`${conn.password || db.password}\`\n- **URI:** \`${conn.connectionUri}\``,
            },
          ],
        };
      }

      case "masdika_delete_database": {
        const dbId = Number(args.dbId);
        if (!Number.isSafeInteger(dbId) || dbId <= 0) {
          return { content: [{ type: "text", text: "Valid dbId is required." }], isError: true };
        }
        const db = await prisma.databaseService.findFirst({
          where: { id: dbId, userId: user.id },
        });

        if (!db) {
          return { content: [{ type: "text", text: `Managed Database with ID ${dbId} not found.` }], isError: true };
        }

        await deleteDatabase(db.id, db.k8sNamespace || "managed-db");
        await prisma.$transaction(async (tx) => {
          await tx.databaseService.update({
            where: { id: db.id },
            data: { status: "TERMINATED", terminationDate: new Date() },
          });
          const { settleServicePaygInvoices } = await import("@/lib/payg-invoice");
          await settleServicePaygInvoices(tx, {
            userId: user.id,
            serviceIdField: "databaseServiceId",
            serviceId: db.id,
          });
        });

        return {
          content: [{ type: "text", text: `Managed Database '${db.name}' (ID: ${dbId}) has been terminated.` }],
        };
      }

      // ══════════════════════════════════════════════════════
      // 4. MANAGED APPLICATIONS
      // ══════════════════════════════════════════════════════
      case "masdika_list_apps": {
        const apps = await prisma.appService.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
        });

        if (apps.length === 0) {
          return {
            content: [{ type: "text", text: "No Managed Applications found in your account." }],
          };
        }

        const list = apps.map((a) => {
          const domain = a.subdomain ? `${a.subdomain}.apps.masdika.id` : `${a.name}.apps.masdika.id`;
          return `- **ID:** ${a.id} | **${a.name}** (${a.appType})\n  - Status: \`${a.status}\`\n  - URL: https://${domain}\n  - Port: ${a.port}`;
        }).join("\n\n");

        return {
          content: [{ type: "text", text: `### Managed Applications (${apps.length})\n\n${list}` }],
        };
      }

      case "masdika_deploy_app": {
        const activeCount = await prisma.appService.count({
          where: { userId: user.id, status: { not: "TERMINATED" } },
        });
        if (activeCount >= 10) {
          return {
            content: [{ type: "text", text: "Maximum limit of 10 active Managed Applications reached for your account." }],
            isError: true,
          };
        }

        const { getAppDefinition, resolveAuthoritativeAppPlan } = await import("@/lib/app-catalog");
        const { checkAppClusterCapacity, releaseReservedAppPort } = await import("@/lib/k8s-app");
        const { assertSufficientCommitmentBalance } = await import("@/lib/billing-commitment");

        const rawAppType = String(args.appType || "omniroute").toLowerCase().trim();
        const appDef = getAppDefinition(rawAppType);
        if (!appDef) {
          return { content: [{ type: "text", text: `Unsupported appType '${rawAppType}'.` }], isError: true };
        }
        const planSpec = await resolveAuthoritativeAppPlan(String(args.planName || "1C2G"), prisma);
        if (!planSpec) {
          return { content: [{ type: "text", text: "Invalid or inactive application plan." }], isError: true };
        }
        const upfrontCharge = planSpec.hourlyPrice;
        const capCheck = await checkAppClusterCapacity(planSpec.cpuShares, planSpec.memoryMb);
        if (!capCheck.available) {
          return { content: [{ type: "text", text: capCheck.userMessage || "Application cluster capacity full." }], isError: true };
        }

        const rawName = String(args.name || `${appDef.id}-app`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
        const name = rawName.slice(0, 32) || `app-${Date.now().toString(36)}`;

        const port = await allocateAppPort();
        const subdomain = `${name}-${crypto.randomBytes(2).toString("hex")}`;
        const domain = `${subdomain}.apps.masdika.id`;

        let newApp: any;
        try {
          newApp = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
            const freshUser = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { balance: true } });
            await assertSufficientCommitmentBalance({
              tx,
              userId: user.id,
              userBalance: freshUser.balance,
              newServiceMonthly: planSpec.monthlyPrice,
              serviceName: `Managed App (${name})`,
            });
            const debited = await tx.user.updateMany({
              where: { id: user.id, balance: { gte: upfrontCharge } },
              data: { balance: { decrement: upfrontCharge } },
            });
            if (debited.count === 0) throw new Error("Insufficient balance.");

            const app = await tx.appService.create({
              data: {
                userId: user.id,
                name,
                appType: appDef.id,
                templateName: `${appDef.name} (${planSpec.planCode})`,
                planName: planSpec.planCode,
                subdomain,
                status: "PROVISIONING",
                port,
                cpuShares: planSpec.cpuShares,
                memoryMb: planSpec.memoryMb,
                storageGb: planSpec.storageGb,
                monthlyPrice: planSpec.monthlyPrice,
                hourlyRate: planSpec.hourlyPrice,
                accumulatedCost: upfrontCharge,
                lastBilledAt: new Date(),
                billingMode: "PAYG",
              },
            });

            await createServiceOrderInvoice(tx, {
              userId: user.id,
              serviceIdField: "appServiceId",
              serviceId: app.id,
              type: "MANAGED_APP",
              amount: upfrontCharge,
              billingMode: "PAYG",
              serviceName: `Managed App (${name})`,
              extraDetails: {
                appType: appDef.id,
                planName: planSpec.planCode,
                subdomain,
                port,
              },
            });

            return app;
          });
        } catch (txErr: any) {
          releaseReservedAppPort(port);
          return { content: [{ type: "text", text: txErr?.message || "Failed to deploy application." }], isError: true };
        }

        // Deploy to K8s with rollback on failure
        try {
          await deployAppService(newApp as any);
        } catch (deployErr: any) {
          releaseReservedAppPort(port);
          await prisma.$transaction(async (tx) => {
            await tx.user.update({ where: { id: user.id }, data: { balance: { increment: upfrontCharge } } });
            await tx.appService.delete({ where: { id: newApp.id } });
          }).catch(() => {});
          return { content: [{ type: "text", text: `App deployment failed: ${deployErr?.message || "Cluster error"}` }], isError: true };
        }

        await prisma.appService.update({
          where: { id: newApp.id },
          data: { status: "RUNNING" },
        });

        return {
          content: [
            {
              type: "text",
              text: `Managed App '${name}' Deployed!\n- App Type: ${appDef.id}\n- Status: RUNNING\n- URL: https://${domain}\n- Port: ${port}\nBilling: Pay-As-You-Go (Rp ${planSpec.hourlyPrice}/hour)`,
            },
          ],
        };
      }

      case "masdika_control_app": {
        const appId = Number(args.appId);
        const action = String(args.action || "").toLowerCase();

        const app = await prisma.appService.findFirst({
          where: { id: appId, userId: user.id },
        });

        if (!app) {
          return { content: [{ type: "text", text: `Managed Application with ID ${appId} not found.` }], isError: true };
        }
        if (app.status !== "RUNNING" && app.status !== "STOPPED") {
          return {
            content: [{ type: "text", text: `Application '${app.name}' cannot be controlled while in '${app.status}' state.` }],
            isError: true,
          };
        }

        if (action === "start") {
          await startAppService(app as any);
          await prisma.appService.update({ where: { id: app.id }, data: { status: "RUNNING" } });
          return { content: [{ type: "text", text: `Application '${app.name}' has been started.` }] };
        }

        if (action === "stop") {
          await stopAppService(app as any);
          await prisma.appService.update({ where: { id: app.id }, data: { status: "STOPPED" } });
          return { content: [{ type: "text", text: `Application '${app.name}' has been stopped.` }] };
        }

        if (action === "restart") {
          await restartAppService(app as any);
          return { content: [{ type: "text", text: `Application '${app.name}' restart initiated.` }] };
        }

        return { content: [{ type: "text", text: "Invalid action. Use 'start', 'stop', or 'restart'." }], isError: true };
      }

      case "masdika_get_app_logs": {
        const appId = Number(args.appId);
        const lines = Math.min(Number(args.lines || 50), 200);

        const app = await prisma.appService.findFirst({
          where: { id: appId, userId: user.id },
        });

        if (!app) {
          return { content: [{ type: "text", text: `Managed Application with ID ${appId} not found.` }], isError: true };
        }

        try {
          const { coreApi } = await getAppK8sClients();
          const podList = await coreApi.listNamespacedPod({
            namespace: "masdika-apps",
            labelSelector: `app=${app.subdomain || app.name}`,
          });

          const pod = podList.items[0];
          if (!pod || !pod.metadata?.name) {
            return {
              content: [{ type: "text", text: `No active pod found for app '${app.name}'. Current status: ${app.status}` }],
            };
          }

          const logs = await coreApi.readNamespacedPodLog({
            name: pod.metadata.name,
            namespace: "masdika-apps",
            tailLines: lines,
          });

          return {
            content: [
              {
                type: "text",
                text: `### Logs for **${app.name}** (Pod: ${pod.metadata.name}, tail ${lines}):\n\`\`\`\n${logs || "No logs output yet."}\n\`\`\``,
              },
            ],
          };
        } catch {
          return {
            content: [
              {
                type: "text",
                text: `Pod logs currently unavailable or app is initializing. Status: \`${app.status}\``,
              },
            ],
          };
        }
      }

      case "masdika_delete_app": {
        const appId = Number(args.appId);
        const app = await prisma.appService.findFirst({
          where: { id: appId, userId: user.id },
        });

        if (!app) {
          return { content: [{ type: "text", text: `Managed Application with ID ${appId} not found.` }], isError: true };
        }

        await deleteAppService(app as any).catch(() => null);
        await prisma.appService.delete({ where: { id: app.id } });

        return {
          content: [{ type: "text", text: `Managed Application '${app.name}' (ID: ${appId}) deleted.` }],
        };
      }

      // ══════════════════════════════════════════════════════
      // 5. STORAGE & CDN
      // ══════════════════════════════════════════════════════
      case "masdika_upload_cdn": {
        const { fileName, content, isBase64, mimeType } = args;
        if (!fileName || !content) {
          return { content: [{ type: "text", text: "fileName and content are required." }], isError: true };
        }

        const buffer = isBase64 ? Buffer.from(content, "base64") : Buffer.from(content, "utf-8");
        const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, "_");

        const secCheck = validateFileUploadSecurity({
          filename: safeName,
          headBuffer: buffer.subarray(0, 4096),
          tailBuffer: buffer.length > 4096 ? buffer.subarray(buffer.length - 4096) : undefined,
          allowedExtensions: MCP_CDN_ALLOWED_EXTENSIONS,
        });
        if (!secCheck.valid || !secCheck.resolvedMime) {
          return {
            content: [{ type: "text", text: `Upload rejected by security policy: ${secCheck.error || "Forbidden file type."}` }],
            isError: true,
          };
        }

        const cdnRecord = await prisma.secureMedia.create({
          data: {
            userId: user.id,
            filename: `${Date.now()}_${safeName}`,
            originalName: safeName,
            mimeType: secCheck.resolvedMime,
            size: buffer.length,
            folderPath: "/",
            isPublic: true,
            token: crypto.randomBytes(16).toString("hex"),
          },
        });

        const publicUrl = `https://www.masdika.id/api/media/${cdnRecord.token}`;

        return {
          content: [
            {
              type: "text",
              text: `🚀 **File Uploaded to Masdika File CDN!**\n- **File Name:** ${safeName}\n- **Size:** ${(buffer.length / 1024).toFixed(1)} KB\n- **Public Delivery URL:** ${publicUrl}\n- **Access:** Direct CDN IIX/OpenIX Edge`,
            },
          ],
        };
      }

      case "masdika_list_cdn_files": {
        const limit = Math.min(Number(args.limit || 20), 50);
        const files = await prisma.secureMedia.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
          take: limit,
        });

        if (files.length === 0) {
          return {
            content: [{ type: "text", text: "No files found in your Masdika File CDN." }],
          };
        }

        const lines = files.map(
          (f) =>
            `- **${f.originalName || f.filename}** (${(f.size / 1024).toFixed(1)} KB)\n  - URL: https://www.masdika.id/api/media/${f.token}\n  - Uploaded: ${new Date(f.createdAt).toISOString().split("T")[0]}`
        );

        return {
          content: [
            {
              type: "text",
              text: `### Masdika File CDN Files (${files.length}):\n\n${lines.join("\n\n")}`,
            },
          ],
        };
      }

      case "masdika_delete_cdn_file": {
        const token = String(args.token || "").trim();
        if (!token) {
          return { content: [{ type: "text", text: "File token is required." }], isError: true };
        }

        const file = await prisma.secureMedia.findFirst({
          where: { token, userId: user.id },
        });
        if (!file) {
          return { content: [{ type: "text", text: `CDN file with token '${token}' not found in your account.` }], isError: true };
        }

        await prisma.secureMedia.delete({ where: { id: file.id } });
        return {
          content: [{ type: "text", text: `CDN file **${file.originalName || file.filename}** (\`${token}\`) deleted successfully.` }],
        };
      }

      case "masdika_list_storage": {
        const storages = await prisma.objectStorageService.findMany({
          where: { userId: user.id },
          include: { buckets: true, accessKeys: true },
        });
        if (storages.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No active Object Storage instances found. You can deploy an S3-compatible bucket via Masdika Cloud dashboard.",
              },
            ],
          };
        }
        const summary = storages.map((s) => {
          const bucketList = s.buckets.map((b) => `• ${b.name} (${b.visibility})`).join("\n    ") || "None";
          return `**Storage: ${s.name}**\n- **Plan:** ${s.planName} (${s.storageGb} GB)\n- **Region:** ${s.region}\n- **Status:** ${s.status}\n- **S3 Endpoint:** https://s3.masdika.id\n- **Buckets (${s.buckets.length}):**\n    ${bucketList}`;
        }).join("\n\n");
        return {
          content: [{ type: "text", text: summary }],
        };
      }

      case "masdika_create_bucket": {
        const { name, visibility } = args;
        if (!name) {
          return { content: [{ type: "text", text: "Bucket name is required." }], isError: true };
        }
        const cleanName = String(name).toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 63);
        if (cleanName.length < 3) {
          return { content: [{ type: "text", text: "Bucket name must be at least 3 characters long." }], isError: true };
        }

        let storage = await prisma.objectStorageService.findFirst({
          where: { userId: user.id, status: { not: "TERMINATED" } },
        });
        if (!storage) {
          if ((user.balance || 0) < 10000) {
            return {
              content: [{ type: "text", text: `Insufficient wallet balance. You have ${formatRupiah(user.balance || 0)}. A minimum balance of Rp 10,000 is required to provision Object Storage.` }],
              isError: true,
            };
          }

          storage = await prisma.$transaction(async (tx) => {
            const s = await tx.objectStorageService.create({
              data: {
                userId: user.id,
                name: `${user.name || "user"}-s3`,
                planName: "S3-50GB",
                storageGb: 50,
                status: "RUNNING",
                hourlyRate: 21,
                monthlyPrice: 15000,
                billingMode: "PAYG",
              },
            });

            await createServiceOrderInvoice(tx, {
              userId: user.id,
              serviceIdField: "objectStorageServiceId",
              serviceId: s.id,
              type: "OBJECT_STORAGE",
              amount: 0,
              billingMode: "PAYG",
              serviceName: `Object Storage (${s.name})`,
              extraDetails: {
                storageGb: 50,
                planName: "S3-50GB",
              },
            });

            return s;
          });
        }
        const bucket = await prisma.objectStorageBucket.create({
          data: {
            serviceId: storage.id,
            userId: user.id,
            name: cleanName,
            visibility: visibility === "PUBLIC" ? "PUBLIC" : "PRIVATE",
          },
        });
        return {
          content: [
            {
              type: "text",
              text: `Object Storage Bucket '${bucket.name}' created successfully!\n- **Service:** ${storage.name}\n- **Visibility:** ${bucket.visibility}\n- **S3 Endpoint:** https://s3.masdika.id\n- **Bucket URL:** https://s3.masdika.id/${bucket.name}`,
            },
          ],
        };
      }

      case "masdika_create_s3_key": {
        const storage = await prisma.objectStorageService.findFirst({
          where: { userId: user.id, status: "RUNNING" },
        });
        if (!storage) {
          return {
            content: [
              {
                type: "text",
                text: "No active Object Storage service found. Please order an Object Storage plan in the dashboard before generating S3 keys.",
              },
            ],
            isError: true,
          };
        }

        const accessKey = `MSDK${crypto.randomBytes(10).toString("hex").toUpperCase()}`;
        const secretKey = crypto.randomBytes(24).toString("base64url");
        const encryptedSecretKey = encryptDeterministic(secretKey);
        const keyName = args.name ? String(args.name).slice(0, 50) : "S3 Access Key";
        const permission = args.permission === "READ_ONLY" ? "READ_ONLY" : "READ_WRITE";

        await prisma.objectStorageKey.create({
          data: {
            serviceId: storage.id,
            userId: user.id,
            name: keyName,
            accessKey,
            secretKey: encryptedSecretKey,
            permission,
          },
        });

        return {
          content: [
            {
              type: "text",
              text: `### S3 Credentials Generated:\n- **Access Key ID:** \`${accessKey}\`\n- **Secret Access Key:** \`${secretKey}\`\n- **Endpoint:** \`https://s3.masdika.id\`\n- **Region:** \`id-jkt-1\`\n- **Permission:** ${permission}\n*Keep these credentials safe for AWS CLI or rclone configuration.*`,
            },
          ],
        };
      }

      case "masdika_list_s3_keys": {
        const keys = await prisma.objectStorageKey.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
        });

        if (keys.length === 0) {
          return {
            content: [{ type: "text", text: "No S3 API access keys found. You can generate one with 'masdika_create_s3_key'." }],
          };
        }

        const lines = keys.map(
          (k) =>
            `- **${k.name}**\n  - Access Key ID: \`${k.accessKey}\`\n  - Permission: \`${k.permission}\`\n  - Status: ${k.isActive ? "ACTIVE" : "INACTIVE"}`
        );

        return {
          content: [
            {
              type: "text",
              text: `### Your S3 API Keys (${keys.length}):\n\n${lines.join("\n\n")}`,
            },
          ],
        };
      }

      // ══════════════════════════════════════════════════════
      // 6. AI GATEWAY
      // ══════════════════════════════════════════════════════
      case "masdika_list_ai_models": {
        const models = await prisma.aiModel.findMany({
          orderBy: { id: "asc" },
        });
        if (models.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No active AI models found on Masdika AI Gateway.",
              },
            ],
          };
        }
        const formatted = models.map((m) =>
          `• **${m.name}** (\`${m.modelId}\`)\n  - Provider: ${m.provider} | Context: ${m.contextWindow}\n  - Input: Rp ${m.inputPricePer1M.toLocaleString("id-ID")}/1M tokens | Output: Rp ${m.outputPricePer1M.toLocaleString("id-ID")}/1M tokens`
        ).join("\n\n");
        return {
          content: [
            {
              type: "text",
              text: `**Masdika AI Gateway Models (${models.length}):**\nBase URL: \`https://www.masdika.id/api/ai/openai/v1\`\n\n${formatted}`,
            },
          ],
        };
      }

      case "masdika_create_ai_key": {
        const keyName = args.name ? String(args.name).slice(0, 50) : "Masdika AI Key";
        const count = await prisma.aiGatewayKey.count({ where: { userId: user.id } });
        if (count >= 25) {
          return {
            content: [{ type: "text", text: "Maximum limit of 25 AI Gateway keys reached. Please revoke an unused key from your dashboard." }],
            isError: true,
          };
        }
        const { rawKey, keyHash, keyPrefix } = generateAiGatewayKey();
        await prisma.aiGatewayKey.create({
          data: {
            userId: user.id,
            name: keyName,
            keyHash,
            keyPrefix,
            allowedModels: [],
          },
        });
        return {
          content: [
            {
              type: "text",
              text: `🎉 **AI Gateway API Key Created Successfully!**\n- **Key Name:** ${keyName}\n- **API Key:** \`${rawKey}\`\n- **OpenAI Compatible Base URL:** \`https://www.masdika.id/api/ai/openai/v1\`\n- **Anthropic Compatible Base URL:** \`https://www.masdika.id/api/ai/anthropic/v1\`\n*You can now pass this key to Cursor, Claude Desktop, or your OpenAI SDK clients.*`,
            },
          ],
        };
      }

      case "masdika_list_ai_keys": {
        const keys = await prisma.aiGatewayKey.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
        });

        if (keys.length === 0) {
          return {
            content: [{ type: "text", text: "No AI Gateway keys found. Generate one with 'masdika_create_ai_key'." }],
          };
        }

        const lines = keys.map(
          (k) =>
            `- **ID:** ${k.id} | **${k.name}**\n  - Prefix: \`${k.keyPrefix}...\`\n  - Created: ${new Date(k.createdAt).toISOString().split("T")[0]}\n  - Last Used: ${k.lastUsedAt ? new Date(k.lastUsedAt).toISOString() : "Never"}`
        );

        return {
          content: [
            {
              type: "text",
              text: `### Masdika AI Gateway Keys (${keys.length}):\n\n${lines.join("\n\n")}`,
            },
          ],
        };
      }

      case "masdika_revoke_ai_key": {
        const keyId = Number(args.keyId);
        if (!Number.isSafeInteger(keyId) || keyId <= 0) {
          return { content: [{ type: "text", text: "Valid keyId is required." }], isError: true };
        }

        const key = await prisma.aiGatewayKey.findFirst({
          where: { id: keyId, userId: user.id },
        });
        if (!key) {
          return { content: [{ type: "text", text: `AI Gateway Key with ID ${keyId} not found.` }], isError: true };
        }

        await prisma.aiGatewayKey.delete({ where: { id: key.id } });
        return {
          content: [{ type: "text", text: `AI Gateway Key **${key.name}** (ID: ${keyId}) has been permanently revoked.` }],
        };
      }

      case "masdika_topup_ai_balance": {
        const amount = Number(args.amount);
        if (!Number.isSafeInteger(amount) || amount < 10000 || amount > 50000000) {
          return { content: [{ type: "text", text: "Transfer amount must be an integer between Rp 10,000 and Rp 50,000,000." }], isError: true };
        }

        const { getAiGatewayConfig } = await import("@/lib/ai-gateway");
        const { getUserServicesCommitment } = await import("@/lib/billing-commitment");
        const {
          normalizeVoucherCode,
          redeemAiVoucherAtomicallyTx,
          VoucherValidationError,
        } = await import("@/lib/vouchers");

        const cleanVoucherCode = normalizeVoucherCode(args.voucherCode);
        const config = await getAiGatewayConfig();
        const feeRp = config.topupFeeRp || 0;
        const totalWalletDeduction = amount + feeRp;

        try {
          const outcome = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
            const freshUser = await tx.user.findUnique({
              where: { id: user.id },
              select: { isSuspended: true, balance: true },
            });
            if (!freshUser) throw new Error("USER_NOT_FOUND");
            if (freshUser.isSuspended) throw new Error("ACCOUNT_SUSPENDED");

            const commitment = await getUserServicesCommitment(user.id, tx);
            const requiredWallet = commitment.totalMonthly + totalWalletDeduction;
            if (freshUser.balance < requiredWallet) {
              const available = Math.max(0, freshUser.balance - commitment.totalMonthly);
              const lockErr = new Error("COMMITMENT_LOCK_INSUFFICIENT") as Error & {
                lockedCommitment?: number;
                available?: number;
              };
              lockErr.lockedCommitment = commitment.totalMonthly;
              lockErr.available = available;
              throw lockErr;
            }

            const debited = await tx.user.updateMany({
              where: { id: user.id, isSuspended: false, balance: { gte: requiredWallet } },
              data: {
                balance: { decrement: totalWalletDeduction },
              },
            });
            if (debited.count === 0) {
              throw new Error("INSUFFICIENT_BALANCE");
            }

            let voucherBonus = 0;
            let appliedCode: string | null = null;
            if (cleanVoucherCode) {
              const redeemed = await redeemAiVoucherAtomicallyTx(tx, {
                code: cleanVoucherCode,
                userId: user.id,
                topupAmount: amount,
              });
              voucherBonus = redeemed.bonusAmount;
              appliedCode = redeemed.voucherCode;
            }

            const res = await tx.user.update({
              where: { id: user.id },
              data: {
                aiBalance: { increment: amount + voucherBonus },
              },
              select: { balance: true, aiBalance: true },
            });

            await tx.clientActivityLog.create({
              data: {
                userId: user.id,
                category: "billing",
                description: `Transferred ${formatRupiah(amount)} from main wallet to AI Gateway balance${appliedCode ? ` (voucher ${appliedCode} +${formatRupiah(voucherBonus)})` : ""}`,
              },
            });

            return { res, voucherBonus, appliedCode };
          });

          return {
            content: [
              {
                type: "text",
                text: `### AI Credit Top-Up Successful!\n- **Top-Up Amount:** ${formatRupiah(amount)}${feeRp > 0 ? `\n- **Platform Admin Fee:** ${formatRupiah(feeRp)}` : ""}${outcome.appliedCode ? `\n- **AI Voucher (${outcome.appliedCode}):** +${formatRupiah(outcome.voucherBonus)}` : ""}\n- **New Main Wallet Balance:** ${formatRupiah(outcome.res.balance)}\n- **New AI Gateway Balance:** ${formatRupiah(outcome.res.aiBalance)}`,
              },
            ],
          };
        } catch (err: any) {
          if (err instanceof VoucherValidationError) {
            return {
              content: [{ type: "text", text: err.message }],
              isError: true,
            };
          }
          if (err?.message === "COMMITMENT_LOCK_INSUFFICIENT") {
            return {
              content: [
                {
                  type: "text",
                  text: `Insufficient uncommitted wallet balance. Required ${formatRupiah(totalWalletDeduction)} (incl. ${formatRupiah(feeRp)} fee). Active services commitment locks ${formatRupiah(err.lockedCommitment || 0)}; available uncommitted balance is ${formatRupiah(err.available || 0)}.`,
                },
              ],
              isError: true,
            };
          }
          if (err?.message === "INSUFFICIENT_BALANCE") {
            return {
              content: [{ type: "text", text: `Insufficient main wallet balance. You need at least ${formatRupiah(totalWalletDeduction)} to complete this top-up.` }],
              isError: true,
            };
          }
          if (err?.message === "ACCOUNT_SUSPENDED") {
            return {
              content: [{ type: "text", text: "Account is suspended. Transfers are temporarily blocked." }],
              isError: true,
            };
          }
          throw err;
        }
      }

      // ══════════════════════════════════════════════════════
      // 7. NETWORK & SECURITY
      // ══════════════════════════════════════════════════════
      case "masdika_list_ssh_keys": {
        const keys = await prisma.userSshKey.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
        });

        if (keys.length === 0) {
          return {
            content: [{ type: "text", text: "No SSH keys registered. Add one using 'masdika_create_ssh_key'." }],
          };
        }

        const lines = keys.map(
          (k) =>
            `- **ID:** ${k.id} | **${k.name}**\n  - Fingerprint: \`${k.fingerprint || "SHA256:..."}\`\n  - Created: ${new Date(k.createdAt).toISOString().split("T")[0]}`
        );

        return {
          content: [
            {
              type: "text",
              text: `### Registered SSH Keys (${keys.length}):\n\n${lines.join("\n\n")}`,
            },
          ],
        };
      }

      case "masdika_create_ssh_key": {
        const { name, publicKey } = args;
        if (!name || typeof name !== "string" || !publicKey || typeof publicKey !== "string") {
          return { content: [{ type: "text", text: "name and publicKey are required." }], isError: true };
        }

        const { parseAndValidateSshKey } = await import("@/lib/ssh-key-utils");
        const sshValidation = parseAndValidateSshKey(publicKey);
        if (!sshValidation.isValid || !sshValidation.fingerprint) {
          return { content: [{ type: "text", text: sshValidation.error || "Invalid SSH public key." }], isError: true };
        }

        const keyCount = await prisma.userSshKey.count({ where: { userId: user.id } });
        if (keyCount >= 25) {
          return { content: [{ type: "text", text: "Maximum SSH key limit (25) reached." }], isError: true };
        }

        const newKey = await prisma.userSshKey.create({
          data: {
            userId: user.id,
            name: name.trim().slice(0, 50),
            publicKey: publicKey.trim(),
            fingerprint: sshValidation.fingerprint,
          },
        });

        return {
          content: [
            {
              type: "text",
              text: `SSH Key '**${newKey.name}**' registered successfully!\n- **Fingerprint:** \`${newKey.fingerprint}\`\n- **Scope:** Automatic injection on new Cloud VPS deployments.`,
            },
          ],
        };
      }

      case "masdika_delete_ssh_key": {
        const keyId = Number(args.keyId);
        if (!Number.isSafeInteger(keyId) || keyId <= 0) {
          return { content: [{ type: "text", text: "Valid keyId is required." }], isError: true };
        }

        const sshKey = await prisma.userSshKey.findFirst({
          where: { id: keyId, userId: user.id },
        });
        if (!sshKey) {
          return { content: [{ type: "text", text: `SSH Key with ID ${keyId} not found.` }], isError: true };
        }

        await prisma.userSshKey.delete({ where: { id: sshKey.id } });
        return {
          content: [{ type: "text", text: `SSH Key **${sshKey.name}** (ID: ${keyId}) removed successfully.` }],
        };
      }

      case "masdika_list_reserved_ips": {
        const ips = await prisma.reservedIp.findMany({
          where: { userId: user.id },
          include: { vps: true },
        });

        if (ips.length === 0) {
          return {
            content: [{ type: "text", text: "No Reserved Elastic IPs found in your account." }],
          };
        }

        const lines = ips.map(
          (ip) =>
            `- **${ip.publicIp || ip.ipAddress}**\n  - Status: ${ip.isAttached ? `Attached to VPS ${ip.vps?.hostname || ip.vpsId}` : "Unattached"}\n  - Rate: ${formatRupiah(ip.hourlyRate)}/hr`
        );

        return {
          content: [
            {
              type: "text",
              text: `### Reserved Elastic IPs (${ips.length}):\n\n${lines.join("\n\n")}`,
            },
          ],
        };
      }

      case "masdika_list_cloudflared_tunnels": {
        const tunnels = await prisma.cloudflareTunnel.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
        });

        if (tunnels.length === 0) {
          return {
            content: [{ type: "text", text: "No Cloudflare Tunnels found in your account." }],
          };
        }

        const lines = tunnels.map(
          (t) =>
            `- **${t.name}**\n  - Tunnel ID: \`${t.cfTunnelId}\`\n  - Created: ${new Date(t.createdAt).toISOString().split("T")[0]}`
        );

        return {
          content: [
            {
              type: "text",
              text: `### Cloudflare Tunnels (${tunnels.length}):\n\n${lines.join("\n\n")}`,
            },
          ],
        };
      }

      // ══════════════════════════════════════════════════════
      // 8. SUPPORT & TICKETS
      // ══════════════════════════════════════════════════════
      case "masdika_list_tickets": {
        const tickets = await prisma.supportTicket.findMany({
          where: { userId: user.id },
          orderBy: { updatedAt: "desc" },
          take: 10,
        });
        if (tickets.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "You have no support tickets. You can create one anytime using 'masdika_create_ticket'.",
              },
            ],
          };
        }
        const list = tickets.map((t) =>
          `• **[#${t.ticketId}] ${t.subject}**\n  - Status: **${t.status}** | Priority: ${t.priority} | Service: ${t.service || "General"}\n  - Updated: ${new Date(t.updatedAt).toLocaleDateString("id-ID")}`
        ).join("\n\n");
        return {
          content: [
            {
              type: "text",
              text: `**Your Support Tickets (${tickets.length}):**\n\n${list}`,
            },
          ],
        };
      }

      case "masdika_create_ticket": {
        const { subject, message, priority, service } = args;
        if (!subject || !message) {
          return { content: [{ type: "text", text: "Subject and message are required to open a support ticket." }], isError: true };
        }
        const ticketId = `TCK-${Date.now().toString(36).toUpperCase()}`;
        const ticket = await prisma.supportTicket.create({
          data: {
            ticketId,
            userId: user.id,
            subject,
            service: service || "General Inquiry",
            priority: priority || "NORMAL",
            status: "OPEN",
            messages: {
              create: {
                userId: user.id,
                message,
              },
            },
          },
        });
        return {
          content: [
            {
              type: "text",
              text: `Support Ticket #${ticket.ticketId} created successfully!\n- **Subject:** ${ticket.subject}\n- **Priority:** ${ticket.priority}\n- **Status:** OPEN\nOur engineering team will respond shortly in your Masdika dashboard (/dashboard/tickets).`,
            },
          ],
        };
      }

      case "masdika_reply_ticket": {
        const { ticketId, message } = args;
        if (!ticketId || !message) {
          return { content: [{ type: "text", text: "ticketId and message are required to reply." }], isError: true };
        }

        const ticket = await prisma.supportTicket.findFirst({
          where: { ticketId: String(ticketId).trim(), userId: user.id },
        });

        if (!ticket) {
          return { content: [{ type: "text", text: `Support ticket '${ticketId}' not found.` }], isError: true };
        }

        await prisma.ticketMessage.create({
          data: {
            ticketId: ticket.id,
            userId: user.id,
            message: String(message),
          },
        });

        await prisma.supportTicket.update({
          where: { id: ticket.id },
          data: { status: "OPEN", updatedAt: new Date() },
        });

        return {
          content: [
            {
              type: "text",
              text: `Reply sent to Ticket #${ticket.ticketId}. Status set to OPEN.`,
            },
          ],
        };
      }

      // ══════════════════════════════════════════════════════
      // 9. EMAIL & SMTP RELAY
      // ══════════════════════════════════════════════════════
      case "masdika_list_email_services": {
        const [services, cfg] = await Promise.all([
          prisma.emailService.findMany({
            where: { userId: user.id, status: { not: "TERMINATED" } },
            include: {
              domains: { select: { id: true, domain: true, dnsVerified: true } },
              mailboxes: { select: { id: true, email: true, quotaMb: true, isSuspended: true } },
            },
            orderBy: { createdAt: "desc" },
          }),
          getSmtpRuntimeConfig(),
        ]);

        if (services.length === 0) {
          return { content: [{ type: "text", text: "You have no active Email & SMTP Relay services." }] };
        }

        const lines = services.map((s) => {
          const doms = s.domains.map((d) => `${d.domain} (ID: ${d.id}, DNS: ${d.dnsVerified ? "OK" : "Pending"})`).join(", ") || "None";
          const mbs = s.mailboxes.map((m) => `${m.email} (ID: ${m.id}, ${m.quotaMb} MB${m.isSuspended ? ", SUSPENDED" : ""})`).join(", ") || "None";
          return `- **#${s.id} ${s.name}** (${s.planName}) — Status: **${s.status}** • Limit: ${s.dailySendLimit}/day\n  - Domains: ${doms}\n  - Mailboxes: ${mbs}`;
        });

        return {
          content: [
            {
              type: "text",
              text: `### Email & SMTP Relay Services\n- **SMTP Host:** \`${cfg.smtpHost}:${cfg.smtpPort}\` (STARTTLS)\n- **IMAP Host:** \`${cfg.imapHost}:${cfg.imapPort}\` (SSL/TLS)\n\n${lines.join("\n")}`,
            },
          ],
        };
      }

      case "masdika_create_email_mailbox": {
        const serviceId = Number(args.serviceId);
        const domainId = Number(args.domainId);
        const localPart = typeof args.localPart === "string" ? args.localPart.trim().toLowerCase() : "";
        const password = typeof args.password === "string" ? args.password : "";

        if (!Number.isInteger(serviceId) || !Number.isInteger(domainId)) {
          return { content: [{ type: "text", text: "Valid serviceId and domainId are required." }], isError: true };
        }
        if (!/^[a-z0-9._-]{1,64}$/.test(localPart)) {
          return { content: [{ type: "text", text: "Invalid localPart (a-z, 0-9, dot, hyphen, underscore)." }], isError: true };
        }
        if (password.length < 8 || password.length > 128) {
          return { content: [{ type: "text", text: "Password must be 8-128 characters." }], isError: true };
        }

        let createdEmail: string | null = null;
        try {
          const created = await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId + 2000000})`;

            const service = await tx.emailService.findFirst({
              where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
              include: { mailboxes: true },
            });
            if (!service) throw new Error("Email service not found");
            if (service.status !== "RUNNING") throw new Error("Service must be RUNNING to create mailboxes.");
            if (service.mailboxes.length >= service.maxMailboxes) {
              throw new Error(`Mailbox limit reached (${service.maxMailboxes} max).`);
            }

            const plan = await tx.plan.findFirst({
              where: { name: service.planName, service: "EMAIL_SMTP" },
              select: { limits: true },
            });
            const { resolveEmailPlanStorageMb } = await import('@/lib/email-service-plans');
            const planStorageMb = resolveEmailPlanStorageMb(
              service.planName,
              null,
              service.storageGb,
              plan?.limits
            );
            const quotaMb = planStorageMb;

            for (const existingMb of service.mailboxes) {
              if ((existingMb.quotaMb || 0) !== planStorageMb) {
                const existingPass = decryptDeterministic(existingMb.passwordEnc) || existingMb.passwordEnc;
                await provisionMailboxOnNode({
                  email: existingMb.email,
                  password: existingPass,
                  quotaMb: planStorageMb,
                  disableStrictFromCheck: existingMb.disableStrictFromCheck,
                  discardIncoming: existingMb.discardIncoming,
                });
                await tx.emailMailbox.update({ where: { id: existingMb.id }, data: { quotaMb: planStorageMb } });
              }
            }

            const dom = await tx.emailDomain.findFirst({
              where: { id: domainId, OR: [{ serviceId, userId: user.id }, { domain: DEFAULT_SHARED_MAIL_DOMAIN }] },
            });
            if (!dom) throw new Error("Domain not found");

            const email = `${localPart}@${dom.domain}`;
            const exists = await tx.emailMailbox.findUnique({ where: { email } });
            if (exists) throw new Error("Mailbox address already exists.");

            await provisionMailboxOnNode({ email, password, quotaMb });
            createdEmail = email;

            return tx.emailMailbox.create({
              data: {
                serviceId,
                domainId: dom.id,
                userId: user.id,
                localPart,
                email,
                passwordEnc: encryptDeterministic(password),
                quotaMb,
                isActive: true,
                isSuspended: false,
              },
            });
          });

          return {
            content: [
              {
                type: "text",
                text: `Mailbox **${created.email}** (ID: ${created.id}) created with **${created.quotaMb} MB** quota.`,
              },
            ],
          };
        } catch (err: any) {
          if (createdEmail) await deleteMailboxOnNode(createdEmail).catch(() => {});
          return { content: [{ type: "text", text: `Error: ${err?.message || "Failed to create mailbox"}` }], isError: true };
        }
      }

      case "masdika_delete_email_mailbox": {
        const serviceId = Number(args.serviceId);
        const mailboxId = Number(args.mailboxId);
        const mb = await prisma.emailMailbox.findFirst({
          where: { id: mailboxId, serviceId, userId: user.id },
          include: { service: { select: { status: true } } },
        });
        if (!mb) return { content: [{ type: "text", text: "Mailbox not found." }], isError: true };
        if (mb.service.status !== "RUNNING") {
          return { content: [{ type: "text", text: `Service is ${mb.service.status}. Must be RUNNING.` }], isError: true };
        }
        await deleteMailboxOnNode(mb.email).catch(() => {});
        await prisma.emailMailbox.delete({ where: { id: mb.id } });
        return { content: [{ type: "text", text: `Mailbox **${mb.email}** deleted.` }] };
      }

      case "masdika_send_email": {
        const fromEmail = typeof args.from === "string" ? args.from.trim().toLowerCase() : "";
        const mb = await prisma.emailMailbox.findFirst({
          where: { email: fromEmail, userId: user.id },
          include: { service: true },
        });
        if (!mb) return { content: [{ type: "text", text: `Mailbox '${fromEmail}' not found.` }], isError: true };
        if (mb.isSuspended || mb.service.status !== "RUNNING") {
          return { content: [{ type: "text", text: `Service '${mb.service.name}' is ${mb.service.status}. Sending disabled.` }], isError: true };
        }

        const cleanHdr = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
        const parseList = (v: unknown) =>
          String(v || "")
            .split(",")
            .map((x) => cleanHdr(x))
            .filter(Boolean);

        const to = parseList(args.to);
        const cc = parseList(args.cc);
        const bcc = parseList(args.bcc);
        if (to.length + cc.length + bcc.length === 0) {
          return { content: [{ type: "text", text: "At least one recipient ('to') is required." }], isError: true };
        }
        if (to.length + cc.length + bcc.length > 50) {
          return { content: [{ type: "text", text: "Maximum 50 recipients per email." }], isError: true };
        }

        const dailyLimit = Math.max(1, Number(mb.service.dailySendLimit) || 300);
        const ok = await checkRateLimit("EMAIL_DAILY_SEND", `svc:${mb.serviceId}`, dailyLimit, 86400);
        if (!ok) {
          return { content: [{ type: "text", text: `Daily send limit (${dailyLimit}/day) reached.` }], isError: true };
        }

        const subject = cleanHdr(String(args.subject || "(No Subject)"));
        const text = args.text ? String(args.text) : undefined;
        const html = args.html ? String(args.html) : undefined;
        if (!text && !html) {
          return { content: [{ type: "text", text: "Provide 'text' or 'html' body." }], isError: true };
        }

        const res = await sendMailViaNode({
          from: mb.email,
          fromName: args.fromName ? cleanHdr(String(args.fromName)).slice(0, 100) : undefined,
          to,
          cc,
          bcc,
          subject,
          text,
          html,
          authUser: mb.email,
        });

        return {
          content: [
            {
              type: "text",
              text: `Email sent from **${mb.email}** to ${to.join(", ")}.\n- **Status:** ${res.status}\n- **Message-ID:** ${res.messageId || "N/A"}`,
            },
          ],
        };
      }

      case "masdika_get_email_delivery_logs": {
        const serviceId = Number(args.serviceId);
        const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
        const svc = await prisma.emailService.findFirst({
          where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
          select: { id: true, name: true },
        });
        if (!svc) return { content: [{ type: "text", text: "Email service not found." }], isError: true };

        const logs = await prisma.emailDeliveryLog.findMany({
          where: { serviceId: svc.id, userId: user.id },
          orderBy: { eventTime: "desc" },
          take: limit,
        });
        if (logs.length === 0) {
          return { content: [{ type: "text", text: `No delivery logs found for ${svc.name}.` }] };
        }
        const formatted = logs
          .map((l) => `- [${new Date(l.eventTime).toISOString()}] **${l.type}** ${l.sender} → ${l.recipient} (${l.code || "OK"}: ${l.message || "Delivered"})`)
          .join("\n");
        return { content: [{ type: "text", text: `### Delivery Logs (${svc.name})\n${formatted}` }] };
      }

      // ══════════════════════════════════════════════════════
      // 10. WHATSAPP OTP GATEWAY
      // ══════════════════════════════════════════════════════
      case "masdika_list_whatsapp_plans": {
        const dynamicWaPlans = await getDynamicWaPlans();
        const rows = dynamicWaPlans.map(
          (p) =>
            `- **${p.name}** (\`${p.id}\`) — **${formatRupiah(p.monthlyPrice)}/mo** (${formatRupiah(p.hourlyRate)}/hr PAYG) • ${p.maxDevices} Devices • ${p.dailySendLimit.toLocaleString("id-ID")} msgs/day`
        );
        return {
          content: [{ type: "text", text: `### Official WhatsApp OTP Gateway Plans\n${rows.join("\n")}` }],
        };
      }

      case "masdika_list_whatsapp_services": {
        const services = await prisma.whatsAppService.findMany({
          where: { userId: user.id, status: { not: "TERMINATED" } },
          include: {
            sessions: {
              select: {
                id: true,
                label: true,
                phone: true,
                pushName: true,
                status: true,
                simulateTyping: true,
                webhookUrl: true,
              },
              orderBy: { createdAt: "desc" },
            },
          },
          orderBy: { createdAt: "desc" },
        });

        if (services.length === 0) {
          return { content: [{ type: "text", text: "You have no active WhatsApp OTP Gateway services." }] };
        }

        const blocks = await Promise.all(
          services.map(async (s) => {
            const usedToday = await getWaDailyUsedCount(prisma, s.id).catch(() => 0);
            const sessLines =
              s.sessions.length > 0
                ? s.sessions
                    .map(
                      (d) =>
                        `  - Session #${d.id} **${d.label}**: Status **${d.status}**${d.phone ? ` (+${d.phone})` : ""} • Typing: ${d.simulateTyping ? "ON" : "OFF"}${d.webhookUrl ? ` • Webhook: ${d.webhookUrl}` : ""}`
                    )
                    .join("\n")
                : "  - No paired devices yet.";
            return `- **#${s.id} ${s.name}** (${s.planName}, ${s.billingMode}) — Status: **${s.status}** • Today: ${usedToday}/${s.dailySendLimit} • Devices: ${s.sessions.length}/${s.maxDevices}\n  - Studio Brand: \`${s.defaultBrandName || "Masdika Cloud"}\` • Banner: ${s.defaultBannerUrl ? "Custom/Configured" : "None"} • Keyword Auto-Reply: ${s.autoReplyEnabled ? "ON" : "OFF"} • AI Bot: ${s.aiAutoReplyEnabled ? `ON (${s.aiProvider}/${s.aiModel || "default"})` : "OFF"}\n${sessLines}`;
          })
        );

        return {
          content: [{ type: "text", text: `### WhatsApp OTP Gateway Services\n${blocks.join("\n")}` }],
        };
      }

      case "masdika_create_whatsapp_service": {
        const cfg = await getWaGatewayRuntimeConfig();
        if (!cfg.configured) {
          return { content: [{ type: "text", text: "WhatsApp OTP Gateway is currently disabled or not configured." }], isError: true };
        }

        const cleanName = String(args.name || "").replace(/[^\w\s-]/g, "").trim().slice(0, 60);
        if (cleanName.length < 2) {
          return { content: [{ type: "text", text: "Gateway name must be at least 2 characters." }], isError: true };
        }

        const plan = await getDynamicWaPlanByIdOrName(String(args.planId || ""));
        if (args.billingMode && String(args.billingMode).trim().toUpperCase() !== "PAYG") {
          return { content: [{ type: "text", text: "Monthly billing is discontinued. All services use Pay-As-You-Go (PAYG) hourly billing." }], isError: true };
        }
        const billingMode = "PAYG";
        const upfrontCost = plan.hourlyRate;
        const terminationDate = null;

        const created = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;
          const dbUserBal = await tx.user.findUnique({ where: { id: user.id }, select: { balance: true } });
          await assertSufficientCommitmentBalance({
            userId: user.id,
            userBalance: dbUserBal?.balance || 0,
            newServiceMonthly: plan.monthlyPrice,
            serviceName: `WhatsApp OTP Gateway (${plan.name})`,
            tx,
          });

          const dec = await tx.user.updateMany({
            where: { id: user.id, balance: { gte: upfrontCost } },
            data: { balance: { decrement: upfrontCost } },
          });
          if (dec.count === 0) throw new Error("Insufficient balance for this order.");

          const svc = await tx.whatsAppService.create({
            data: {
              userId: user.id,
              name: cleanName,
              planName: plan.name,
              maxDevices: plan.maxDevices,
              dailySendLimit: plan.dailySendLimit,
              billingMode,
              monthlyPrice: plan.monthlyPrice,
              hourlyRate: plan.hourlyRate,
              accumulatedCost: billingMode === "PAYG" ? plan.hourlyRate : 0,
              lastBilledAt: new Date(),
              status: "RUNNING",
              terminationDate,
              node: "whatsmeow-k3s",
            },
          });

          await createServiceOrderInvoice(tx, {
            userId: user.id,
            serviceIdField: "whatsappServiceId",
            serviceId: svc.id,
            type: "WHATSAPP_OTP",
            amount: upfrontCost,
            billingMode,
            serviceName: svc.name,
            extraDetails: {
              planName: svc.planName,
              maxDevices: svc.maxDevices,
              dailySendLimit: svc.dailySendLimit,
              billingMode,
            },
          });

          const latestInvoice = await tx.invoice.findFirst({
            where: { userId: user.id, type: "WHATSAPP_OTP" },
            orderBy: { id: "desc" },
            select: { invoiceNumber: true },
          });
          return { svc, invoiceNumber: latestInvoice?.invoiceNumber || `INV-PAYG-${svc.id}` };
        });

        try {
          const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, name: true } });
          if (dbUser) {
            const email = decryptDeterministic(dbUser.email) || dbUser.email;
            const name = decryptDeterministic(dbUser.name) || dbUser.name || "Customer";
            await Promise.allSettled([
              sendCustomerPaymentSuccessEmail({
                toEmail: email,
                customerName: name,
                type: "SUBSCRIPTION",
                planName: created.svc.planName,
                serviceName: `WhatsApp OTP Gateway - ${created.svc.name}`,
                amount: upfrontCost,
                invoiceNumber: created.invoiceNumber,
                billingMode: created.svc.billingMode,
              }),
              sendAdminNewOrderEmail({
                customerName: name,
                customerEmail: email,
                type: "SUBSCRIPTION",
                planName: created.svc.planName,
                serviceName: `WhatsApp OTP Gateway - ${created.svc.name}`,
                amount: upfrontCost,
                paymentMethod: "Account Balance",
                invoiceNumber: created.invoiceNumber,
              }),
            ]);
          }
        } catch {}

        return {
          content: [
            {
              type: "text",
              text: `WhatsApp OTP Gateway **#${created.svc.id} ${created.svc.name}** provisioned on **${plan.name}** (${billingMode}, ${plan.maxDevices} devices, ${plan.dailySendLimit}/day). Invoice: \`${created.invoiceNumber}\`.`,
            },
          ],
        };
      }

      case "masdika_upgrade_whatsapp_service": {
        const serviceId = Number(args.serviceId);
        const planInput = String(args.planId || "").trim().toLowerCase();
        const targetPlan = await findStrictDynamicWaPlan(planInput);
        if (!Number.isFinite(serviceId) || !targetPlan) {
          return { content: [{ type: "text", text: "Valid serviceId and target planId are required." }], isError: true };
        }

        const updated = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${user.id})`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId + 7800000})`;

          const waService = await tx.whatsAppService.findFirst({
            where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
            include: { _count: { select: { sessions: true } } },
          });
          if (!waService) throw new Error("WhatsApp service not found.");
          if (waService.status === "SUSPENDED") throw new Error("Suspended services cannot be upgraded. Top up first.");
          if (waService.planName.toLowerCase() === targetPlan.name.toLowerCase()) throw new Error("Service is already on this plan.");
          if (targetPlan.maxDevices < waService._count.sessions) {
            throw new Error(`Cannot switch to ${targetPlan.name} (${targetPlan.maxDevices} devices) with ${waService._count.sessions} paired devices.`);
          }

          const usedToday = await getWaDailyUsedCount(tx, waService.id);
          if (targetPlan.dailySendLimit < usedToday) {
            throw new Error(`Cannot downgrade below today's usage (${usedToday} sent).`);
          }

          const currentMonthly = waService.monthlyPrice || Math.round((waService.hourlyRate || 0) * 730);
          const diffMonthly = targetPlan.monthlyPrice - currentMonthly;
          const diffHourly = Math.max(0, targetPlan.hourlyRate - (waService.hourlyRate || 0));

          const owner = await tx.user.findUnique({ where: { id: user.id }, select: { balance: true } });
          if (!owner) throw new Error("User not found.");

          if (diffMonthly > 0) {
            const commitment = await getUserServicesCommitment(user.id, tx);
            const requiredBalance = commitment.totalMonthly - currentMonthly + targetPlan.monthlyPrice;
            if (owner.balance < requiredBalance) {
              throw new Error(`Insufficient balance for upgrade commitment (need ${formatRupiah(requiredBalance)}).`);
            }
          }

          const extraCharge = waService.billingMode === "MONTHLY" ? Math.max(0, diffMonthly) : diffHourly;
          if (extraCharge > 0) {
            const dec = await tx.user.updateMany({
              where: { id: user.id, balance: { gte: extraCharge } },
              data: { balance: { decrement: extraCharge } },
            });
            if (dec.count === 0) throw new Error("Insufficient balance for upgrade.");
          }

          const nextSvc = await tx.whatsAppService.update({
            where: { id: waService.id },
            data: {
              planName: targetPlan.name,
              maxDevices: targetPlan.maxDevices,
              dailySendLimit: targetPlan.dailySendLimit,
              monthlyPrice: targetPlan.monthlyPrice,
              hourlyRate: targetPlan.hourlyRate,
              ...(waService.billingMode !== "MONTHLY" && extraCharge > 0 ? { accumulatedCost: { increment: extraCharge } } : {}),
            },
          });

          if (waService.billingMode !== "MONTHLY" && extraCharge > 0) {
            await upsertPaygRunningInvoice(tx, {
              userId: user.id,
              type: "WHATSAPP_OTP",
              serviceIdField: "whatsappServiceId",
              serviceId: waService.id,
              amountToAdd: extraCharge,
              serviceName: waService.name,
              fallbackAmount: nextSvc.accumulatedCost,
              extraDetails: {
                name: waService.name,
                planName: targetPlan.name,
                maxDevices: targetPlan.maxDevices,
                dailySendLimit: targetPlan.dailySendLimit,
              },
            });
          }

          return nextSvc;
        });

        return {
          content: [
            {
              type: "text",
              text: `Gateway **#${updated.id} ${updated.name}** updated to **${updated.planName}** (${updated.maxDevices} devices, ${updated.dailySendLimit}/day).`,
            },
          ],
        };
      }

      case "masdika_delete_whatsapp_service": {
        const serviceId = Number(args.serviceId);
        const service = await prisma.whatsAppService.findFirst({
          where: { id: serviceId, userId: user.id },
          include: { sessions: true },
        });
        if (!service) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };

        for (const sess of service.sessions) {
          await deleteWaSessionOnNode(sess.sessionKey).catch(() => {});
        }
        await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl).catch(() => {});
        await prisma.$transaction([
          prisma.whatsAppSession.deleteMany({ where: { serviceId: service.id } }),
          prisma.whatsAppService.update({
            where: { id: service.id },
            data: { status: "TERMINATED", terminationDate: new Date() },
          }),
        ]);

        return { content: [{ type: "text", text: `WhatsApp OTP Gateway **#${service.id} ${service.name}** terminated.` }] };
      }

      case "masdika_update_whatsapp_studio": {
        const serviceId = Number(args.serviceId);
        const service = await prisma.whatsAppService.findFirst({ where: { id: serviceId, userId: user.id } });
        if (!service) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };

        let defaultBannerUrl: string | null | undefined = undefined;
        if (args.defaultBannerUrl !== undefined) {
          const raw = String(args.defaultBannerUrl || "").trim();
          if (!raw) {
            await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl).catch(() => {});
            defaultBannerUrl = null;
          } else if (raw.startsWith("data:image/")) {
            const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
            if (!match) return { content: [{ type: "text", text: "Invalid base64 image format." }], isError: true };
            const buffer = Buffer.from(match[2], "base64");
            if (buffer.length > 2 * 1024 * 1024) return { content: [{ type: "text", text: "Banner image exceeds 2 MB limit." }], isError: true };
            const objectKey = await uploadWhatsAppBannerToRustFS({ serviceId: service.id, buffer, contentType: match[1] });
            if (service.defaultBannerUrl && service.defaultBannerUrl !== `rustfs://${objectKey}`) {
              await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl).catch(() => {});
            }
            defaultBannerUrl = `rustfs://${objectKey}`;
          } else {
            await validateClusterOrStorageEndpoint(raw, "Banner URL");
            if (service.defaultBannerUrl?.startsWith("rustfs://")) {
              await deleteWhatsAppBannerFromRustFS(service.defaultBannerUrl).catch(() => {});
            }
            defaultBannerUrl = raw;
          }
        }

        const updated = await prisma.whatsAppService.update({
          where: { id: service.id },
          data: {
            ...(args.defaultBrandName !== undefined
              ? { defaultBrandName: String(args.defaultBrandName || "").trim().slice(0, 80) || "Masdika Cloud" }
              : {}),
            ...(defaultBannerUrl !== undefined ? { defaultBannerUrl } : {}),
            ...(args.defaultFooterText !== undefined
              ? { defaultFooterText: String(args.defaultFooterText || "").trim().slice(0, 300) }
              : {}),
            ...(args.defaultCopyLabel !== undefined
              ? { defaultCopyLabel: String(args.defaultCopyLabel || "").trim().slice(0, 40) || "Salin OTP" }
              : {}),
          },
        });

        return {
          content: [
            {
              type: "text",
              text: `Updated OTP Studio defaults for **${updated.name}** (Brand: \`${updated.defaultBrandName}\`, Banner: ${updated.defaultBannerUrl ? "Configured" : "None"}).`,
            },
          ],
        };
      }

      case "masdika_manage_whatsapp_session": {
        const serviceId = Number(args.serviceId);
        const action = String(args.action || "").trim();
        const service = await prisma.whatsAppService.findFirst({
          where: { id: serviceId, userId: user.id, status: { not: "TERMINATED" } },
          include: { sessions: true },
        });
        if (!service) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };

        if (action === "status") {
          const synced = await Promise.all(
            service.sessions.map(async (s) => {
              try {
                const live = await getWaSessionStatusOnNode(s.sessionKey);
                const ns = live?.session;
                if (ns) {
                  await prisma.whatsAppSession
                    .update({
                      where: { id: s.id },
                      data: { status: ns.status || s.status, phone: ns.phone || s.phone, pushName: ns.pushName || s.pushName },
                    })
                    .catch(() => {});
                  return `- **#${s.id} ${s.label}**: **${ns.status || s.status}**${ns.phone ? ` (+${ns.phone})` : ""}${ns.pairingCode ? ` • Pairing Code: \`${ns.pairingCode}\`` : ""}${ns.qrCode ? " • QR Ready" : ""}`;
                }
              } catch {}
              return `- **#${s.id} ${s.label}**: **${s.status}**`;
            })
          );
          return { content: [{ type: "text", text: synced.length ? synced.join("\n") : "No sessions found." }] };
        }

        if (action === "create") {
          if (service.status !== "RUNNING") return { content: [{ type: "text", text: `Service is ${service.status}. Must be RUNNING.` }], isError: true };
          const label = String(args.label || `Device ${service.sessions.length + 1}`).trim().slice(0, 60);
          const pairingPhone = args.pairingPhone ? String(args.pairingPhone).trim() : undefined;
          const sessionKey = `wa_${service.id}_${crypto.randomBytes(6).toString("hex")}`;
          const webhookSecret = crypto.randomBytes(16).toString("hex");

          const dbSession = await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(${service.id + 7700000})`;
            const count = await tx.whatsAppSession.count({ where: { serviceId: service.id } });
            if (count >= service.maxDevices) throw new Error(`Device limit reached (${service.maxDevices} max).`);
            return tx.whatsAppSession.create({
              data: { serviceId: service.id, userId: user.id, sessionKey, label, status: "QR_PENDING", webhookSecret },
            });
          });

          try {
            const nodeRes = await connectWaSessionOnNode(sessionKey, { label, webhookSecret, pairingPhone });
            const ns = nodeRes.session;
            return {
              content: [
                {
                  type: "text",
                  text: `Session **#${dbSession.id} ${dbSession.label}** created (Status: **${ns?.status || "QR_PENDING"}**).${ns?.pairingCode ? `\n- **8-Digit Pairing Code:** \`${ns.pairingCode}\`` : "\n- Scan QR from your Masdika Dashboard."}`,
                },
              ],
            };
          } catch (err: any) {
            await prisma.whatsAppSession.delete({ where: { id: dbSession.id } }).catch(() => {});
            throw err;
          }
        }

        const sessionId = Number(args.sessionId);
        const sess = service.sessions.find((s) => s.id === sessionId);
        if (!sess) return { content: [{ type: "text", text: "Valid sessionId is required for this action." }], isError: true };

        if (action === "reconnect") {
          const res = await connectWaSessionOnNode(sess.sessionKey, {
            label: sess.label,
            webhookUrl: sess.webhookUrl || undefined,
            webhookSecret: sess.webhookSecret || undefined,
            pairingPhone: args.pairingPhone ? String(args.pairingPhone) : undefined,
          });
          return {
            content: [
              {
                type: "text",
                text: `Session **#${sess.id}** reconnecting (Status: **${res.session?.status || "QR_PENDING"}**)${res.session?.pairingCode ? ` • Pairing Code: \`${res.session.pairingCode}\`` : ""}.`,
              },
            ],
          };
        }
        if (action === "resume") {
          await resumeWaSessionOnNode(sess.sessionKey);
          return { content: [{ type: "text", text: `Session **#${sess.id}** resumed.` }] };
        }
        if (action === "logout") {
          await logoutWaSessionOnNode(sess.sessionKey);
          await prisma.whatsAppSession.update({ where: { id: sess.id }, data: { status: "LOGGED_OUT", phone: null } });
          return { content: [{ type: "text", text: `Session **#${sess.id}** logged out.` }] };
        }
        if (action === "delete") {
          await deleteWaSessionOnNode(sess.sessionKey).catch(() => {});
          await prisma.whatsAppSession.delete({ where: { id: sess.id } });
          return { content: [{ type: "text", text: `Session **#${sess.id}** permanently deleted.` }] };
        }
        if (action === "update_webhook") {
          let webhookUrl = sess.webhookUrl;
          if (args.webhookUrl !== undefined) {
            const raw = String(args.webhookUrl || "").trim();
            if (!raw) webhookUrl = null;
            else {
              await validateClusterOrStorageEndpoint(raw, "Webhook URL");
              webhookUrl = raw;
            }
          }
          const webhookSecret = args.webhookSecret !== undefined ? String(args.webhookSecret || "").trim().slice(0, 128) || sess.webhookSecret : sess.webhookSecret;
          const simulateTyping = args.simulateTyping !== undefined ? Boolean(args.simulateTyping) : sess.simulateTyping;
          const label = args.label !== undefined ? String(args.label || "").trim().slice(0, 60) || sess.label : sess.label;

          await updateWaWebhookOnNode(sess.sessionKey, {
            label,
            webhookUrl: webhookUrl || "",
            webhookSecret: webhookSecret || "",
          }).catch(() => {});

          await prisma.whatsAppSession.update({
            where: { id: sess.id },
            data: { label, webhookUrl, webhookSecret, simulateTyping },
          });
          return { content: [{ type: "text", text: `Updated session **#${sess.id} ${label}** (Typing: ${simulateTyping ? "ON" : "OFF"}, Webhook: ${webhookUrl || "None"}).` }] };
        }

        return { content: [{ type: "text", text: `Unknown session action: ${action}` }], isError: true };
      }

      case "masdika_send_whatsapp_otp":
      case "masdika_send_whatsapp_message": {
        const serviceId = Number(args.serviceId);
        const to = String(args.to || "").trim();
        if (!Number.isFinite(serviceId) || !to) {
          return { content: [{ type: "text", text: "Valid serviceId and recipient 'to' are required." }], isError: true };
        }

        const service = await prisma.whatsAppService.findFirst({
          where: { id: serviceId, userId: user.id },
          include: { sessions: true },
        });
        if (!service) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };
        if (service.status !== "RUNNING") return { content: [{ type: "text", text: `Service is ${service.status}. Sending disabled.` }], isError: true };

        const reqSessId = Number(args.sessionId);
        const sess = service.sessions.find((s) => (reqSessId ? s.id === reqSessId : s.status === "CONNECTED"));
        if (!sess) return { content: [{ type: "text", text: "No connected WhatsApp device found for this gateway." }], isError: true };

        const isOtp = toolName === "masdika_send_whatsapp_otp";
        const otpCode = isOtp ? String(args.otpCode || Math.floor(100000 + Math.random() * 900000)) : undefined;
        const finalText = isOtp
          ? buildBrandedOtpText({
              otpCode: otpCode!,
              brandName: args.brandName ?? service.defaultBrandName,
              footerText: args.footerText ?? service.defaultFooterText,
              customMessage: args.message ? String(args.message) : undefined,
            })
          : String(args.message || "");

        const useBanner = isOtp ? args.useDefaultBanner !== false : false;
        let mediaOrBanner: string | undefined = args.mediaUrl ? String(args.mediaUrl) : useBanner && service.defaultBannerUrl ? service.defaultBannerUrl : undefined;
        if (mediaOrBanner && mediaOrBanner.startsWith("rustfs://")) {
          const file = await readWhatsAppBannerFromRustFS(mediaOrBanner.replace(/^rustfs:\/\//, ""));
          mediaOrBanner = file ? `data:${file.contentType};base64,${file.buffer.toString("base64")}` : undefined;
        }
        const isDataUri = typeof mediaOrBanner === "string" && mediaOrBanner.startsWith("data:");
        const messageType = isOtp ? "OTP" : args.location ? "LOCATION" : args.contact ? "CONTACT" : mediaOrBanner ? "IMAGE" : "TEXT";

        const reservation = await reserveWaDailyQuota({
          serviceId: service.id,
          sessionId: sess.id,
          userId: user.id,
          recipient: to,
          messageType,
          preview: finalText,
          dailyLimit: Math.max(1, Number(service.dailySendLimit) || 300),
          requestedCount: 1,
        });

        try {
          const res = await sendWaMessageOnNode(sess.sessionKey, {
            to,
            text: finalText,
            caption: finalText,
            ...(isDataUri ? { mediaBase64: mediaOrBanner } : mediaOrBanner ? { mediaUrl: mediaOrBanner } : {}),
            mimeType: args.mimeType ? String(args.mimeType) : undefined,
            filename: args.filename ? String(args.filename) : undefined,
            location: args.location || undefined,
            contact: args.contact || undefined,
            simulateTyping: args.simulateTyping ?? sess.simulateTyping,
          });
          await prisma.whatsAppDeliveryLog.update({
            where: { id: reservation.logId },
            data: { status: "SENT", messageId: res.data?.messageId || null },
          });
          return {
            content: [
              {
                type: "text",
                text: `WhatsApp ${messageType} sent to **${to}** via **${sess.label}**.${otpCode ? ` OTP: \`${otpCode}\`.` : ""} Message ID: \`${res.data?.messageId || "N/A"}\`.`,
              },
            ],
          };
        } catch (err: any) {
          await prisma.whatsAppDeliveryLog.update({ where: { id: reservation.logId }, data: { status: "FAILED", error: err?.message || "Send failed" } }).catch(() => {});
          throw err;
        }
      }

      case "masdika_send_whatsapp_bulk": {
        const serviceId = Number(args.serviceId);
        const recipients = Array.isArray(args.recipients) ? args.recipients.map(String).filter(Boolean) : [];
        if (!Number.isFinite(serviceId) || recipients.length === 0 || recipients.length > 250) {
          return { content: [{ type: "text", text: "Provide valid serviceId and 1-250 recipients." }], isError: true };
        }

        const service = await prisma.whatsAppService.findFirst({ where: { id: serviceId, userId: user.id }, include: { sessions: true } });
        if (!service) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };
        if (service.status !== "RUNNING") return { content: [{ type: "text", text: `Service is ${service.status}.` }], isError: true };

        const reqSessId = Number(args.sessionId);
        const sess = service.sessions.find((s) => (reqSessId ? s.id === reqSessId : s.status === "CONNECTED"));
        if (!sess) return { content: [{ type: "text", text: "No connected WhatsApp device found." }], isError: true };

        const reservation = await reserveWaDailyQuota({
          serviceId: service.id,
          sessionId: sess.id,
          userId: user.id,
          recipient: `${recipients.length} recipients (Bulk)`,
          messageType: "BULK",
          preview: String(args.message || ""),
          dailyLimit: Math.max(1, Number(service.dailySendLimit) || 300),
          requestedCount: recipients.length,
        });

        try {
          const res = await sendWaBulkOnNode(sess.sessionKey, {
            recipients,
            message: String(args.message || ""),
            mediaUrl: args.mediaUrl ? String(args.mediaUrl) : undefined,
            mimeType: args.mimeType ? String(args.mimeType) : undefined,
            filename: args.filename ? String(args.filename) : undefined,
            simulateTyping: args.simulateTyping ?? sess.simulateTyping,
          });
          await prisma.whatsAppDeliveryLog.update({
            where: { id: reservation.logId },
            data: { status: "QUEUED", recipient: `${res.queued} recipients (Bulk)` },
          });
          return { content: [{ type: "text", text: `Queued **${res.queued}** WhatsApp bulk messages (Queue depth: ${res.queueDepth}).` }] };
        } catch (err: any) {
          await prisma.whatsAppDeliveryLog.update({ where: { id: reservation.logId }, data: { status: "FAILED", error: err?.message || "Bulk send failed" } }).catch(() => {});
          throw err;
        }
      }

      case "masdika_check_whatsapp_numbers": {
        const serviceId = Number(args.serviceId);
        const phones = Array.isArray(args.phones) ? args.phones.map(String).filter(Boolean).slice(0, 100) : [];
        if (!Number.isFinite(serviceId) || phones.length === 0) {
          return { content: [{ type: "text", text: "Provide valid serviceId and at least one phone number." }], isError: true };
        }
        const service = await prisma.whatsAppService.findFirst({ where: { id: serviceId, userId: user.id }, include: { sessions: true } });
        if (!service) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };
        const reqSessId = Number(args.sessionId);
        const sess = service.sessions.find((s) => (reqSessId ? s.id === reqSessId : s.status === "CONNECTED"));
        if (!sess) return { content: [{ type: "text", text: "No connected WhatsApp device found." }], isError: true };

        const res = await checkWaNumberOnNode(sess.sessionKey, { phones });
        const lines = (res.results || []).map((r: any) => `- \`${r.query}\`: **${r.registered ? "REGISTERED" : "NOT ON WA"}**${r.jid ? ` (${r.jid})` : ""}`);
        return { content: [{ type: "text", text: `### WhatsApp Number Verification\n${lines.join("\n")}` }] };
      }

      case "masdika_list_whatsapp_groups": {
        const serviceId = Number(args.serviceId);
        const service = await prisma.whatsAppService.findFirst({ where: { id: serviceId, userId: user.id }, include: { sessions: true } });
        if (!service) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };
        const reqSessId = Number(args.sessionId);
        const sess = service.sessions.find((s) => (reqSessId ? s.id === reqSessId : s.status === "CONNECTED"));
        if (!sess) return { content: [{ type: "text", text: "No connected WhatsApp device found." }], isError: true };

        const res = await getWaGroupsOnNode(sess.sessionKey);
        const groups = res.groups || [];
        if (groups.length === 0) return { content: [{ type: "text", text: "No joined WhatsApp groups found." }] };
        const lines = groups.map((g: any) => `- **${g.name}** — \`${g.id}\``);
        return { content: [{ type: "text", text: `### Joined WhatsApp Groups (${groups.length})\n${lines.join("\n")}` }] };
      }

      case "masdika_get_whatsapp_logs": {
        const serviceId = Number(args.serviceId);
        const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
        const svc = await prisma.whatsAppService.findFirst({ where: { id: serviceId, userId: user.id }, select: { id: true, name: true } });
        if (!svc) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };

        const logs = await prisma.whatsAppDeliveryLog.findMany({
          where: { serviceId: svc.id },
          include: { session: { select: { label: true } } },
          orderBy: { eventTime: "desc" },
          take: limit,
        });
        if (logs.length === 0) return { content: [{ type: "text", text: `No WhatsApp delivery logs found for ${svc.name}.` }] };
        const formatted = logs
          .map((l) => `- [${new Date(l.eventTime).toISOString()}] **${l.status}** (${l.messageType}) → ${l.recipient} via ${l.session?.label || "Gateway"}${l.error ? ` (Error: ${l.error})` : ""}`)
          .join("\n");
        return { content: [{ type: "text", text: `### WhatsApp Delivery Logs (${svc.name})\n${formatted}` }] };
      }

      case "masdika_configure_whatsapp_autoreply": {
        const serviceId = Number(args.serviceId);
        const svc = await prisma.whatsAppService.findFirst({
          where: { id: serviceId, userId: user.id },
          include: { sessions: true },
        });
        if (!svc) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };

        const { ensureBuiltInAutoReplyWebhooks, parseWaKnowledgeBase, sanitizeWaGroupConfig, sanitizeWaKnowledgeBase } = await import("@/lib/whatsapp-ai");
        const { validateClusterOrStorageEndpoint } = await import("@/lib/ssrf");

        let autoReplyRulesJson: string | undefined;
        if (args.autoReplyRules !== undefined) {
          if (!Array.isArray(args.autoReplyRules)) {
            return { content: [{ type: "text", text: "autoReplyRules must be an array." }], isError: true };
          }
          const cleanRules = args.autoReplyRules
            .slice(0, 30)
            .filter((r: any) => r && typeof r === "object" && String(r.replyText || "").trim().length > 0)
            .map((r: any, idx: number) => ({
              id: String(r.id || `rule-${idx + 1}`).slice(0, 40),
              keyword: String(r.keyword || "").trim().slice(0, 120),
              matchType: ["EXACT", "CONTAINS", "STARTS_WITH", "ALL"].includes(String(r.matchType)) ? String(r.matchType) : "CONTAINS",
              replyText: String(r.replyText || "").trim().slice(0, 2000),
              enabled: r.enabled !== false,
            }));
          autoReplyRulesJson = JSON.stringify(cleanRules);
        }

        let aiBaseUrl: string | null | undefined;
        if (args.aiBaseUrl !== undefined) {
          const rawBase = String(args.aiBaseUrl || "").trim().slice(0, 300);
          if (!rawBase) {
            aiBaseUrl = null;
          } else {
            await validateClusterOrStorageEndpoint(rawBase, "AI API Base URL");
            aiBaseUrl = rawBase.replace(/\/+$/, "");
          }
        }

        let aiApiKeyUpdate: string | null | undefined;
        if (args.clearAiApiKey === true) {
          aiApiKeyUpdate = null;
        } else if (typeof args.aiApiKey === "string" && args.aiApiKey.trim().length > 0) {
          aiApiKeyUpdate = encryptDeterministic(args.aiApiKey.trim().slice(0, 500));
        }

        let aiKnowledgeJson: string | undefined;
        if (args.aiKnowledge !== undefined || args.groupConfig !== undefined) {
          const existingKb = parseWaKnowledgeBase(svc.aiKnowledgeJson);
          const baseInput =
            args.aiKnowledge !== undefined && typeof args.aiKnowledge === "object"
              ? args.aiKnowledge
              : existingKb;
          const mergedGroupConfig =
            args.groupConfig !== undefined
              ? sanitizeWaGroupConfig(args.groupConfig)
              : (args.aiKnowledge as any)?.groupConfig !== undefined
                ? sanitizeWaGroupConfig((args.aiKnowledge as any).groupConfig)
                : existingKb.groupConfig;
          const sanitized = sanitizeWaKnowledgeBase({
            ...baseInput,
            groupConfig: mergedGroupConfig,
          });
          const serialized = JSON.stringify(sanitized);
          if (serialized.length > 200_000) {
            return { content: [{ type: "text", text: "aiKnowledge exceeds 200 KB limit." }], isError: true };
          }
          aiKnowledgeJson = serialized;
        }

        const updated = await prisma.whatsAppService.update({
          where: { id: svc.id },
          data: {
            ...(args.autoReplyEnabled !== undefined ? { autoReplyEnabled: Boolean(args.autoReplyEnabled) } : {}),
            ...(args.autoReplyCooldown !== undefined
              ? { autoReplyCooldown: Math.min(3600, Math.max(0, Number.isFinite(Number(args.autoReplyCooldown)) ? Number(args.autoReplyCooldown) : 60)) }
              : {}),
            ...(autoReplyRulesJson !== undefined ? { autoReplyRules: autoReplyRulesJson } : {}),
            ...(args.aiAutoReplyEnabled !== undefined ? { aiAutoReplyEnabled: Boolean(args.aiAutoReplyEnabled) } : {}),
            ...(args.aiProvider !== undefined &&
            ["MASDIKA_AI", "CUSTOM_OPENAI", "GEMINI", "ANTHROPIC"].includes(String(args.aiProvider))
              ? { aiProvider: String(args.aiProvider) }
              : {}),
            ...(aiBaseUrl !== undefined ? { aiBaseUrl } : {}),
            ...(aiApiKeyUpdate !== undefined ? { aiApiKey: aiApiKeyUpdate } : {}),
            ...(args.aiModel !== undefined ? { aiModel: String(args.aiModel || "").trim().slice(0, 300) || "gpt-4o-mini" } : {}),
            ...(args.aiSystemPrompt !== undefined
              ? { aiSystemPrompt: String(args.aiSystemPrompt || "").trim().slice(0, 6000) || null }
              : {}),
            ...(args.aiTemperature !== undefined
              ? { aiTemperature: Math.min(1.5, Math.max(0, Number(args.aiTemperature) || 0.4)) }
              : {}),
            ...(args.aiMaxTokens !== undefined
              ? { aiMaxTokens: Math.min(2048, Math.max(64, Math.floor(Number(args.aiMaxTokens) || 500))) }
              : {}),
            ...(aiKnowledgeJson !== undefined ? { aiKnowledgeJson } : {}),
          },
        });

        if (updated.autoReplyEnabled || updated.aiAutoReplyEnabled) {
          await ensureBuiltInAutoReplyWebhooks(updated.id).catch(() => {});
        }

        return {
          content: [
            {
              type: "text",
              text: `Updated Auto-Reply & AI Bot for **${updated.name}** (#${updated.id}):\n- Keyword Auto-Reply: **${updated.autoReplyEnabled ? "ON" : "OFF"}** (Cooldown: ${updated.autoReplyCooldown}s)\n- AI Auto-Reply: **${updated.aiAutoReplyEnabled ? "ON" : "OFF"}** (${updated.aiProvider} / ${updated.aiModel || "default"})`,
            },
          ],
        };
      }

      case "masdika_test_whatsapp_ai": {
        const serviceId = Number(args.serviceId);
        const testMessage = String(args.message || "").trim();
        if (!testMessage) {
          return { content: [{ type: "text", text: "Test message is required." }], isError: true };
        }
        const svc = await prisma.whatsAppService.findFirst({
          where: { id: serviceId, userId: user.id },
        });
        if (!svc) return { content: [{ type: "text", text: "WhatsApp service not found." }], isError: true };

        const { generateWaAiReply, parseWaKnowledgeBase } = await import("@/lib/whatsapp-ai");
        const kb = parseWaKnowledgeBase(svc.aiKnowledgeJson);
        const history = Array.isArray(args.history)
          ? args.history
              .slice(-8)
              .filter((h: any) => h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string")
              .map((h: any) => ({ role: h.role as "user" | "assistant", content: String(h.content) }))
          : [];

        const result = await generateWaAiReply({
          userId: user.id,
          provider: String(args.aiProvider || svc.aiProvider || "CUSTOM_OPENAI"),
          baseUrl: svc.aiBaseUrl,
          encryptedApiKey: svc.aiApiKey,
          model: args.aiModel ? String(args.aiModel) : svc.aiModel,
          systemPrompt: args.aiSystemPrompt ? String(args.aiSystemPrompt) : svc.aiSystemPrompt,
          temperature: svc.aiTemperature,
          maxTokens: svc.aiMaxTokens,
          knowledgeBase: kb,
          history,
          incomingText: testMessage,
        });

        return {
          content: [
            {
              type: "text",
              text: `### WhatsApp AI Auto-Reply Simulation (${svc.name})\n- **Provider / Model:** ${result.provider} / \`${result.model}\`\n- **Retrieved KB Chunks:** ${result.retrievedCount}\n- **Reply:**\n\n${result.replyText}${result.mediaUrl ? `\n\n- **Matched Media:** ${result.mediaUrl}` : ""}`,
            },
          ],
        };
      }

      // ══════════════════════════════════════════════════════
      // 12. NAT VPS
      // ══════════════════════════════════════════════════════
      case "masdika_list_nat_vps": {
        const instances = await prisma.natVpsService.findMany({
          where: { userId: user.id, status: { not: "TERMINATED" } },
          include: { _count: { select: { portForwards: true } } },
          orderBy: { createdAt: "desc" },
        });
        if (instances.length === 0) {
          return { content: [{ type: "text", text: "No active NAT VPS instances found." }] };
        }
        const list = instances
          .map(
            (v) =>
              `- **#${v.id} ${v.name}** (${v.planName} | ${v.osTemplate})\n  - Status: \`${v.status}\` | SSH: \`${v.host || v.publicIp}:${v.sshPort}\` | Specs: ${v.cpuShares} vCPU, ${v.memoryMb} MB RAM, ${v.storageGb} GB Disk | Port Forwards: ${v._count.portForwards}`
          )
          .join("\n");
        return { content: [{ type: "text", text: `### NAT VPS Instances (${instances.length})\n\n${list}` }] };
      }

      case "masdika_control_nat_vps": {
        const natVpsId = Number(args.natVpsId);
        const action = String(args.action || "").toLowerCase().trim();
        const vps = await prisma.natVpsService.findFirst({ where: { id: natVpsId, userId: user.id } });
        if (!vps) return { content: [{ type: "text", text: `NAT VPS #${natVpsId} not found.` }], isError: true };
        if (vps.status === "TERMINATED") return { content: [{ type: "text", text: "NAT VPS is terminated." }], isError: true };

        const { getNatVpsPodStatus, scaleNatVpsDeployment, applyNatVpsResources } = await import("@/lib/k8s-nat-vps");

        if (action === "status") {
          const live = await getNatVpsPodStatus(vps).catch(() => null);
          return {
            content: [
              {
                type: "text",
                text: `### NAT VPS #${vps.id} (${vps.name}) Status\n- **DB Status:** \`${vps.status}\`\n- **Live Pod Phase:** \`${live?.podPhase || "Unknown"}\` (${live?.podReady ? "Ready" : "Not Ready"})\n- **SSH:** \`${vps.host || vps.publicIp}:${vps.sshPort}\``,
              },
            ],
          };
        }

        if (vps.status === "SUSPENDED") {
          return { content: [{ type: "text", text: "NAT VPS is suspended due to billing. Please top up your balance first." }], isError: true };
        }
        if (vps.status === "PROVISIONING") {
          return { content: [{ type: "text", text: "NAT VPS is currently provisioning or reinstalling. Please wait until it finishes." }], isError: true };
        }

        if (action === "start") {
          await scaleNatVpsDeployment(vps, 1);
          await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: "RUNNING" } });
          return { content: [{ type: "text", text: `NAT VPS #${vps.id} (${vps.name}) started.` }] };
        }
        if (action === "stop") {
          await scaleNatVpsDeployment(vps, 0);
          await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: "STOPPED" } });
          return { content: [{ type: "text", text: `NAT VPS #${vps.id} (${vps.name}) stopped.` }] };
        }
        if (action === "reboot") {
          await applyNatVpsResources({ ...vps, status: "RUNNING" });
          await prisma.natVpsService.update({ where: { id: vps.id }, data: { status: "RUNNING" } });
          return { content: [{ type: "text", text: `NAT VPS #${vps.id} (${vps.name}) restarted.` }] };
        }
        return { content: [{ type: "text", text: "Invalid action. Allowed: start, stop, reboot, status." }], isError: true };
      }

      case "masdika_get_nat_vps_metrics": {
        const natVpsId = Number(args.natVpsId);
        const vps = await prisma.natVpsService.findFirst({ where: { id: natVpsId, userId: user.id } });
        if (!vps) return { content: [{ type: "text", text: `NAT VPS #${natVpsId} not found.` }], isError: true };

        const { getNatVpsMetrics } = await import("@/lib/k8s-nat-vps");
        const m = await getNatVpsMetrics(vps, { sampleWindowMs: 0 }).catch(() => null);
        if (!m) return { content: [{ type: "text", text: "Metrics unavailable (container may be stopped or unreachable)." }], isError: true };

        return {
          content: [
            {
              type: "text",
              text: `### NAT VPS #${vps.id} (${vps.name}) Live Metrics\n- **CPU:** ${m.cpuPercent ?? 0}%\n- **Memory:** ${m.memoryUsedMb ?? 0} MB / ${vps.memoryMb} MB\n- **Disk:** ${m.diskUsedGb ?? 0} GB / ${vps.storageGb} GB`,
            },
          ],
        };
      }

      // ══════════════════════════════════════════════════════
      // 13. APP PLATFORM (PAAS)
      // ══════════════════════════════════════════════════════
      case "masdika_list_app_platform": {
        const apps = await prisma.appPlatformService.findMany({
          where: { userId: user.id, status: { not: "TERMINATED" } },
          orderBy: { createdAt: "desc" },
        });
        if (apps.length === 0) {
          return { content: [{ type: "text", text: "No active App Platform services found." }] };
        }
        const list = apps
          .map(
            (a) =>
              `- **#${a.id} ${a.name}** (${a.planName} | ${a.buildMode || a.buildType})\n  - Status: \`${a.status}\` | Build: \`${a.lastBuildStatus || "-"}\` | URL: https://${a.subdomain}.${a.host}`
          )
          .join("\n");
        return { content: [{ type: "text", text: `### App Platform Deployments (${apps.length})\n\n${list}` }] };
      }

      case "masdika_control_app_platform": {
        const appId = Number(args.appId);
        const action = String(args.action || "").toLowerCase().trim();
        const app = await prisma.appPlatformService.findFirst({ where: { id: appId, userId: user.id } });
        if (!app) return { content: [{ type: "text", text: `App Platform #${appId} not found.` }], isError: true };
        if (app.status === "TERMINATED") return { content: [{ type: "text", text: "Application is terminated." }], isError: true };
        if (app.status === "SUSPENDED") return { content: [{ type: "text", text: "Application is suspended due to billing. Top up balance to reactivate." }], isError: true };

        const {
          scaleAppPlatform,
          restartAppPlatform,
          triggerAppPlatformBuild,
          trackAppPlatformBuildAsync,
        } = await import("@/lib/k8s-app-platform");

        if (action === "start") {
          await scaleAppPlatform(app as any, 1);
          return { content: [{ type: "text", text: `App Platform #${app.id} (${app.name}) started.` }] };
        }
        if (action === "stop") {
          await scaleAppPlatform(app as any, 0);
          return { content: [{ type: "text", text: `App Platform #${app.id} (${app.name}) stopped.` }] };
        }
        if (action === "restart") {
          await restartAppPlatform(app as any);
          return { content: [{ type: "text", text: `App Platform #${app.id} (${app.name}) restarted.` }] };
        }
        if (action === "rebuild") {
          const { jobName, imageTag } = await triggerAppPlatformBuild(app as any);
          trackAppPlatformBuildAsync(app.id, jobName, imageTag).catch((err) =>
            console.error("[MCP_APP_PLATFORM] Async rebuild error:", err)
          );
          return { content: [{ type: "text", text: `App Platform #${app.id} (${app.name}) rebuild triggered (Job: \`${jobName}\`).` }] };
        }
        return { content: [{ type: "text", text: "Invalid action. Allowed: start, stop, restart, rebuild." }], isError: true };
      }

      case "masdika_get_app_platform_logs": {
        const appId = Number(args.appId);
        const logType = String(args.type || "runtime").toLowerCase().trim();
        let app = await prisma.appPlatformService.findFirst({ where: { id: appId, userId: user.id } });
        if (!app) return { content: [{ type: "text", text: `App Platform #${appId} not found.` }], isError: true };

        const { getAppPlatformRuntimeLogs, syncAppPlatformBuildProgress } = await import("@/lib/k8s-app-platform");

        if (logType === "build" || app.lastBuildStatus === "BUILDING" || app.lastBuildStatus === "QUEUED") {
          await syncAppPlatformBuildProgress(app.id).catch(() => {});
          const refreshed = await prisma.appPlatformService.findUnique({ where: { id: app.id } });
          if (refreshed) app = refreshed;
        }

        if (logType === "build") {
          return {
            content: [
              {
                type: "text",
                text: `### App Platform #${app.id} (${app.name}) Build Logs (${app.lastBuildStatus || "QUEUED"})\n\`\`\`\n${app.lastBuildLog || "No build logs available yet."}\n\`\`\``,
              },
            ],
          };
        }

        const logs = await getAppPlatformRuntimeLogs(app as any, 200);
        return {
          content: [
            {
              type: "text",
              text: `### App Platform #${app.id} (${app.name}) Runtime Logs\n\`\`\`\n${logs || "No runtime logs available."}\n\`\`\``,
            },
          ],
        };
      }

      case "masdika_get_cost_explorer": {
        const rawDays = Number(args.days || 30);
        const days = rawDays === 7 || rawDays === 14 || rawDays === 30 ? rawDays : 30;
        const { calculateUserCostExplorer } = await import("@/lib/cost-explorer");
        const data = await calculateUserCostExplorer(user.id, days);

        const activeRows = data.breakdown
          .filter((b) => b.activeCount > 0 || b.mtdSpendRp > 0)
          .map(
            (b) =>
              `- **${b.label}**: ${b.activeCount} active | Rp ${b.hourlyRateRp.toLocaleString("id-ID")}/hr | MTD Rp ${b.mtdSpendRp.toLocaleString("id-ID")} (${b.sharePct}%)`
          )
          .join("\n");

        const budgetRows = data.budgets
          .map(
            (g) =>
              `- **#${g.id} ${g.serviceLabel}**: Rp ${g.usedRp.toLocaleString("id-ID")} / Rp ${g.monthlyLimitRp.toLocaleString("id-ID")} (${g.usagePct}% - ${g.status})`
          )
          .join("\n");

        return {
          content: [
            {
              type: "text",
              text:
                `### Cost Explorer (${days}D)\n` +
                `- **Balance:** Rp ${data.summary.balanceRp.toLocaleString("id-ID")}\n` +
                `- **Avg Daily Burn (7D):** Rp ${data.summary.avgDailyTotalBurn7dRp.toLocaleString("id-ID")}/day\n` +
                `- **MTD Total Spend:** Rp ${data.summary.mtdTotalSpendRp.toLocaleString("id-ID")}\n` +
                `- **Est. Runway:** ${data.summary.estimatedDaysRemaining !== null ? `${data.summary.estimatedDaysRemaining} days` : "Unlimited"}\n\n` +
                `#### Service Breakdown\n${activeRows || "No active service spend yet."}\n\n` +
                `#### Budget Guards\n${budgetRows || "No Budget Guards configured."}`,
            },
          ],
        };
      }

      case "masdika_set_budget_guard": {
        const { validateBudgetGuardInput } = await import("@/lib/cost-explorer");
        const parsed = validateBudgetGuardInput(args);
        if (!parsed.valid) {
          return { content: [{ type: "text", text: parsed.error }], isError: true };
        }
        const { serviceCategory, monthlyLimitRp, alertThresholdPct, enforceHardStop, isEnabled } = parsed.data;
        const guard = await prisma.budgetGuard.upsert({
          where: { userId_serviceCategory: { userId: user.id, serviceCategory } },
          create: { userId: user.id, serviceCategory, monthlyLimitRp, alertThresholdPct, enforceHardStop, isEnabled },
          update: { monthlyLimitRp, alertThresholdPct, enforceHardStop, isEnabled, lastAlertSentAt: null, lastAlertPct: null },
        });
        return {
          content: [
            {
              type: "text",
              text: `Budget Guard #${guard.id} saved for **${serviceCategory}** (Limit: Rp ${monthlyLimitRp.toLocaleString("id-ID")}, Alert: ${alertThresholdPct}%, Hard Stop: ${enforceHardStop ? "ON" : "OFF"}).`,
            },
          ],
        };
      }

      case "masdika_delete_budget_guard": {
        const budgetId = Number(args.budgetId);
        if (!Number.isInteger(budgetId) || budgetId <= 0) {
          return { content: [{ type: "text", text: "Invalid budgetId." }], isError: true };
        }
        const existing = await prisma.budgetGuard.findFirst({ where: { id: budgetId, userId: user.id }, select: { id: true } });
        if (!existing) {
          return { content: [{ type: "text", text: `Budget Guard #${budgetId} not found.` }], isError: true };
        }
        await prisma.budgetGuard.delete({ where: { id: budgetId } });
        return { content: [{ type: "text", text: `Budget Guard #${budgetId} deleted.` }] };
      }

      case "masdika_list_iam_members": {
        const { decryptDeterministic } = await import("@/lib/encryption");
        const [members, logs] = await Promise.all([
          prisma.workspaceMember.findMany({ where: { ownerUserId: user.id }, orderBy: { createdAt: "desc" }, take: 50 }),
          prisma.workspaceAuditLog.findMany({ where: { ownerUserId: user.id }, orderBy: { createdAt: "desc" }, take: 15 }),
        ]);
        const lines = members.map(
          (m) => `- **#${m.id}** ${decryptDeterministic(m.invitedEmail) || m.invitedEmail} · Role: \`${m.rolePreset}\` · Status: **${m.status}**`
        );
        return {
          content: [
            {
              type: "text",
              text:
                `### IAM Identity Center Members (${members.length})\n` +
                `${lines.join("\n") || "No team members invited yet."}\n\n` +
                `Recent Audit Events: **${logs.length}**`,
            },
          ],
        };
      }

      case "masdika_list_iam_permission_sets": {
        const { IAM_ROLE_PRESETS } = await import("@/lib/iam");
        const customRoles = await prisma.workspaceRole.findMany({ where: { ownerUserId: user.id }, orderBy: { createdAt: "desc" } });
        const builtIn = Object.entries(IAM_ROLE_PRESETS).map(([k, v]) => `- **${v.label}** (\`${k}\`): ${v.description}`);
        const custom = customRoles.map((r) => `- **#${r.id} ${r.name}**: ${r.description || "Custom Permission Set"}`);
        return {
          content: [
            {
              type: "text",
              text:
                `### Masdika-Managed Permission Sets\n${builtIn.join("\n")}\n\n` +
                `### Custom Permission Sets (${custom.length})\n${custom.join("\n") || "None created yet."}`,
            },
          ],
        };
      }

      case "masdika_revoke_iam_member": {
        const memberId = Number(args.memberId);
        if (!Number.isInteger(memberId) || memberId <= 0) {
          return { content: [{ type: "text", text: "Invalid memberId." }], isError: true };
        }
        const member = await prisma.workspaceMember.findFirst({ where: { id: memberId, ownerUserId: user.id } });
        if (!member) {
          return { content: [{ type: "text", text: `Workspace member #${memberId} not found.` }], isError: true };
        }
        await prisma.workspaceMember.update({
          where: { id: memberId },
          data: { status: "REVOKED", revokedAt: new Date() },
        });
        return { content: [{ type: "text", text: `Workspace IAM access revoked for member #${memberId}.` }] };
      }

      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${toolName}` }],
          isError: true,
        };
    }
  } catch (error: any) {
    console.error(`[MCP_EXECUTE_ERROR:${toolName}]`, error);
    return {
      content: [{ type: "text", text: `Error executing ${toolName}: ${error?.message || "Internal server error"}` }],
      isError: true,
    };
  }
}
