import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendPaygSuspendedEmail, sendVpsSuspendedGracePeriodEmail } from "@/lib/email";
import { decryptDeterministic } from "@/lib/encryption";
import { ProxmoxClient } from "@/lib/proxmox";
import { logger } from "@/lib/logger";
import { getEffectiveHourlyRate } from "@/lib/vps-billing-rate";
import { verifyCronSecret } from "@/lib/cron-auth";
import { settleServicePaygInvoices } from "@/lib/payg-invoice";
import { getDnsdistStats } from "@/lib/powerdns";
import { formatEmailStorageLabel } from "@/lib/email-service-plans";
import { processDueFirstMonthPaygVoucherReverts } from "@/lib/vouchers";

export async function GET(req: Request) {
  try {
    // Security: Constant-time fail-closed auth via Authorization header
    if (!verifyCronSecret(req)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Record throttled 5-minute DNS telemetry snapshot for 1d/7d/30d monitoring
    getDnsdistStats().catch(() => null);

    const now = new Date();

    const setting = await prisma.setting.findUnique({
      where: { key: 'payg_billing_interval' }
    });
    const interval = setting?.value || 'hourly';

    if (interval === 'hourly' && now.getMinutes() !== 0) {
      return NextResponse.json({ success: true, message: "Skipped (Runs hourly at minute 0)" });
    }

    // Atomic idempotency bucket lock so overlapping cron executions within the same window NEVER double-bill PAYG VMs/IPs!
    const currentBucket = interval === 'hourly'
      ? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}-${String(now.getUTCHours()).padStart(2, '0')}`
      : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}-${String(now.getUTCHours()).padStart(2, '0')}-${String(now.getUTCMinutes()).padStart(2, '0')}`;

    await prisma.setting.upsert({
      where: { key: 'hourly_billing_last_bucket' },
      update: {},
      create: { key: 'hourly_billing_last_bucket', value: '' }
    });
    const bucketLock = await prisma.setting.updateMany({
      where: { key: 'hourly_billing_last_bucket', value: { not: currentBucket } },
      data: { value: currentBucket }
    });
    if (bucketLock.count === 0) {
      return NextResponse.json({ success: true, message: `Skipped (Bucket ${currentBucket} already billed)` });
    }

    // Revert any PAYG services whose 30-day first-month promo voucher has expired back to normal pricing
    await processDueFirstMonthPaygVoucherReverts(prisma, now.getTime()).catch((err) => {
      logger.error('[Hourly Billing] Failed processing first-month voucher reverts:', err);
    });

    // Auto-unsuspend any eligible suspended services with sufficient balance
    try {
      const { attemptAutoUnsuspendAll } = await import('@/lib/auto-unsuspend');
      await attemptAutoUnsuspendAll();
    } catch (unsuspendErr) {
      console.warn("Auto-unsuspend in hourly-billing error:", unsuspendErr);
    }

    // Find all ACTIVE PAYG subscriptions whose hour has expired
    const dueSubscriptions = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        expiresAt: { lte: now }
      },
      include: {
        plan: true,
        user: true,
        invoices: {
          where: { reference: 'PAYG_RUNNING', type: 'SUBSCRIPTION' },
          orderBy: { createdAt: 'desc' as const },
          take: 1
        }
      }
    });

    let processedCount = 0;
    let suspendedCount = 0;
    let ghostErrors: any[] = [];

    for (const sub of dueSubscriptions) {
      const hourlyPrice = sub.lockedHourlyPrice;

      if (hourlyPrice === 0) {
        // Just extend by an hour
        await prisma.subscription.update({
          where: { id: sub.id },
          data: {
            expiresAt: new Date(now.getTime() + 60 * 60 * 1000)
          }
        });
        processedCount++;
        continue;
      }

      let paymentSuccess = false;
      if (hourlyPrice > 0) {
        try {
          // Deduct balance and extend subscription
          await prisma.$transaction(async (tx) => {
            // SECURITY: Atomic lock to prevent Cron Overlap Race Conditions
            const lockedSub = await tx.subscription.updateMany({
              where: { id: sub.id, expiresAt: { lte: now } },
              data: { expiresAt: new Date(now.getTime() + 60 * 60 * 1000) }
            });

            if (lockedSub.count === 0) {
              throw new Error("ALREADY_PROCESSED");
            }

            const updateResult = await tx.user.updateMany({
              where: { id: sub.userId, balance: { gte: hourlyPrice } },
              data: { balance: { decrement: hourlyPrice } }
            });
            
            if (updateResult.count === 0) {
              throw new Error("INSUFFICIENT_BALANCE");
            }

          // Update existing running invoice (single invoice per billing cycle, no spam — same pattern as VPS)
          const runningInvoice = sub.invoices[0];
          if (runningInvoice) {
            await tx.invoice.update({
              where: { id: runningInvoice.id },
              data: { amount: { increment: hourlyPrice } }
            });
          } else {
            // Safety net: Create a running invoice if none exists (e.g. legacy subscriptions created before this fix)
            const timestamp = Date.now().toString();
            const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
            const invoiceNumber = `INV-PAYG-${timestamp}-${random}`;
            await tx.invoice.create({
              data: {
                invoiceNumber,
                userId: sub.userId,
                subscriptionId: sub.id,
                amount: hourlyPrice,
                status: 'PAID',
                paymentMethod: 'Account Balance',
                merchantOrderId: invoiceNumber,
                paidAt: new Date(),
                type: 'SUBSCRIPTION',
                reference: 'PAYG_RUNNING'
              }
            });
          }
          });
        paymentSuccess = true;
        } catch (e: any) {
          if (e.message === "ALREADY_PROCESSED") {
            paymentSuccess = true;
          } else if (e.message === "INSUFFICIENT_BALANCE") {
            paymentSuccess = false; // explicitly mark it
          } else {
            console.error("Hourly billing auto-deduct error:", e);
            paymentSuccess = true; // DO NOT suspend for transient DB errors
          }
        }
      }

      if (paymentSuccess) {
        processedCount++;
      } else {
        // Suspend subscription due to insufficient balance
        const defaultTermination = new Date(now);
        defaultTermination.setDate(defaultTermination.getDate() + 3);

        await prisma.subscription.update({
          where: { id: sub.id },
          data: {
            status: 'SUSPENDED',
            suspendReason: 'Insufficient balance for Pay as You Go hourly billing.',
            terminationDate: defaultTermination
          }
        });
        if (sub.plan?.service === 'CDN') {
          await prisma.cdnApiKey.updateMany({
            where: { subscriptionId: sub.id },
            data: { isActive: false },
          });
        }
        suspendedCount++;

        // Send email notification
        try {
          const { sendAdminServiceSuspendedEmail } = await import('@/lib/email');
          const rawEmail = sub.user.email || '';
          const decEmail = decryptDeterministic(rawEmail) || rawEmail;
          const rawName = sub.user.name || 'Customer';
          const decName = decryptDeterministic(rawName) || rawName;
          
          await sendPaygSuspendedEmail(
            decEmail,
            decName,
            sub.plan.name,
            sub.plan.service
          );
          await sendAdminServiceSuspendedEmail(decName, decEmail, sub.plan.name, sub.plan.service).catch(console.error);
        } catch (emailErr) {
          console.error("Failed to send suspension email:", emailErr);
        }
      }
    }

    // Terminate expired SUSPENDED subscriptions after 3-day grace period
    let subTerminated = 0;
    const expiredSubscriptions = await prisma.subscription.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { lte: now },
      },
      include: { plan: true, user: true },
    });

    for (const expSub of expiredSubscriptions) {
      try {
        if (expSub.plan?.service === 'CDN') {
          const { cleanupSubscriptionCdnResources } = await import('@/lib/cdn-bucket');
          await cleanupSubscriptionCdnResources(expSub.id, expSub.userId);
        }
        await prisma.subscription.update({
          where: { id: expSub.id },
          data: { status: 'TERMINATED', autoRenew: false },
        });
        await settleServicePaygInvoices(prisma, {
          userId: expSub.userId,
          subscriptionId: expSub.id,
        });
        subTerminated++;

        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const decEmail = decryptDeterministic(expSub.user.email) || expSub.user.email;
          const decName = decryptDeterministic(expSub.user.name) || expSub.user.name || 'Customer';
          await sendTerminationEmail(
            decEmail,
            decName,
            expSub.plan?.name || 'Subscription',
            expSub.plan?.service || 'Subscription'
          );
        } catch (emailErr) {
          console.error(`Failed to send subscription termination email ${expSub.id}:`, emailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired subscription ${expSub.id}:`, termErr);
      }
    }

    // ----------------------------------------------------
    // Process PAYG VPS Services (REAL-TIME BILLING)
    // Every hour: deduct from balance + update running invoice
    // ----------------------------------------------------
    const activePaygVps = await prisma.vpsService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] }
      },
      include: {
        user: true,
        assignedIps: true,
        vpc: true,
        invoices: {
          where: { reference: 'PAYG_RUNNING', type: 'VPS' },
          orderBy: { createdAt: 'desc' },
          take: 1
        }
      }
    });

    let vpsProcessed = 0;
    let vpsSuspended = 0;

    if (activePaygVps.length > 0) {
      // ----------------------------------------------------
      // GHOST VPS DETECTION (Self-healing logic)
      // ----------------------------------------------------
      const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
      let ghostVpsIds: number[] = [];
      // Real power state from Proxmox (source of truth for billing). If a node can't be
      // reached, VPS on that node simply fall back to the DB status.
      const realStatusById = new Map<number, 'RUNNING' | 'STOPPED'>();
      
      let ghostErrors: string[] = [];
      if (server) {
        const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
        const vpsByNode: Record<string, typeof activePaygVps> = {};
        for (const vps of activePaygVps) {
          if (!vpsByNode[vps.node]) vpsByNode[vps.node] = [];
          vpsByNode[vps.node].push(vps);
        }

        for (const node of Object.keys(vpsByNode)) {
          try {
            const vms = await proxmox.getVms(node);
            const vmStats = new Map(vms.map((vm: any) => [vm.vmid, vm]));

            for (const vps of vpsByNode[node]) {
              if (vps.vmid && vmStats.has(vps.vmid)) {
                const vm: any = vmStats.get(vps.vmid);
                realStatusById.set(vps.id, vm?.status === 'running' ? 'RUNNING' : 'STOPPED');
              }
              if (vps.vmid && !vmStats.has(vps.vmid)) {
                 // SECURITY FAIL-SAFE: Direct check to avoid false-positives from Proxmox bulk list glitches (e.g. during migration)
                 try {
                   await proxmox.getVmStatus(vps.node, vps.vmid);
                   console.warn(`[Ghost Warning] VPS ${vps.id} (VMID: ${vps.vmid}) missing from bulk list but exists in direct check. Skipped.`);
                   continue; // It actually exists! The bulk list failed. Skip termination.
                 } catch (e: any) {
                   if (!String(e.message || e).includes("does not exist")) {
                     console.warn(`[Ghost Error] Failed to verify VPS ${vps.id} (VMID: ${vps.vmid}):`, e);
                     continue; // Some other Proxmox error (timeout, 500, etc). Don't terminate yet.
                   }
                 }

                 console.log(`[Ghost VPS Detection] VPS ${vps.id} (VMID: ${vps.vmid}) truly not found in Proxmox. Marking as TERMINATED.`);
                 ghostVpsIds.push(vps.id);
                 
                 // Mark as terminated in DB
                 await prisma.vpsService.update({
                   where: { id: vps.id },
                   data: { status: "TERMINATED", vmid: null, vpcIp: null, vpcId: null }
                 });
                 await settleServicePaygInvoices(prisma, {
                   userId: vps.userId,
                   vpsServiceId: vps.id,
                 });
                 
                 // Free IP Addresses and Detach Reserved IPs
                 for (const ip of vps.assignedIps) {
                   await prisma.vpsIpAssignment.delete({ where: { id: ip.id } });
                 }
                 await prisma.reservedIp.updateMany({
                   where: { vpsId: vps.id },
                   data: { isAttached: false, vpsId: null }
                 });

                 // Finalize running invoice
                 const runningInvoice = vps.invoices[0];
                 if (runningInvoice) {
                   await prisma.invoice.update({
                     where: { id: runningInvoice.id },
                     data: { reference: 'PAYG_COMPLETED' }
                   });
                 }
              }
            }
          } catch (err: any) {
            console.error(`Failed to fetch VMs for node ${node} during hourly-billing ghost detection:`, err);
            ghostErrors.push(err.message || String(err));
          }
        }
      }

      // Filter out ghost VPS from activePaygVps before billing
      const validPaygVps = activePaygVps.filter(vps => !ghostVpsIds.includes(vps.id));

      const pricingItems = await prisma.vpsPricing.findMany();
      const pricing: Record<string, number> = {};
      pricingItems.forEach(item => {
        pricing[item.key] = item.pricePerHour;
      });

      for (const vps of validPaygVps) {
        // Self-heal DB drift: the VM may have been shut down from inside the OS / console
        // (DB still says RUNNING) or started outside the panel (DB still says STOPPED).
        const realStatus = realStatusById.get(vps.id);
        if (realStatus && realStatus !== vps.status) {
          console.warn(`[Hourly Billing] VPS ${vps.id} status drift: DB=${vps.status}, Proxmox=${realStatus}. Syncing DB.`);
          await prisma.vpsService.updateMany({
            where: { id: vps.id, status: vps.status },
            data: { status: realStatus }
          });
          vps.status = realStatus;
        }

        // RUNNING => full rate. STOPPED => storage only (disk/backup/IP), never CPU/RAM.
        const costThisHour = getEffectiveHourlyRate(vps, pricing);

        if (costThisHour <= 0) continue;

        let paymentSuccess = false;

        try {
          await prisma.$transaction(async (tx) => {
            // 1. Atomically deduct from user balance
            const updateResult = await tx.user.updateMany({
              where: { id: vps.userId, balance: { gte: costThisHour } },
              data: { balance: { decrement: costThisHour } }
            });

            if (updateResult.count === 0) {
              throw new Error("INSUFFICIENT_BALANCE");
            }

            // 2. Increment accumulatedCost on VPS for internal tracking
            await tx.vpsService.update({
              where: { id: vps.id },
              data: { accumulatedCost: { increment: costThisHour } }
            });

            // 3. Update the running invoice amount (single invoice per billing cycle, no spam)
            const runningInvoice = vps.invoices[0];
            if (runningInvoice) {
              await tx.invoice.update({
                where: { id: runningInvoice.id },
                data: { amount: { increment: costThisHour } }
              });
            } else {
              const timestamp = Date.now().toString();
              const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
              const invoiceNumber = `INV-PAYG-${timestamp}-${random}`;
              await tx.invoice.create({
                data: {
                  invoiceNumber,
                  userId: vps.userId,
                  vpsServiceId: vps.id,
                  amount: costThisHour,
                  status: 'PAID',
                  paymentMethod: 'Account Balance',
                  merchantOrderId: invoiceNumber,
                  paidAt: new Date(),
                  type: 'VPS',
                  reference: 'PAYG_RUNNING',
                  details: JSON.stringify([
                    {
                      type: 'VPS_PAYG',
                      description: 'Pay-As-You-Go Cloud VPS usage',
                      amount: costThisHour
                    }
                  ])
                }
              });
            }
          });

          paymentSuccess = true;
          vpsProcessed++;
        } catch (e: any) {
          if (e.message === "INSUFFICIENT_BALANCE") {
            paymentSuccess = false;
          } else {
            console.error(`VPS Hourly billing error for VPS ${vps.id}:`, e);
            paymentSuccess = true; // DO NOT suspend for transient DB errors
          }
        }

        if (!paymentSuccess) {
          // Suspend VPS due to insufficient balance
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.vpsService.update({
            where: { id: vps.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for Pay as You Go hourly billing.',
              terminationDate: defaultTermination
            }
          });
          vpsSuspended++;
          
          const email = decryptDeterministic(vps.user.email) || vps.user.email;
          const name = decryptDeterministic(vps.user.name) || vps.user.name;
          await sendVpsSuspendedGracePeriodEmail({
            email,
            userName: name,
            vpsHostname: vps.hostname || "VPS Server",
            terminationDate: defaultTermination,
            hourlyRate: vps.hourlyRate || 0,
            reason: 'Insufficient balance for Pay as You Go hourly billing',
            vpcName: (vps as any).vpc?.name || null
          }).catch(e => console.error("Failed to send VPS suspension email:", e));
          
          try {
            if (server && vps.vmid) {
              const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
              await proxmox.stopVm(vps.node, vps.vmid);
            }
          } catch (e) {
            console.error(`Failed to stop VM ${vps.vmid} for suspension:`, e);
          }
        }
      }
    }

    // Process hourly Reserved IPs
    const activeReservedIps = await prisma.reservedIp.findMany({
      where: { hourlyRate: { gt: 0 } },
      include: { user: true }
    });
    
    let ipProcessed = 0;
    let ipReleased = 0;
    let ipSuspended = 0;

    const oneHourAgo = new Date(now.getTime() - 55 * 60 * 1000);
    for (const ip of activeReservedIps) {
      // Skip if IP was just created <55m ago and already paid its 1st hour upfront
      if (ip.createdAt > oneHourAgo && (ip.accumulatedCost || 0) <= ip.hourlyRate) {
        continue;
      }
      const costThisHour = ip.hourlyRate;
      let paymentSuccess = false;

      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: ip.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } }
          });
          if (updateResult.count === 0) throw new Error("INSUFFICIENT_BALANCE");
          
          await tx.reservedIp.update({
            where: { id: ip.id },
            data: { accumulatedCost: { increment: costThisHour } }
          });
          
          // Always keep Reserved IP billing isolated on its own IP_RESERVATION PAYG_RUNNING invoice
          // (never mix into VPS invoice, whether attached or detached).
          const runningInvoices = await tx.invoice.findMany({
            where: { userId: ip.userId, reference: 'PAYG_RUNNING', type: 'IP_RESERVATION' },
            orderBy: { createdAt: 'desc' }
          });
          const targetInvoice = runningInvoices.find(inv => inv.details?.includes(`"reservedIpId":${ip.id}`));
          
          if (targetInvoice) {
            await tx.invoice.update({
              where: { id: targetInvoice.id },
              data: {
                amount: { increment: costThisHour },
                status: 'PAID',
                paymentMethod: 'Account Balance',
              }
            });
          } else {
            const timestamp = Date.now().toString();
            const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
            const invoiceNumber = `INV-PAYG-${timestamp}-${random}`;
            await tx.invoice.create({
              data: {
                invoiceNumber,
                userId: ip.userId,
                amount: (ip.accumulatedCost || 0) + costThisHour,
                status: 'PAID',
                paymentMethod: 'Account Balance',
                merchantOrderId: invoiceNumber,
                type: 'IP_RESERVATION',
                reference: 'PAYG_RUNNING',
                paidAt: new Date(),
                details: JSON.stringify({ reservedIpId: ip.id, ipAddress: ip.ipAddress, billingMode: 'PAYG' })
              }
            });
          }
        });
        paymentSuccess = true;
        ipProcessed++;
      } catch (e: any) {
        if (e.message === "INSUFFICIENT_BALANCE") {
          ipSuspended++;
          ipReleased++;
          
          // SECURITY FIX: Actually act on insufficient balance - suspend attached VPS with 3-day grace period
          try {
            if (ip.isAttached && ip.vpsId) {
              const existingVps = await prisma.vpsService.findUnique({
                where: { id: ip.vpsId },
                include: { user: true, vpc: true }
              });

              if (existingVps && existingVps.status !== 'SUSPENDED' && existingVps.status !== 'TERMINATED') {
                const defaultTermination = new Date(now);
                defaultTermination.setDate(defaultTermination.getDate() + 3);

                await prisma.vpsService.update({
                  where: { id: ip.vpsId },
                  data: {
                    status: 'SUSPENDED',
                    suspendReason: `[SYSTEM] Attached Reserved IP (${(ip as any).ipAddress || ip.id}) billing failed due to insufficient balance.`,
                    terminationDate: defaultTermination
                  }
                });

                // Stop the VM on Proxmox
                if (existingVps.vmid) {
                  const proxmoxServer = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
                  if (proxmoxServer) {
                    const proxmox = new ProxmoxClient(proxmoxServer.host, proxmoxServer.tokenId, proxmoxServer.tokenSecret);
                    await proxmox.stopVm(existingVps.node, existingVps.vmid).catch(err => console.error(`Failed to stop VM for reserved IP suspension:`, err));
                  }
                }

                // Send suspension email informing about 3-day grace period
                const email = decryptDeterministic(existingVps.user.email) || existingVps.user.email;
                const name = decryptDeterministic(existingVps.user.name) || existingVps.user.name;
                await sendVpsSuspendedGracePeriodEmail({
                  email,
                  userName: name,
                  vpsHostname: existingVps.hostname || "VPS Server",
                  terminationDate: defaultTermination,
                  hourlyRate: existingVps.hourlyRate || 0,
                  reason: `Attached Reserved IP (${(ip as any).ipAddress || ip.id}) billing failed due to insufficient balance`,
                  vpcName: existingVps.vpc?.name || null
                }).catch(err => console.error("Failed to send Reserved IP VPS suspension email:", err));
              }
            } else {
              // Detached Reserved IP whose owner has insufficient balance: finalize invoice and release back to pool
              const runningInvoices = await prisma.invoice.findMany({
                where: { userId: ip.userId, reference: 'PAYG_RUNNING', type: 'IP_RESERVATION' }
              });
              const targetInvoice = runningInvoices.find(inv => inv.details?.includes(`"reservedIpId":${ip.id}`));
              if (targetInvoice) {
                await prisma.invoice.update({
                  where: { id: targetInvoice.id },
                  data: { reference: 'PAYG_COMPLETED' }
                }).catch(() => {});
              }
              await prisma.reservedIp.deleteMany({
                where: { id: ip.id, isAttached: false }
              }).catch(() => {});
            }
          } catch (suspendErr) {
            console.error(`Failed to suspend VPS for reserved IP ${ip.id} billing failure:`, suspendErr);
          }
        }
      }
    }

    // ----------------------------------------------------
    // PROCESS MANAGED DATABASES (HOURLY PAYG BILLING)
    // ----------------------------------------------------
    let dbProcessed = 0;
    let dbSuspended = 0;
    let dbTerminated = 0;

    // 1. Process active databases for hourly burn
    const activeDatabases = await prisma.databaseService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        billingMode: 'PAYG',
        hourlyRate: { gt: 0 }
      },
      include: { user: true }
    });

    for (const db of activeDatabases) {
      const costThisHour = db.hourlyRate;
      let paymentSuccess = false;

      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: db.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } }
          });
          if (updateResult.count === 0) throw new Error("INSUFFICIENT_BALANCE");

          await tx.databaseService.update({
            where: { id: db.id },
            data: {
              accumulatedCost: { increment: costThisHour },
              lastBilledAt: now
            }
          });

          const { upsertPaygRunningInvoice } = await import('@/lib/payg-invoice');
          await upsertPaygRunningInvoice(tx, {
            userId: db.userId,
            serviceIdField: 'databaseServiceId',
            serviceId: db.id,
            type: 'MANAGED_DATABASE',
            amountToAdd: costThisHour,
            serviceName: db.name,
            fallbackAmount: (db.accumulatedCost || 0) + costThisHour,
          });
          paymentSuccess = true;
        });
        dbProcessed++;
      } catch (e: any) {
        if (e.message === "INSUFFICIENT_BALANCE") {
          dbSuspended++;
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.databaseService.update({
            where: { id: db.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for Pay as You Go hourly database billing.',
              terminationDate: defaultTermination
            }
          });

          // Stop database pod on K8s
          try {
            const { stopDatabase } = await import('@/lib/k8s-database');
            await stopDatabase(db.id, db.k8sNamespace || 'managed-db');
          } catch (stopErr) {
            console.error(`Failed to stop database pod for DB ${db.id}:`, stopErr);
          }

          // Send 3-day grace period suspension email
          try {
            const { sendDatabaseSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('@/lib/email');
            const email = decryptDeterministic(db.user.email) || db.user.email;
            const name = decryptDeterministic(db.user.name) || db.user.name;
            await sendDatabaseSuspendedGracePeriodEmail({
              email,
              userName: name,
              dbName: db.name,
              dbType: `${db.type} ${db.version}`,
              terminationDate: defaultTermination,
              hourlyRate: db.hourlyRate,
              reason: 'Insufficient balance for Pay as You Go hourly database billing'
            });
            await sendAdminServiceSuspendedEmail(name, email, db.name, "Managed Database").catch(e => console.error(e));
          } catch (emailErr) {
            console.error(`Failed to send database suspension email for DB ${db.id}:`, emailErr);
          }
        }
      }
    }

    // 2. Terminate suspended databases that reached 3-day grace period
    const expiredDatabases = await prisma.databaseService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { lte: now }
      },
      include: { user: true }
    });

    for (const expDb of expiredDatabases) {
      try {
        const { deleteDatabase } = await import('@/lib/k8s-database');
        await deleteDatabase(expDb.id, expDb.k8sNamespace || 'managed-db');
        await prisma.databaseService.update({
          where: { id: expDb.id },
          data: { status: 'TERMINATED' }
        });
        await settleServicePaygInvoices(prisma, {
          userId: expDb.userId,
          serviceIdField: 'databaseServiceId',
          serviceId: expDb.id,
          serviceName: expDb.name,
          type: 'MANAGED_DATABASE',
        });
        dbTerminated++;

        // Send termination notification email
        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(expDb.user.email) || expDb.user.email;
          const name = decryptDeterministic(expDb.user.name) || expDb.user.name;
          await sendTerminationEmail(email, name, expDb.name, "Managed Database");
        } catch (emailErr) {
          console.error(`Failed to send database termination email:`, emailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired database ${expDb.id}:`, termErr);
      }
    }

    // ----------------------------------------------------
    // PROCESS MANAGED APPLICATIONS (HOURLY BILLING)
    // ----------------------------------------------------
    let appProcessed = 0;
    let appSuspended = 0;
    let appTerminated = 0;

    // 1. Process active apps for hourly burn
    const activeApps = await prisma.appService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        billingMode: 'PAYG',
        hourlyRate: { gt: 0 }
      },
      include: { user: true }
    });

    for (const app of activeApps) {
      const costThisHour = app.hourlyRate;

      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: app.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } }
          });
          if (updateResult.count === 0) throw new Error("INSUFFICIENT_BALANCE");

          await tx.appService.update({
            where: { id: app.id },
            data: {
              accumulatedCost: { increment: costThisHour },
              lastBilledAt: now
            }
          });

          const { upsertPaygRunningInvoice } = await import('@/lib/payg-invoice');
          await upsertPaygRunningInvoice(tx, {
            userId: app.userId,
            serviceIdField: 'appServiceId',
            serviceId: app.id,
            type: 'MANAGED_APP',
            amountToAdd: costThisHour,
            serviceName: app.name,
            fallbackAmount: (app.accumulatedCost || 0) + costThisHour,
          });
        });
        appProcessed++;
      } catch (e: any) {
        if (e.message === "INSUFFICIENT_BALANCE") {
          appSuspended++;
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.appService.update({
            where: { id: app.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for Pay as You Go hourly application billing.',
              terminationDate: defaultTermination
            }
          });

          // Stop application pod on K8s (scale to 0)
          try {
            const { stopAppService } = await import('@/lib/k8s-app');
            await stopAppService(app as any);
          } catch (stopErr) {
            console.error(`Failed to stop app pod for App ${app.id}:`, stopErr);
          }

          // Send 3-day grace period suspension email to user and admin
          try {
            const { sendAppSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('@/lib/email');
            const email = decryptDeterministic(app.user.email) || app.user.email;
            const name = decryptDeterministic(app.user.name) || app.user.name;
            await sendAppSuspendedGracePeriodEmail({
              email,
              userName: name,
              appName: app.name,
              appType: app.appType,
              terminationDate: defaultTermination,
              hourlyRate: app.hourlyRate,
              reason: 'Insufficient balance for Pay as You Go hourly application billing'
            });
            await sendAdminServiceSuspendedEmail(name, email, app.name, "Managed Application").catch(e => console.error(e));
          } catch (emailErr) {
            console.error(`Failed to send app suspension email for App ${app.id}:`, emailErr);
          }
        }
      }
    }

    // 2. Terminate suspended apps that reached 3-day grace period
    const expiredApps = await prisma.appService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { lte: now }
      },
      include: { user: true }
    });

    for (const expApp of expiredApps) {
      try {
        const { deleteAppService } = await import('@/lib/k8s-app');
        await deleteAppService(expApp as any);
        await prisma.appService.update({
          where: { id: expApp.id },
          data: { status: 'TERMINATED' }
        });
        await settleServicePaygInvoices(prisma, {
          userId: expApp.userId,
          serviceIdField: 'appServiceId',
          serviceId: expApp.id,
          serviceName: expApp.name,
          type: 'MANAGED_APP',
        });
        appTerminated++;

        // Send termination notification email
        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(expApp.user.email) || expApp.user.email;
          const name = decryptDeterministic(expApp.user.name) || expApp.user.name;
          await sendTerminationEmail(email, name, expApp.name, "Managed Application");
        } catch (emailErr) {
          console.error(`Failed to send app termination email:`, emailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired app ${expApp.id}:`, termErr);
      }
    }

    // ----------------------------------------------------
    // PROCESS OBJECT STORAGE HOURLY BILLING (PAYG + 3-DAY GRACE)
    // ----------------------------------------------------
    let objProcessed = 0;
    let objSuspended = 0;
    let objTerminated = 0;

    // ----------------------------------------------------
    // PROCESS APP PLATFORM HOURLY BILLING (PAYG + 3-DAY GRACE)
    // ----------------------------------------------------
    let appPlatformProcessed = 0;
    let appPlatformSuspended = 0;
    let appPlatformTerminated = 0;

    const activeAppPlatforms = await prisma.appPlatformService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        billingMode: 'PAYG',
        hourlyRate: { gt: 0 }
      },
      include: { user: true }
    });

    for (const app of activeAppPlatforms) {
      const costThisHour = app.hourlyRate;

      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: app.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } }
          });
          if (updateResult.count === 0) throw new Error("INSUFFICIENT_BALANCE");

          await tx.appPlatformService.update({
            where: { id: app.id },
            data: {
              accumulatedCost: { increment: costThisHour },
              lastBilledAt: now
            }
          });

          const { upsertPaygRunningInvoice } = await import('@/lib/payg-invoice');
          await upsertPaygRunningInvoice(tx, {
            userId: app.userId,
            serviceIdField: 'appPlatformServiceId',
            serviceId: app.id,
            type: 'APP_PLATFORM',
            amountToAdd: costThisHour,
            serviceName: app.name,
            fallbackAmount: (app.accumulatedCost || 0) + costThisHour,
          });
        });
        appPlatformProcessed++;
      } catch (e: any) {
        if (e.message === "INSUFFICIENT_BALANCE") {
          appPlatformSuspended++;
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.appPlatformService.update({
            where: { id: app.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for Pay as You Go hourly App Platform billing.',
              terminationDate: defaultTermination
            }
          });

          // Stop app pod on K8s (scale to 0)
          try {
            const { scaleAppPlatform } = await import('@/lib/k8s-app-platform');
            await scaleAppPlatform(app as any, 0);
          } catch (stopErr) {
            console.error(`Failed to stop pod for App Platform ${app.id}:`, stopErr);
          }

          // Send 3-day grace period suspension email
          try {
            const { sendAppSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('@/lib/email');
            const email = decryptDeterministic(app.user.email) || app.user.email;
            const name = decryptDeterministic(app.user.name) || app.user.name;
            await sendAppSuspendedGracePeriodEmail({
              email,
              userName: name,
              appName: app.name,
              appType: app.buildType,
              terminationDate: defaultTermination,
              hourlyRate: app.hourlyRate,
              reason: 'Insufficient balance for Pay as You Go hourly App Platform billing'
            });
            await sendAdminServiceSuspendedEmail(name, email, app.name, "App Platform").catch(e => console.error(e));
          } catch (emailErr) {
            console.error(`Failed to send app platform suspension email for ${app.id}:`, emailErr);
          }
        }
      }
    }

    // Terminate suspended app platforms that reached 3-day grace period
    const expiredAppPlatforms = await prisma.appPlatformService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { lte: now }
      },
      include: { user: true }
    });

    for (const expApp of expiredAppPlatforms) {
      try {
        const { deleteAppPlatformResources } = await import('@/lib/k8s-app-platform');
        await deleteAppPlatformResources(expApp as any);
        await prisma.appPlatformService.update({
          where: { id: expApp.id },
          data: { status: 'TERMINATED' }
        });
        await settleServicePaygInvoices(prisma, {
          userId: expApp.userId,
          serviceIdField: 'appPlatformServiceId',
          serviceId: expApp.id,
          serviceName: expApp.name,
          type: 'APP_PLATFORM',
        });
        appPlatformTerminated++;

        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(expApp.user.email) || expApp.user.email;
          const name = decryptDeterministic(expApp.user.name) || expApp.user.name;
          await sendTerminationEmail(email, name, expApp.name, "App Platform");
        } catch (emailErr) {
          console.error(`Failed to send app platform termination email:`, emailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired app platform ${expApp.id}:`, termErr);
      }
    }

    const activeObjStorages = await prisma.objectStorageService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        billingMode: 'PAYG',
        hourlyRate: { gt: 0 },
      },
      include: { user: true },
    });

    for (const obj of activeObjStorages) {
      const costThisHour = obj.hourlyRate;
      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: obj.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } },
          });
          if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

          await tx.objectStorageService.update({
            where: { id: obj.id },
            data: {
              accumulatedCost: { increment: costThisHour },
              lastBilledAt: now,
            },
          });

          const { upsertPaygRunningInvoice } = await import('@/lib/payg-invoice');
          await upsertPaygRunningInvoice(tx, {
            userId: obj.userId,
            serviceIdField: 'objectStorageServiceId',
            serviceId: obj.id,
            type: 'OBJECT_STORAGE',
            amountToAdd: costThisHour,
            serviceName: obj.name,
            fallbackAmount: (obj.accumulatedCost || 0) + costThisHour,
          });
        });
        objProcessed++;
      } catch (e: any) {
        if (e.message === 'INSUFFICIENT_BALANCE') {
          objSuspended++;
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.objectStorageService.update({
            where: { id: obj.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for Pay as You Go hourly object storage billing.',
              terminationDate: defaultTermination,
            },
          });

          try {
            const { suspendObjectStorageInfrastructure } = await import('@/lib/customer-rustfs');
            await suspendObjectStorageInfrastructure(obj.id);
          } catch (stopErr) {
            console.error(`Failed to disable keys for ObjectStorage ${obj.id}:`, stopErr);
          }

          try {
            const { sendAdminServiceSuspendedEmail } = await import('@/lib/email');
            const email = decryptDeterministic(obj.user.email) || obj.user.email;
            const name = decryptDeterministic(obj.user.name) || obj.user.name;
            await sendPaygSuspendedEmail(email, name, `${obj.name} (${obj.planName})`, 'Insufficient balance for hourly billing');
            await sendAdminServiceSuspendedEmail(name, email, obj.name, 'Object Storage').catch((err) => console.error(err));
          } catch (emailErr) {
            console.error(`Failed to send object storage suspension email ${obj.id}:`, emailErr);
          }
        }
      }
    }

    const expiredObjStorages = await prisma.objectStorageService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { lte: now },
      },
      include: { user: true },
    });

    for (const expObj of expiredObjStorages) {
      try {
        const { terminateObjectStorageInfrastructure } = await import('@/lib/customer-rustfs');
        await terminateObjectStorageInfrastructure(expObj.id);
        await prisma.objectStorageKey.deleteMany({ where: { serviceId: expObj.id } });
        await prisma.objectStorageBucket.deleteMany({ where: { serviceId: expObj.id } });
        await prisma.objectStorageService.update({
          where: { id: expObj.id },
          data: { status: 'TERMINATED' },
        });
        await settleServicePaygInvoices(prisma, {
          userId: expObj.userId,
          serviceIdField: 'objectStorageServiceId',
          serviceId: expObj.id,
          serviceName: expObj.name,
          type: 'OBJECT_STORAGE',
        });
        objTerminated++;

        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(expObj.user.email) || expObj.user.email;
          const name = decryptDeterministic(expObj.user.name) || expObj.user.name;
          await sendTerminationEmail(email, name, expObj.planName, expObj.name);
        } catch (emailErr) {
          console.error('Failed to send object storage termination email:', emailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired object storage ${expObj.id}:`, termErr);
      }
    }

    // ----------------------------------------------------
    // 8. EMAIL & SMTP RELAY SERVICES (PAYG)
    // ----------------------------------------------------
    const activeEmailServices = await prisma.emailService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        billingMode: 'PAYG',
        hourlyRate: { gt: 0 },
      },
      include: { user: true },
    });

    for (const mailSvc of activeEmailServices) {
      const costThisHour = mailSvc.hourlyRate;
      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: mailSvc.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } },
          });
          if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

          await tx.emailService.update({
            where: { id: mailSvc.id },
            data: {
              accumulatedCost: { increment: costThisHour },
              lastBilledAt: now,
            },
          });

          const { upsertPaygRunningInvoice } = await import('@/lib/payg-invoice');
          await upsertPaygRunningInvoice(tx, {
            userId: mailSvc.userId,
            serviceIdField: 'emailServiceId',
            serviceId: mailSvc.id,
            type: 'EMAIL_SMTP',
            amountToAdd: costThisHour,
            serviceName: mailSvc.name,
            fallbackAmount: (mailSvc.accumulatedCost || 0) + costThisHour,
            extraDetails: {
              planName: mailSvc.planName,
              storageGb: mailSvc.storageGb,
              storage: formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb),
              billingMode: mailSvc.billingMode,
            },
          });
        });
      } catch (e: any) {
        if (e.message === 'INSUFFICIENT_BALANCE') {
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.emailService.update({
            where: { id: mailSvc.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for Pay as You Go hourly email/SMTP billing.',
              terminationDate: defaultTermination,
            },
          });

          try {
            const mailboxes = await prisma.emailMailbox.findMany({
              where: { serviceId: mailSvc.id },
              select: { id: true, email: true },
            });
            const { setMailboxSuspendedOnNode } = await import('@/lib/kumo-mail');
            for (const mb of mailboxes) {
              await setMailboxSuspendedOnNode(mb.email, true).catch(() => {});
            }
            await prisma.emailMailbox.updateMany({
              where: { serviceId: mailSvc.id },
              data: { isSuspended: true },
            });
          } catch (stopErr) {
            console.error(`Failed to suspend mailboxes for EmailService ${mailSvc.id}:`, stopErr);
          }

          try {
            const { sendAdminServiceSuspendedEmail } = await import('@/lib/email');
            const email = decryptDeterministic(mailSvc.user.email) || mailSvc.user.email;
            const name = decryptDeterministic(mailSvc.user.name) || mailSvc.user.name;
            await sendPaygSuspendedEmail(email, name, `${mailSvc.name} (${mailSvc.planName})`, 'Insufficient balance for hourly billing');
            await sendAdminServiceSuspendedEmail(name, email, mailSvc.name, 'Email & SMTP Relay').catch((err) => console.error(err));
          } catch (emailErr) {
            console.error(`Failed to send email service suspension email ${mailSvc.id}:`, emailErr);
          }
        }
      }
    }

    const expiredEmailServices = await prisma.emailService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { lte: now },
      },
      include: { user: true },
    });

    for (const expMail of expiredEmailServices) {
      try {
        const [mailboxes, domains] = await Promise.all([
          prisma.emailMailbox.findMany({ where: { serviceId: expMail.id }, select: { email: true } }),
          prisma.emailDomain.findMany({ where: { serviceId: expMail.id }, select: { domain: true } }),
        ]);
        const { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailboxOnNode, deleteMailDomainOnNode } = await import('@/lib/kumo-mail');
        const { preserveSharedMailDomainBeforeDelete } = await import('@/lib/email-shared-domain');
        for (const mb of mailboxes) {
          await deleteMailboxOnNode(mb.email).catch(() => {});
        }
        for (const dom of domains) {
          await deleteMailDomainOnNode(dom.domain).catch(() => {});
        }
        await preserveSharedMailDomainBeforeDelete({ serviceId: expMail.id });
        await prisma.emailMailbox.deleteMany({ where: { serviceId: expMail.id } });
        await prisma.emailDomain.deleteMany({
          where: { serviceId: expMail.id, domain: { not: DEFAULT_SHARED_MAIL_DOMAIN } },
        });
        await prisma.emailService.update({
          where: { id: expMail.id },
          data: { status: 'TERMINATED' },
        });
        await settleServicePaygInvoices(prisma, {
          userId: expMail.userId,
          serviceIdField: 'emailServiceId',
          serviceId: expMail.id,
          serviceName: expMail.name,
          type: 'EMAIL_SMTP',
        });

        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(expMail.user.email) || expMail.user.email;
          const name = decryptDeterministic(expMail.user.name) || expMail.user.name;
          await sendTerminationEmail(email, name, expMail.planName, expMail.name);
        } catch (emailErr) {
          console.error('Failed to send email service termination email:', emailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired email service ${expMail.id}:`, termErr);
      }
    }

    // ----------------------------------------------------
    // 9. WHATSAPP OTP GATEWAY SERVICES (PAYG)
    // ----------------------------------------------------
    const activeWaServices = prisma.whatsAppService?.findMany
      ? await prisma.whatsAppService.findMany({
          where: {
            status: { in: ['RUNNING', 'STOPPED'] },
            billingMode: 'PAYG',
            hourlyRate: { gt: 0 },
          },
          include: { user: true },
        })
      : [];

    for (const waSvc of activeWaServices) {
      const costThisHour = waSvc.hourlyRate;
      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: waSvc.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } },
          });
          if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

          await tx.whatsAppService.update({
            where: { id: waSvc.id },
            data: {
              accumulatedCost: { increment: costThisHour },
              lastBilledAt: now,
            },
          });

          const { upsertPaygRunningInvoice } = await import('@/lib/payg-invoice');
          await upsertPaygRunningInvoice(tx, {
            userId: waSvc.userId,
            serviceIdField: 'whatsappServiceId',
            serviceId: waSvc.id,
            type: 'WHATSAPP_OTP',
            amountToAdd: costThisHour,
            serviceName: waSvc.name,
            fallbackAmount: (waSvc.accumulatedCost || 0) + costThisHour,
            extraDetails: {
              planName: waSvc.planName,
              maxDevices: waSvc.maxDevices,
              dailySendLimit: waSvc.dailySendLimit,
              billingMode: waSvc.billingMode,
            },
          });
        });
      } catch (e: any) {
        if (e.message === 'INSUFFICIENT_BALANCE') {
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.whatsAppService.update({
            where: { id: waSvc.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for Pay as You Go hourly WhatsApp OTP billing.',
              terminationDate: defaultTermination,
            },
          });

          try {
            const sessions = await prisma.whatsAppSession.findMany({
              where: { serviceId: waSvc.id },
              select: { id: true, sessionKey: true },
            });
            const { pauseWaSessionOnNode } = await import('@/lib/wa-gateway');
            for (const sess of sessions) {
              await pauseWaSessionOnNode(sess.sessionKey).catch(() => {});
            }
            await prisma.whatsAppSession.updateMany({
              where: { serviceId: waSvc.id },
              data: { status: 'PAUSED' },
            });
          } catch (stopErr) {
            console.error(`Failed to pause WA sessions for WhatsAppService ${waSvc.id}:`, stopErr);
          }

          try {
            const { sendAdminServiceSuspendedEmail } = await import('@/lib/email');
            const email = decryptDeterministic(waSvc.user.email) || waSvc.user.email;
            const name = decryptDeterministic(waSvc.user.name) || waSvc.user.name;
            await sendPaygSuspendedEmail(email, name, `${waSvc.name} (${waSvc.planName})`, 'Insufficient balance for hourly billing');
            await sendAdminServiceSuspendedEmail(name, email, waSvc.name, 'WhatsApp OTP Gateway').catch((err) => console.error(err));
          } catch (waEmailErr) {
            console.error(`Failed to send WA service suspension email ${waSvc.id}:`, waEmailErr);
          }
        }
      }
    }

    const expiredWaServices = prisma.whatsAppService?.findMany
      ? await prisma.whatsAppService.findMany({
          where: {
            status: 'SUSPENDED',
            terminationDate: { lte: now },
          },
          include: { user: true },
        })
      : [];

    for (const expWa of expiredWaServices) {
      try {
        const sessions = await prisma.whatsAppSession.findMany({
          where: { serviceId: expWa.id },
          select: { sessionKey: true },
        });
        const { deleteWaSessionOnNode } = await import('@/lib/wa-gateway');
        for (const sess of sessions) {
          await deleteWaSessionOnNode(sess.sessionKey).catch(() => {});
        }
        await prisma.whatsAppSession.deleteMany({ where: { serviceId: expWa.id } });
        await prisma.whatsAppService.update({
          where: { id: expWa.id },
          data: { status: 'TERMINATED' },
        });
        await settleServicePaygInvoices(prisma, {
          userId: expWa.userId,
          serviceIdField: 'whatsappServiceId',
          serviceId: expWa.id,
          serviceName: expWa.name,
          type: 'WHATSAPP_OTP',
        });

        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(expWa.user.email) || expWa.user.email;
          const name = decryptDeterministic(expWa.user.name) || expWa.user.name;
          await sendTerminationEmail(email, name, expWa.planName, expWa.name);
        } catch (waTermEmailErr) {
          console.error('Failed to send WA service termination email:', waTermEmailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired WA service ${expWa.id}:`, termErr);
      }
    }

    // ----------------------------------------------------
    // PROCESS NAT VPS HOURLY BILLING (PAYG + 3-DAY GRACE)
    // ----------------------------------------------------
    let natVpsProcessed = 0;
    let natVpsSuspended = 0;
    let natVpsTerminated = 0;

    const activeNatVps = prisma.natVpsService?.findMany
      ? await prisma.natVpsService.findMany({
          where: {
            status: { in: ['RUNNING', 'STOPPED'] },
            billingMode: 'PAYG',
            hourlyRate: { gt: 0 },
          },
          include: { user: true },
        })
      : [];

    for (const nv of activeNatVps) {
      const costThisHour = nv.hourlyRate;

      try {
        await prisma.$transaction(async (tx) => {
          const updateResult = await tx.user.updateMany({
            where: { id: nv.userId, balance: { gte: costThisHour } },
            data: { balance: { decrement: costThisHour } },
          });
          if (updateResult.count === 0) throw new Error('INSUFFICIENT_BALANCE');

          await tx.natVpsService.update({
            where: { id: nv.id },
            data: {
              accumulatedCost: { increment: costThisHour },
              lastBilledAt: now,
            },
          });

          const { upsertPaygRunningInvoice } = await import('@/lib/payg-invoice');
          await upsertPaygRunningInvoice(tx, {
            userId: nv.userId,
            serviceIdField: 'natVpsServiceId',
            serviceId: nv.id,
            type: 'NAT_VPS',
            amountToAdd: costThisHour,
            serviceName: nv.name,
            fallbackAmount: (nv.accumulatedCost || 0) + costThisHour,
          });
        });
        natVpsProcessed++;
      } catch (e: any) {
        if (e.message === 'INSUFFICIENT_BALANCE') {
          natVpsSuspended++;
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.natVpsService.update({
            where: { id: nv.id },
            data: {
              status: 'SUSPENDED',
              suspendReason: 'Insufficient balance for hourly billing',
              terminationDate: defaultTermination,
            },
          });
          const { recordNatVpsLog } = await import('@/lib/nat-vps-log');
          await recordNatVpsLog({
            natVpsId: nv.id,
            action: 'SUSPEND',
            actor: 'SYSTEM',
            detail: 'Suspended due to insufficient balance for PAYG hourly billing (3-day grace period).',
          });

          try {
            const { scaleNatVpsDeployment } = await import('@/lib/k8s-nat-vps');
            await scaleNatVpsDeployment(nv as any, 0);
          } catch (stopErr) {
            console.error(`Failed to stop pod for NAT VPS ${nv.id}:`, stopErr);
          }

          try {
            const { sendAppSuspendedGracePeriodEmail, sendAdminServiceSuspendedEmail } = await import('@/lib/email');
            const email = decryptDeterministic(nv.user.email) || nv.user.email;
            const name = decryptDeterministic(nv.user.name) || nv.user.name;
            await sendAppSuspendedGracePeriodEmail({
              email,
              userName: name,
              appName: nv.name,
              appType: `NAT VPS (${nv.osTemplate})`,
              terminationDate: defaultTermination,
              hourlyRate: nv.hourlyRate,
              reason: 'Insufficient balance for Pay as You Go hourly NAT VPS billing',
            });
            await sendAdminServiceSuspendedEmail(name, email, nv.name, 'NAT VPS').catch((err) => console.error(err));
          } catch (emailErr) {
            console.error(`Failed to send NAT VPS suspension email for ${nv.id}:`, emailErr);
          }
        }
      }
    }

    const expiredNatVps = prisma.natVpsService?.findMany
      ? await prisma.natVpsService.findMany({
          where: {
            status: 'SUSPENDED',
            terminationDate: { lte: now },
          },
          include: { user: true },
        })
      : [];

    for (const expNv of expiredNatVps) {
      try {
        const { isResourceExhaustionSuspension } = await import('@/lib/nat-vps-abuse');
        if (isResourceExhaustionSuspension(expNv.suspendReason)) {
          await prisma.natVpsService.update({
            where: { id: expNv.id },
            data: { terminationDate: null },
          }).catch(() => {});
          continue;
        }
        const { deleteNatVpsResources } = await import('@/lib/k8s-nat-vps');
        await deleteNatVpsResources(expNv as any);
        await prisma.natVpsService.update({
          where: { id: expNv.id },
          data: { status: 'TERMINATED' },
        });
        await settleServicePaygInvoices(prisma, {
          userId: expNv.userId,
          serviceIdField: 'natVpsServiceId',
          serviceId: expNv.id,
          serviceName: expNv.name,
          type: 'NAT_VPS',
        });
        natVpsTerminated++;

        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(expNv.user.email) || expNv.user.email;
          const name = decryptDeterministic(expNv.user.name) || expNv.user.name;
          await sendTerminationEmail(email, name, expNv.name, 'NAT VPS');
        } catch (emailErr) {
          console.error('Failed to send NAT VPS termination email:', emailErr);
        }
      } catch (termErr) {
        console.error(`Failed to terminate expired NAT VPS ${expNv.id}:`, termErr);
      }
    }

    // ----------------------------------------------------
    // LOW BALANCE NOTIFICATIONS (ALL PAYG SERVICES)
    // Checks all active services (VPS, IPs, Subscriptions)
    // and sends warning email to customers with remaining runtime <= 24 hours.
    // ----------------------------------------------------
    let lowBalanceSummary: any = null;
    try {
      const { checkAndSendLowBalanceAlerts } = await import('@/lib/low-balance-alert');
      lowBalanceSummary = await checkAndSendLowBalanceAlerts();
    } catch (lowBalanceErr) {
      console.error("Hourly billing low balance alert error:", lowBalanceErr);
    }

    const billingSummary = {
      subscriptions: {
        processed: processedCount,
        suspended: suspendedCount,
        terminated: subTerminated
      },
      vps: {
        processed: vpsProcessed,
        suspended: vpsSuspended,
        ghostErrors: typeof ghostErrors !== 'undefined' ? ghostErrors : []
      },
      reservedIps: { processed: ipProcessed, insufficientBalance: ipReleased },
      databases: { processed: dbProcessed, suspended: dbSuspended, terminated: dbTerminated },
      apps: { processed: appProcessed, suspended: appSuspended, terminated: appTerminated },
      appPlatform: { processed: appPlatformProcessed, suspended: appPlatformSuspended, terminated: appPlatformTerminated },
      objectStorage: { processed: objProcessed, suspended: objSuspended, terminated: objTerminated },
      natVps: { processed: natVpsProcessed, suspended: natVpsSuspended, terminated: natVpsTerminated },
      lowBalanceAlerts: lowBalanceSummary
    };

    logger.info('Hourly Billing Executed', {
      event: 'billing.execution',
      ...billingSummary
    });

    return NextResponse.json({
      success: true,
      message: 'Hourly billing processed',
      data: billingSummary
    });
  } catch (error) {
    console.error("Hourly billing cron error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
