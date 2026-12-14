import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { 
  sendBillingReminderEmail, 
  sendSuspensionEmail, 
  sendAutoRenewDisabledSuspensionEmail, 
  sendTerminationEmail, 
  sendRenewalInvoiceEmail, 
  sendAdminServiceSuspendedEmail,
  sendVpsSuspendedGracePeriodEmail,
  sendVpcDeletedEmail
} from '@/lib/email';
import { decryptDeterministic } from '@/lib/encryption';
import { ProxmoxClient } from '@/lib/proxmox';
import { createDuitkuTransaction } from '@/lib/duitku';
import { attemptAutoUnsuspendAll } from '@/lib/auto-unsuspend';
import { cleanupUserCloudflareResourcesIfNoActiveVps } from '@/lib/cloudflare-cleanup';
import { verifyCronSecret } from '@/lib/cron-auth';


function generateOrderId(prefix: string = 'INV') {
  const timestamp = Date.now().toString();
  const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
  return `${prefix}-${timestamp}-${random}`;
}

export const dynamic = 'force-dynamic';

// This endpoint should ONLY be called by the internal cron job with the CRON_SECRET header.
export async function GET(req: Request) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const now = new Date();
    let generatedInvoices = 0;
    
    // ============================================
    // SUBSCRIPTION BILLING
    // ============================================

    const threeDaysFromNowStart = new Date(now);
    threeDaysFromNowStart.setDate(threeDaysFromNowStart.getDate() + 3);
    threeDaysFromNowStart.setHours(0, 0, 0, 0);
    
    const threeDaysFromNowEnd = new Date(threeDaysFromNowStart);
    threeDaysFromNowEnd.setHours(23, 59, 59, 999);

    // 0. Renewal Invoices (H-3)
    const renewalSubs = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        expiresAt: { gte: threeDaysFromNowStart, lte: threeDaysFromNowEnd }
      },
      include: {
        user: true, plan: true,
        invoices: { where: { status: 'PENDING' } }
      }
    });

    for (const sub of renewalSubs) {
      try {
        if (sub.invoices.length === 0) {
          const merchantOrderId = generateOrderId();
          const email = decryptDeterministic(sub.user.email) || sub.user.email;
          const name = decryptDeterministic(sub.user.name) || sub.user.name;

          let success = false;
          
          if (sub.autoRenew) {
            try {
              await prisma.$transaction(async (tx) => {
                // SECURITY: Atomic lock to prevent Cron Overlap double-billing
                const lockedSub = await tx.subscription.updateMany({
                  where: { id: sub.id, expiresAt: sub.expiresAt },
                  data: { updatedAt: new Date() } // Lock it temporarily
                });
                
                if (lockedSub.count === 0) {
                  throw new Error('ALREADY_PROCESSED');
                }

                const updateResult = await tx.user.updateMany({
                  where: { id: sub.userId, balance: { gte: sub.lockedPrice } },
                  data: { balance: { decrement: sub.lockedPrice } }
                });

                if (updateResult.count === 0) {
                  throw new Error('INSUFFICIENT_BALANCE');
                }

                const newExpiry = new Date(sub.expiresAt || new Date());
                newExpiry.setMonth(newExpiry.getMonth() + 1);

                await tx.invoice.create({
                  data: {
                    invoiceNumber: merchantOrderId,
                    userId: sub.userId,
                    subscriptionId: sub.id,
                    amount: sub.lockedPrice,
                    status: 'PAID',
                    merchantOrderId: merchantOrderId,
                    paymentMethod: 'Account Balance',
                    type: 'SUBSCRIPTION',
                    paidAt: new Date()
                  }
                });

                await tx.subscription.update({
                  where: { id: sub.id },
                  data: { expiresAt: newExpiry }
                });
              });
              success = true;
              console.log(`Subscription ${sub.id} auto-renewed via balance deduction`);
            } catch (e: any) {
              // Expected if insufficient balance
            }
          }

          if (!success) {
            // Insufficient balance, create pending invoice
            await prisma.invoice.create({
              data: {
                invoiceNumber: merchantOrderId,
                userId: sub.userId,
                subscriptionId: sub.id,
                amount: sub.lockedPrice,
                status: 'PENDING',
                merchantOrderId: merchantOrderId,
                type: 'SUBSCRIPTION'
              }
            });

            await sendRenewalInvoiceEmail(email, name, sub.plan.name, sub.plan.service, sub.expiresAt, merchantOrderId, sub.lockedPrice).catch(e => console.error(e));
            console.log(`Subscription ${sub.id} generated PENDING invoice`);
          }
          generatedInvoices++;
        }
      } catch (e) {
        console.error(`Failed generating renewal invoice for sub ${sub.id}:`, e);
      }
    }
    
    // 1. Reminders (H-1)
    const tomorrowStart = new Date(now);
    tomorrowStart.setDate(tomorrowStart.getDate() + 1);
    tomorrowStart.setHours(0, 0, 0, 0);
    
    const tomorrowEnd = new Date(tomorrowStart);
    tomorrowEnd.setHours(23, 59, 59, 999);

    const expiringSubs = await prisma.subscription.findMany({
      where: { status: 'ACTIVE', expiresAt: { gte: tomorrowStart, lte: tomorrowEnd } },
      include: { user: true, plan: true }
    });

    for (const sub of expiringSubs) {
      try {
        const email = decryptDeterministic(sub.user.email) || sub.user.email;
        const name = decryptDeterministic(sub.user.name) || sub.user.name;
        await sendBillingReminderEmail(email, name, sub.plan.name, sub.plan.service, sub.expiresAt).catch(e => console.error(e));
      } catch (e) {
        console.error(`Failed reminder for sub ${sub.id}:`, e);
      }
    }

    // 2. Suspensions (H=0)
    const expiredSubs = await prisma.subscription.findMany({
      where: { status: 'ACTIVE', expiresAt: { lt: now } },
      include: { user: true, plan: true }
    });

    for (const sub of expiredSubs) {
      try {
        const defaultTermination = new Date(now);
        defaultTermination.setDate(defaultTermination.getDate() + 3);

        const isAutoRenewDisabled = !sub.autoRenew;
        const reason = isAutoRenewDisabled 
          ? 'Canceled by user (Auto-renew disabled)' 
          : 'Insufficient balance for subscription renewal';

        await prisma.subscription.update({
          where: { id: sub.id },
          data: { 
            status: 'SUSPENDED', 
            suspendReason: reason,
            terminationDate: defaultTermination
          }
        });
        const email = decryptDeterministic(sub.user.email) || sub.user.email;
        const name = decryptDeterministic(sub.user.name) || sub.user.name;
        
        if (isAutoRenewDisabled) {
          await sendAutoRenewDisabledSuspensionEmail(email, name, sub.plan.name, sub.plan.service).catch(e => console.error(e));
        } else {
          await sendSuspensionEmail(email, name, sub.plan.name, sub.plan.service).catch(e => console.error(e));
        }
        await sendAdminServiceSuspendedEmail(name, email, sub.plan.name, sub.plan.service).catch(e => console.error(e));


      } catch (e) {
        console.error(`Failed suspension for sub ${sub.id}:`, e);
      }
    }

    // 3. Terminations (H+3)
    const defaultThreeDays = new Date(now);
    defaultThreeDays.setDate(defaultThreeDays.getDate() + 3);

    // Self-heal any suspended subscription with missing terminationDate so it always gets a 3-day grace period
    await prisma.subscription.updateMany({
      where: { 
        status: 'SUSPENDED', 
        terminationDate: null 
      },
      data: { 
        terminationDate: defaultThreeDays 
      }
    });

    const terminatedSubs = await prisma.subscription.findMany({
      where: { 
        status: 'SUSPENDED', 
        terminationDate: { not: null, lte: now }
      },
      include: { user: true, plan: true },
      take: 20 // Process in chunks to prevent timeout
    });

    for (const sub of terminatedSubs) {
      try {
        // Anti-Race Condition: Lock the status to TERMINATING before termination
        const lockedSub = await prisma.subscription.updateMany({
          where: { id: sub.id, status: 'SUSPENDED' },
          data: { status: 'TERMINATING' }
        });
        
        if (lockedSub.count === 0) continue;

        await prisma.subscription.update({
          where: { id: sub.id },
          data: { status: 'TERMINATED' }
        });



        const email = decryptDeterministic(sub.user.email) || sub.user.email;
        const name = decryptDeterministic(sub.user.name) || sub.user.name;
        await sendTerminationEmail(email, name, sub.plan.name, sub.plan.service).catch(e => console.error(e));
      } catch (e) {
        console.error(`Failed termination for sub ${sub.id}:`, e);
        try {
          const nextRetry = new Date();
          nextRetry.setHours(nextRetry.getHours() + 1);
          await prisma.subscription.update({
            where: { id: sub.id },
            data: { status: 'SUSPENDED', terminationDate: nextRetry }
          });
        } catch (retryErr) {
          console.error("Failed to update retry date:", retryErr);
        }
      }
    }
    // ============================================
    // HOURLY SUBSCRIPTION MONTHLY INVOICE ROTATION
    // ============================================
    // For subscriptions with cycle='HOURLY' (File CDN, etc.),
    // the running invoice accumulates hourly charges. Every 30 days,
    // we finalize the running invoice and create a new one for the next cycle.
    // This is the same pattern as VPS monthly cycle rotation.

    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const hourlySubsWithOldInvoice = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        cycle: 'HOURLY'
      },
      include: {
        user: true,
        plan: true,
        invoices: {
          where: { reference: 'PAYG_RUNNING', type: 'SUBSCRIPTION' },
          orderBy: { createdAt: 'desc' as const },
          take: 1
        }
      }
    });

    for (const sub of hourlySubsWithOldInvoice) {
      try {
        const runningInvoice = sub.invoices[0];
        if (!runningInvoice) continue;

        // Only rotate if the running invoice is older than 30 days
        if (new Date(runningInvoice.createdAt) > thirtyDaysAgo) continue;

        await prisma.$transaction(async (tx) => {
          // Finalize the current running invoice
          await tx.invoice.update({
            where: { id: runningInvoice.id },
            data: { reference: 'PAYG_COMPLETED' }
          });

          // Create a new running invoice for the next billing cycle
          const merchantOrderId = generateOrderId('INV-PAYG');
          await tx.invoice.create({
            data: {
              invoiceNumber: merchantOrderId,
              userId: sub.userId,
              subscriptionId: sub.id,
              amount: 0,
              status: 'PAID',
              paymentMethod: 'Account Balance',
              merchantOrderId: merchantOrderId,
              type: 'SUBSCRIPTION',
              paidAt: new Date(),
              reference: 'PAYG_RUNNING',
              details: JSON.stringify({ type: 'PAYG_MONTHLY_CYCLE' })
            }
          });
        });

        console.log(`Subscription ${sub.id} monthly invoice rotation completed`);
      } catch (e) {
        console.error(`Failed monthly invoice rotation for subscription ${sub.id}:`, e);
      }
    }

    // ============================================
    // VPS PAYG & MONTHLY BILLING
    // ============================================


    // 0.5 VPS H-1 Suspension Warning
    const oneDayFromNowStart = new Date(now);
    oneDayFromNowStart.setHours(oneDayFromNowStart.getHours() + 24);
    const oneDayFromNowEnd = new Date(oneDayFromNowStart);
    oneDayFromNowEnd.setHours(23, 59, 59, 999);

    const vpsWarning = await prisma.vpsService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        expiresAt: { gte: oneDayFromNowStart, lte: oneDayFromNowEnd }
      },
      include: {
        user: true,
        invoices: { where: { status: 'PENDING', type: 'VPS' } }
      }
    });

    for (const vps of vpsWarning) {
      if (vps.invoices.length > 0) { // Only warn if there's an unpaid invoice
        const invoice = vps.invoices[0];
        if (vps.user.balance < invoice.amount) { // And balance is insufficient
          const email = decryptDeterministic(vps.user.email) || vps.user.email;
          const name = decryptDeterministic(vps.user.name) || vps.user.name;
          import('@/lib/email').then(({ sendSuspensionWarningEmail }) => {
            sendSuspensionWarningEmail(email, name, "VPS Server", "VPS").catch(console.error);
          });
        }
      }
    }

    // 1. VPS PAYG Monthly Cycle Rotation (H=0)
    // Since hourly-billing cron deducts from balance every hour,
    // the monthly billing just needs to rotate the running invoice:
    // - Finalize current running invoice
    // - Create a new running invoice for the next cycle
    // - Reset accumulatedCost and extend expiresAt
    const expiredVps = await prisma.vpsService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        expiresAt: { lt: now }
      },
      include: { 
        user: true, 
        vpc: true,
        invoices: { 
          where: { reference: 'PAYG_RUNNING', type: 'VPS' }, 
          orderBy: { createdAt: 'desc' as const },
          take: 1 
        } 
      }
    });

    for (const vps of expiredVps) {
      try {
        const hourlyRate = vps.hourlyRate || 0;
        const hasSufficientBalance = vps.isReseller
          ? vps.user.balance >= (hourlyRate * 730)
          : (vps.user.balance >= hourlyRate && vps.user.balance > 0);

        // A PAYG customer with sufficient balance must have their monthly cycle rotated
        // and keep running smoothly as an existing customer!
        if (vps.autoRenew || (!vps.isReseller && hasSufficientBalance)) {
          let paymentSuccess = true;
          const monthlyCost = vps.isReseller ? (vps.hourlyRate || 0) * 730 : 0;

          try {
            await prisma.$transaction(async (tx) => {
              // Extend the billing cycle by 1 month (atomic optimistic lock on expiresAt prevents overlap double-charge!)
              const newExpires = new Date(vps.expiresAt || now);
              if (newExpires < now) newExpires.setTime(now.getTime());
              newExpires.setMonth(newExpires.getMonth() + 1);

              const lockedVps = await tx.vpsService.updateMany({
                where: { id: vps.id, expiresAt: vps.expiresAt, status: { in: ['RUNNING', 'STOPPED'] } },
                data: {
                  expiresAt: newExpires,
                  accumulatedCost: 0,
                  autoRenew: true
                }
              });
              if (lockedVps.count === 0) {
                throw new Error('ALREADY_PROCESSED');
              }

              if (vps.isReseller && monthlyCost > 0) {
                const updateResult = await tx.user.updateMany({
                  where: { id: vps.userId, balance: { gte: monthlyCost } },
                  data: { balance: { decrement: monthlyCost } }
                });
                if (updateResult.count === 0) {
                  throw new Error('INSUFFICIENT_BALANCE');
                }
              }

              // Finalize the current running invoice
              const runningInvoice = vps.invoices[0];
              if (runningInvoice) {
                await tx.invoice.update({
                  where: { id: runningInvoice.id },
                  data: { reference: 'PAYG_COMPLETED' }
                });
              }

              // Track attached Reserved IPs baseline so hourly additions in the new cycle are exact
              const attachedIps = await tx.reservedIp.findMany({
                where: { vpsId: vps.id, isAttached: true }
              });
              const syncedIpCosts: Record<number, number> = {};
              for (const ip of attachedIps) {
                syncedIpCosts[ip.id] = ip.accumulatedCost;
              }

              // Create a new running invoice for the next billing cycle
              const merchantOrderId = generateOrderId('INV-PAYG');
              const invoiceAmount = vps.isReseller ? monthlyCost : 0;
              await tx.invoice.create({
                data: {
                  invoiceNumber: merchantOrderId,
                  userId: vps.userId,
                  vpsServiceId: vps.id,
                  amount: invoiceAmount,
                  status: 'PAID',
                  paymentMethod: 'Account Balance',
                  merchantOrderId: merchantOrderId,
                  type: 'VPS',
                  paidAt: new Date(),
                  reference: 'PAYG_RUNNING',
                  details: JSON.stringify({
                    type: 'PAYG_MONTHLY_CYCLE',
                    isReseller: vps.isReseller,
                    _syncedReservedIpCosts: syncedIpCosts
                  })
                }
              });
            });
          } catch (renewErr: any) {
            if (renewErr.message === 'ALREADY_PROCESSED') {
              paymentSuccess = true;
            } else if (renewErr.message === 'INSUFFICIENT_BALANCE') {
              paymentSuccess = false;
            } else {
              throw renewErr;
            }
          }

          if (!paymentSuccess) {
            // Insufficient balance for reseller upfront payment -> suspend
            const defaultTermination = new Date(now);
            defaultTermination.setDate(defaultTermination.getDate() + 3);

            await prisma.vpsService.update({
              where: { id: vps.id },
              data: { 
                status: 'SUSPENDED', 
                suspendReason: 'Insufficient balance for Reseller monthly renewal',
                terminationDate: defaultTermination
              }
            });
            
            const email = decryptDeterministic(vps.user.email) || vps.user.email;
            const name = decryptDeterministic(vps.user.name) || vps.user.name;
            await sendVpsSuspendedGracePeriodEmail({
              email,
              userName: name,
              vpsHostname: vps.hostname || "VPS Server",
              terminationDate: defaultTermination,
              reason: 'Insufficient balance for Reseller monthly renewal',
              vpcName: (vps as any).vpc?.name || null
            }).catch(e => console.error(e));
            await sendAdminServiceSuspendedEmail(name, email, vps.hostname || "VPS Server", "VPS").catch(e => console.error(e));
            
            try {
              const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
              if (server && vps.vmid) {
                const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
                await proxmox.stopVm(vps.node, vps.vmid);
              }
            } catch (e) {
              console.error(`Failed to stop VM ${vps.vmid} for suspension:`, e);
            }
          }
        } else {
          // autoRenew is off AND balance is insufficient → suspend
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          await prisma.vpsService.update({
            where: { id: vps.id },
            data: { 
              status: 'SUSPENDED', 
              suspendReason: 'Insufficient balance for Pay as You Go monthly renewal',
              terminationDate: defaultTermination
            }
          });
          
          const email = decryptDeterministic(vps.user.email) || vps.user.email;
          const name = decryptDeterministic(vps.user.name) || vps.user.name;
          await sendVpsSuspendedGracePeriodEmail({
            email,
            userName: name,
            vpsHostname: vps.hostname || "VPS Server",
            terminationDate: defaultTermination,
            hourlyRate: vps.hourlyRate || 0,
            reason: 'Insufficient balance for Pay as You Go monthly renewal',
            vpcName: (vps as any).vpc?.name || null
          }).catch(e => console.error(e));
          await sendAdminServiceSuspendedEmail(name, email, vps.hostname || "VPS Server", "VPS").catch(e => console.error(e));
          
          try {
            const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
            if (server && vps.vmid) {
              const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
              await proxmox.stopVm(vps.node, vps.vmid);
            }
          } catch (e) {
            console.error(`Failed to stop VM ${vps.vmid} for suspension:`, e);
          }
        }
      } catch (e) {
        console.error(`Failed monthly cycle rotation for VPS ${vps.id}:`, e);
      }
    }

    // 1.5 Auto-Unsuspend for all suspended services with autoRenew enabled & sufficient balance
    try {
      await attemptAutoUnsuspendAll();
    } catch (e) {
      console.error('Failed batch auto-unsuspend in cron:', e);
    }

    // 2. VPS Terminations (H+3)
    const defaultThreeDaysVps = new Date(now);
    defaultThreeDaysVps.setDate(defaultThreeDaysVps.getDate() + 3);

    // Self-heal any suspended VPS with missing terminationDate so it always gets a 3-day grace period
    await prisma.vpsService.updateMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: null
      },
      data: {
        terminationDate: defaultThreeDaysVps
      }
    });

    const terminatedVpsList = await prisma.vpsService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { not: null, lte: now },
        NOT: {
          suspendReason: {
            contains: '[ABUSE_LOCKED]'
          }
        }
      },
      include: { user: true, vpc: true },
      take: 10 // Safe limit for VPS termination to prevent timeout
    });

    for (const vps of terminatedVpsList) {
      try {
        // Anti-Race Condition: Lock status before termination
        const lockedVps = await prisma.vpsService.updateMany({
          where: { id: vps.id, status: 'SUSPENDED' },
          data: { status: 'TERMINATING' }
        });
        
        if (lockedVps.count === 0) continue;

        // Terminate on Proxmox FIRST
        const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
        if (server && vps.vmid) {
          const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
          try {
            const vmStatus = await proxmox.getVmStatus(vps.node, vps.vmid);
            if (vmStatus && vmStatus.status === 'running') {
              await proxmox.stopVm(vps.node, vps.vmid);
              // Wait briefly for VM to stop fully before deleting
              await new Promise(r => setTimeout(r, 5000));
            }
            await proxmox.deleteVm(vps.node, vps.vmid);
          } catch (e: any) {
            // If the VM is already deleted or not found (code 500/404 with specific msg), it's safe to proceed.
            // Otherwise, we throw an error so the DB status is not updated, allowing it to retry next time.
            if (e && String(e.message).includes("does not exist")) {
               // VM already gone, safe to proceed
            } else {
               throw new Error(`Failed to delete VMID ${vps.vmid} from Proxmox: ${e.message}`);
            }
          }
        }

        const targetVpcId = vps.vpcId;
        const targetUserId = vps.userId;

        // Only after Proxmox deletion succeeds (or if no vmid exists), we update the DB
        await prisma.$transaction(async (tx) => {
          await tx.vpsService.update({
            where: { id: vps.id },
            data: { 
              status: 'TERMINATED',
              vmid: null,
              vpcIp: null,
              vpcId: null,
              terminationDate: new Date() 
            }
          });
          
          // Clean up IP assignment to prevent IP exhaustion
          await tx.vpsIpAssignment.deleteMany({
            where: { vpsId: vps.id }
          });

          const { settleServicePaygInvoices } = await import('@/lib/payg-invoice');
          await settleServicePaygInvoices(tx, {
            userId: vps.userId,
            vpsServiceId: vps.id,
          });

          // Detach reserved IPs so they remain owned and billed to the user
          await tx.reservedIp.updateMany({
            where: { vpsId: vps.id },
            data: { isAttached: false, vpsId: null }
          });
        });

        const email = decryptDeterministic(vps.user.email) || vps.user.email;
        const name = decryptDeterministic(vps.user.name) || vps.user.name;
        await sendTerminationEmail(email, name, vps.hostname || "VPS Server", "VPS").catch(e => console.error(e));

        // Auto-cleanup Cloudflare tunnels and domains if this user has no remaining active VPS services
        if (targetUserId) {
          cleanupUserCloudflareResourcesIfNoActiveVps(targetUserId).catch((err) => {
            console.error(`[Auto-Cleanup] Failed to cleanup Cloudflare resources for billing terminated VPS user ${targetUserId}:`, err);
          });
        }

        // Auto-cleanup unused VPC network and send email notification
        if (targetVpcId) {
          try {
            // Check if there are any remaining active/suspended VPS services in this VPC
            const remainingActiveVpsInVpc = await prisma.vpsService.count({
              where: {
                vpcId: targetVpcId,
                id: { not: vps.id },
                status: { notIn: ['TERMINATED', 'TERMINATING'] }
              }
            });

            if (remainingActiveVpsInVpc === 0) {
              const vpcToDelete = await prisma.vpcNetwork.findUnique({
                where: { id: targetVpcId },
                include: { router: true, peeringsA: true, peeringsB: true, user: true }
              });

              if (vpcToDelete) {
                const { deleteVpcFromMikrotik, deleteVpcPeeringFromMikrotik } = await import('@/lib/mikrotik');
                
                // Clean up any peerings first
                const allPeerings = [...vpcToDelete.peeringsA, ...vpcToDelete.peeringsB];
                for (const peering of allPeerings) {
                  try {
                    await deleteVpcPeeringFromMikrotik(vpcToDelete.router, peering.id);
                    await prisma.vpcPeering.delete({ where: { id: peering.id } }).catch(() => {});
                  } catch (peeringErr) {
                    console.error(`Failed to auto-cleanup peering ${peering.id}:`, peeringErr);
                  }
                }

                try {
                  await Promise.race([
                    deleteVpcFromMikrotik(vpcToDelete.router, vpcToDelete),
                    new Promise((_, reject) => setTimeout(() => reject(new Error("Mikrotik delete timed out after 30s")), 30000))
                  ]);
                } catch (routerErr: any) {
                  console.error(`Error removing VPC from router for terminated VPS ${vps.id}:`, routerErr?.message || routerErr);
                }

                await prisma.vpcNetwork.delete({ where: { id: vpcToDelete.id } });

                console.log(`Auto-cleaned up unused VPC ${vpcToDelete.name} (ID: ${vpcToDelete.id}) following VPS ${vps.id} termination.`);

                if (email) {
                  await sendVpcDeletedEmail(email, name, vpcToDelete.name, vpcToDelete.cidr).catch(err => {
                    console.error(`Failed to send VPC deleted email to ${email}:`, err);
                  });
                }
              }
            }
          } catch (vpcErr) {
            console.error(`Failed to auto-cleanup VPC ${targetVpcId} for terminated VPS ${vps.id}:`, vpcErr);
          }
        }
        
      } catch (e) {
        console.error(`Failed termination for VPS ${vps.id} (Will retry next run):`, e);
        try {
          const nextRetry = new Date();
          nextRetry.setHours(nextRetry.getHours() + 1);
          await prisma.vpsService.update({
            where: { id: vps.id },
            data: { status: 'SUSPENDED', terminationDate: nextRetry }
          });
        } catch (retryErr) {
          console.error("Failed to update retry date:", retryErr);
        }
      }
    }

    // ============================================
    // 2.5 MANAGED APPS & DATABASES (3-DAY GRACE PERIOD TERMINATIONS)
    // ============================================
    const defaultThreeDaysService = new Date(now);
    defaultThreeDaysService.setDate(defaultThreeDaysService.getDate() + 3);

    // Self-heal any suspended AppService with missing terminationDate so it gets 3 days grace
    await prisma.appService.updateMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: null
      },
      data: {
        terminationDate: defaultThreeDaysService
      }
    });

    const terminatedAppsList = await prisma.appService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { not: null, lte: now }
      },
      include: { user: true }
    });

    for (const app of terminatedAppsList) {
      try {
        const { deleteAppService } = await import('@/lib/k8s-app');
        await deleteAppService(app as any);
        await prisma.appService.update({
          where: { id: app.id },
          data: { status: 'TERMINATED' }
        });
        const { settleServicePaygInvoices } = await import('@/lib/payg-invoice');
        await settleServicePaygInvoices(prisma, {
          userId: app.userId,
          serviceIdField: 'appServiceId',
          serviceId: app.id,
          serviceName: app.name,
          type: 'MANAGED_APP',
        });

        // Send termination email notification
        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(app.user.email) || app.user.email;
          const name = decryptDeterministic(app.user.name) || app.user.name;
          await sendTerminationEmail(email, name, app.name, "Managed Application");
        } catch (emailErr) {
          console.error(`Failed to send app termination email:`, emailErr);
        }
      } catch (e) {
        console.error(`Failed to terminate expired app ${app.id}:`, e);
      }
    }

    // Self-heal any suspended DatabaseService with missing terminationDate so it gets 3 days grace
    await prisma.databaseService.updateMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: null
      },
      data: {
        terminationDate: defaultThreeDaysService
      }
    });

    const terminatedDbsList = await prisma.databaseService.findMany({
      where: {
        status: 'SUSPENDED',
        terminationDate: { not: null, lte: now }
      },
      include: { user: true }
    });

    for (const db of terminatedDbsList) {
      try {
        const { deleteDatabase } = await import('@/lib/k8s-database');
        await deleteDatabase(db.id, db.k8sNamespace || 'managed-db');
        await prisma.databaseService.update({
          where: { id: db.id },
          data: { status: 'TERMINATED' }
        });
        const { settleServicePaygInvoices } = await import('@/lib/payg-invoice');
        await settleServicePaygInvoices(prisma, {
          userId: db.userId,
          serviceIdField: 'databaseServiceId',
          serviceId: db.id,
          serviceName: db.name,
          type: 'MANAGED_DATABASE',
        });

        // Send termination email notification
        try {
          const { sendTerminationEmail } = await import('@/lib/email');
          const email = decryptDeterministic(db.user.email) || db.user.email;
          const name = decryptDeterministic(db.user.name) || db.user.name;
          await sendTerminationEmail(email, name, db.name, "Managed Database");
        } catch (emailErr) {
          console.error(`Failed to send database termination email:`, emailErr);
        }
      } catch (e) {
        console.error(`Failed to terminate expired database ${db.id}:`, e);
      }
    }

    // ============================================
    // RESERVED IPS BILLING
    // ============================================
    const expiredReservedIps = await prisma.reservedIp.findMany({
      where: {
        expiresAt: { lt: now },
        // PAYG Reserved IPs (hourlyRate > 0) are billed hourly by /api/cron/hourly-billing.
        // Never double-bill accumulatedCost here.
        hourlyRate: { lte: 0 },
      },
      include: { user: true }
    });

    for (const ip of expiredReservedIps) {
      const amountToPay = ip.accumulatedCost;
      
      let paymentSuccess = false;
      if (amountToPay > 0) {
        try {
          await prisma.$transaction(async (tx) => {
            const lockedIp = await tx.reservedIp.updateMany({
              where: { id: ip.id, expiresAt: ip.expiresAt },
              data: { updatedAt: new Date() }
            });
            if (lockedIp.count === 0) throw new Error('ALREADY_PROCESSED');

            const updateResult = await tx.user.updateMany({
              where: { id: ip.userId, balance: { gte: amountToPay } },
              data: { balance: { decrement: amountToPay } }
            });
            if (updateResult.count === 0) {
              throw new Error("INSUFFICIENT_BALANCE");
            }
          
          const merchantOrderId = generateOrderId() + '-RESIP';
          await tx.invoice.create({
            data: {
              invoiceNumber: merchantOrderId,
              userId: ip.userId,
              amount: amountToPay,
              status: 'PAID',
              paymentMethod: 'Account Balance',
              merchantOrderId: merchantOrderId,
              type: 'IP_RESERVATION',
              paidAt: new Date(),
              details: JSON.stringify({ reservedIpId: ip.id, ipAddress: ip.ipAddress })
            }
          });

          if (ip.autoRenew) {
            const newExpires = new Date(ip.expiresAt || now);
            newExpires.setMonth(newExpires.getMonth() + 1);

            await tx.reservedIp.update({
              where: { id: ip.id },
              data: { 
                expiresAt: newExpires,
                accumulatedCost: 0 
              }
            });
          } else {
            await tx.reservedIp.update({
              where: { id: ip.id },
              data: { accumulatedCost: 0 }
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
            console.error("Reserved IP Auto-deduct error:", e);
            paymentSuccess = true; // DO NOT release IP for transient DB errors
          }
        }
      } else if (amountToPay === 0) {
        paymentSuccess = true;
        if (ip.autoRenew) {
           const newExpires = new Date(ip.expiresAt || now);
           newExpires.setMonth(newExpires.getMonth() + 1);
           await prisma.reservedIp.update({
             where: { id: ip.id },
             data: { 
               expiresAt: newExpires,
               accumulatedCost: 0 
             }
           });
        }
      }

      if (!paymentSuccess || !ip.autoRenew) {
        // If payment failed for PAYG, create PENDING invoice
        if (!paymentSuccess && amountToPay > 0) {
           const merchantOrderId = generateOrderId() + '-RESIP';
           await prisma.invoice.create({
              data: {
                 invoiceNumber: merchantOrderId,
                 userId: ip.userId,
                 amount: amountToPay,
                 status: 'PENDING',
                 merchantOrderId: merchantOrderId,
                 type: 'IP_RESERVATION',
                 details: JSON.stringify({ reservedIpId: ip.id, ipAddress: ip.ipAddress, type: 'PAYG_MONTHLY_USAGE' })
              }
           });
        }

        // Insufficient balance or autoRenew off, release the IP
        if (ip.isAttached && ip.vpsId) {
          const defaultTermination = new Date(now);
          defaultTermination.setDate(defaultTermination.getDate() + 3);

          // Suspend the VPS it is attached to, to prevent exploit (using IP without paying reservation fee)
          await prisma.vpsService.update({
            where: { id: ip.vpsId },
            data: { 
              status: 'SUSPENDED', 
              suspendReason: `[SYSTEM] The attached Reserved IP (${ip.ipAddress}) has expired due to insufficient balance or disabled auto-renew.`,
              terminationDate: defaultTermination
            }
          });

          const vps = await prisma.vpsService.findUnique({
            where: { id: ip.vpsId },
            include: { user: true, vpc: true }
          });
          if (vps) {
            if (vps.vmid) {
              const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
              if (server) {
                const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
                await proxmox.stopVm(vps.node, vps.vmid).catch(err => console.error(`Failed to stop VM for reserved IP suspension:`, err));
              }
            }
            const email = decryptDeterministic(vps.user.email) || vps.user.email;
            const name = decryptDeterministic(vps.user.name) || vps.user.name;
            await sendVpsSuspendedGracePeriodEmail({
              email,
              userName: name,
              vpsHostname: vps.hostname || "VPS Server",
              terminationDate: defaultTermination,
              hourlyRate: vps.hourlyRate || 0,
              reason: `The attached Reserved IP (${ip.ipAddress}) has expired due to insufficient balance or disabled auto-renew`,
              vpcName: vps.vpc?.name || null
            }).catch(e => console.error(e));
          }
        }
        
        await prisma.reservedIp.delete({
          where: { id: ip.id }
        });
      }
    }



    // Rotate monthly PAYG_RUNNING invoices (30-day cycle) for all non-VPS PAYG services
    try {
      const { rotateServicePaygCycleInvoices, PAYG_CRON_CYCLE_MS } = await import('@/lib/payg-cycle-heal');
      const { rotated } = await rotateServicePaygCycleInvoices({ cycleMs: PAYG_CRON_CYCLE_MS, now });
      generatedInvoices += rotated;
    } catch (paygCycleErr) {
      console.error('Non-VPS PAYG cycle rotation error:', paygCycleErr);
    }

    // Renew MONTHLY-billed K8s & SaaS services (Database, Apps, App Platform, Object Storage, Email, WhatsApp, NAT VPS)
    let monthlyRenewals = { renewed: 0, suspended: 0, invoicesGenerated: 0 };
    try {
      const { processMonthlyServiceRenewals } = await import('@/lib/monthly-service-renewal');
      monthlyRenewals = await processMonthlyServiceRenewals(now);
      generatedInvoices += monthlyRenewals.invoicesGenerated;
    } catch (monthlyRenewalErr) {
      console.error('Monthly service renewal error:', monthlyRenewalErr);
    }

    return NextResponse.json({
      success: true,
      processed: {
        invoicesGenerated: generatedInvoices,
        suspensions: expiredSubs.length + expiredVps.length + monthlyRenewals.suspended,
        terminations: terminatedSubs.length + terminatedVpsList.length,
        monthlyRenewed: monthlyRenewals.renewed,
      }
    });
  } catch (error) {
    console.error('Billing Cron Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
