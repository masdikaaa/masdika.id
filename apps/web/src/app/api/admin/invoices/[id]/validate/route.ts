import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-middleware';
import { prisma } from '@/lib/prisma';
import { syncInvoiceToElastic } from '@/lib/sync-elasticsearch';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const resolvedParams = await params;
  const id = parseInt(resolvedParams.id);
  if (isNaN(id)) {
    return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
  }

  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: { subscription: { include: { plan: true } }, vpsService: true }
    });

    if (auth.impersonatedBy) {
      return NextResponse.json({ error: 'Manual invoice validation is not permitted during impersonation' }, { status: 403 });
    }

    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    if (invoice.status !== 'PENDING') {
      return NextResponse.json({ error: `Only PENDING invoices can be validated (current status: ${invoice.status})` }, { status: 400 });
    }

    if (invoice.type === 'TOP_UP') {
      let fee = 0;
      if (invoice.paymentMethod) {
        const pm = await prisma.paymentMethod.findFirst({ where: { name: invoice.paymentMethod } });
        if (pm) fee = Math.max(0, pm.fee || 0);
      }

      let parsedDiscount = 0;
      if (invoice.details) {
        try {
          const parsed = JSON.parse(invoice.details);
          if (typeof parsed?.discountAmount === 'number' && parsed.discountAmount > 0) {
            parsedDiscount = Math.floor(parsed.discountAmount);
          }
        } catch { /* ignore */ }
      }

      const netAmount = invoice.subtotal > 0
        ? Math.max(0, invoice.subtotal - parsedDiscount)
        : Math.max(0, invoice.amount - (invoice.taxAmount || 0) - fee);

      const credited = await prisma.$transaction(async (tx) => {
        const updatedInvoice = await tx.invoice.updateMany({
          where: { id, status: 'PENDING' },
          data: {
            status: 'PAID',
            paidAt: new Date(),
            reference: `MANUAL_VALIDATION_BY_ADMIN_${auth.userId}`
          }
        });
        if (updatedInvoice.count === 0) return false;

        const currentUser = await tx.user.findUnique({
          where: { id: invoice.userId },
          select: { balance: true }
        });
        const safeIncrement = Math.max(
          0,
          Math.min(netAmount, 2_000_000_000 - (currentUser?.balance || 0))
        );

        await tx.user.update({
          where: { id: invoice.userId },
          data: { balance: { increment: safeIncrement } }
        });
        return true;
      });

      if (!credited) {
        return NextResponse.json({ error: 'Invoice already paid or processed concurrently' }, { status: 400 });
      }

      syncInvoiceToElastic(id).catch(err => console.debug("ES sync validate:", err));

      // Process one-time Rp 5.000 affiliate commission if referred user topped up >= Rp 50.000
      try {
        const { processAffiliateTopupCommission } = await import('@/lib/affiliate');
        await processAffiliateTopupCommission({
          userId: invoice.userId,
          netTopupAmount: netAmount,
          paymentMethod: invoice.paymentMethod,
        });
      } catch (affErr) {
        console.error('Failed to process affiliate topup commission:', affErr);
      }

      // Apply eligible Top-Up Bonus Promo (e.g. Top Up Rp 50.000 get Rp 10.000 bonus)
      try {
        const { applyTopupBonusPromos } = await import('@/lib/topup-promo');
        await applyTopupBonusPromos({
          userId: invoice.userId,
          netTopupAmount: netAmount,
          paymentMethod: invoice.paymentMethod,
        });
      } catch (promoErr) {
        console.error('Failed to apply top-up bonus promo:', promoErr);
      }

      // Auto-unsuspend any suspended services (VPS, Subscriptions) if balance is now sufficient
      const { attemptAutoUnsuspendAllForUser } = await import('@/lib/auto-unsuspend');
      await attemptAutoUnsuspendAllForUser(invoice.userId).catch(console.error);

      // Clear low balance alert cooldown
      const { clearLowBalanceAlert } = await import('@/lib/low-balance-alert');
      await clearLowBalanceAlert(invoice.userId).catch(console.error);

      return NextResponse.json({ success: true });
    }

    // SECURITY: Use atomic updateMany strictly from PENDING to prevent Race Condition with incoming Webhooks
    const updatedInvoice = await prisma.invoice.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        reference: `MANUAL_VALIDATION_BY_ADMIN_${auth.userId}`
      }
    });

    if (updatedInvoice.count === 0) {
      return NextResponse.json({ error: 'Invoice already paid or processed concurrently' }, { status: 400 });
    }

    // Sync to Elasticsearch
    syncInvoiceToElastic(id).catch(err => console.debug("ES sync validate:", err));

    if (invoice.subscriptionId && invoice.subscription) {
      await prisma.subscription.update({
        where: { id: invoice.subscriptionId },
        data: { status: 'ACTIVE' }
      });

      // Cancel previous active subscriptions for the same service
      await prisma.subscription.updateMany({
        where: {
          userId: invoice.userId,
          status: 'ACTIVE',
          id: { not: invoice.subscriptionId },
          plan: { service: invoice.subscription.plan.service }
        },
        data: { status: 'UPGRADED' }
      });
    } else if (invoice.type === 'VPS' && invoice.vpsServiceId && invoice.vpsService) {
      const vps = invoice.vpsService;
      const now = new Date();
      
      if (vps.status === 'PENDING_PAYMENT') {
        const newExpires = new Date();
        newExpires.setMonth(newExpires.getMonth() + 1);

        await prisma.vpsService.update({
          where: { id: vps.id },
          data: { 
            status: 'PENDING',
            expiresAt: newExpires 
          }
        });
        
        import('@/lib/job-queue').then(({ JobQueueService }) => {
          JobQueueService.enqueue('PROVISION_VPS', {
            vpsId: vps.id,
            userId: vps.userId,
            hourlyRate: vps.hourlyRate
          }).catch(err => console.error(`VPS Provisioning enqueue failed for VPS ID ${vps.id}:`, err));
        });
      } else {
        // Renewal
        const newExpires = new Date(vps.expiresAt || now);
        if (newExpires < now) {
          newExpires.setTime(now.getTime());
        }
        newExpires.setMonth(newExpires.getMonth() + 1);

        const updateData: any = { expiresAt: newExpires };
        
        if (vps.status === 'SUSPENDED') {
          updateData.status = 'STOPPED';
          updateData.suspendReason = null;
        }
        
        await prisma.vpsService.update({
          where: { id: vps.id },
          data: updateData
        });

        // Automatically start VM if it was suspended
        if (vps.status === 'SUSPENDED') {
          const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
          if (server && vps.vmid) {
            import('@/lib/proxmox').then(async ({ ProxmoxClient }) => {
              const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
              await proxmox.startVm(vps.node, vps.vmid!).catch(console.error);
              
              await prisma.vpsService.update({
                where: { id: vps.id },
                data: { status: 'RUNNING' }
              });
            });
          }
        }
      }
    } else if (invoice.type === 'VPS_UPGRADE' && invoice.vpsServiceId && invoice.details) {
        const details = JSON.parse(invoice.details);
        const vps = await prisma.vpsService.findUnique({ where: { id: invoice.vpsServiceId } });
        const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });

        if (vps && server) {
          import('@/lib/proxmox').then(async ({ ProxmoxClient }) => {
            try {
              const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
              
              // Upgrade CPU and RAM if changed
              if ((details.newCpu > vps.cpuCores || details.newRam > vps.ramGb) && vps.vmid) {
                await proxmox.configVm(vps.node, vps.vmid, {
                  cores: details.newCpu,
                  memory: details.newRam * 1024,
                });
              }
          
              // Expand Disk if changed
              if (details.newDisk > vps.diskGb && vps.vmid) {
                try {
                  const vmConfig = await proxmox.getVmConfig(vps.node, vps.vmid);
                  let targetDisk = "scsi0";
                  for (const key of Object.keys(vmConfig)) {
                      if (/^(scsi|virtio|sata|ide)\d+$/.test(key)) {
                          if (vmConfig[key] && !vmConfig[key].includes("media=cdrom") && !vmConfig[key].includes("cloudinit")) {
                              targetDisk = key;
                              break;
                          }
                      }
                  }
                  await proxmox.resizeVmDisk(vps.node, vps.vmid, targetDisk, `${details.newDisk}G`);
                } catch (resizeErr) {
                  console.error(`Auto disk resize failed for VMID ${vps.vmid}:`, resizeErr);
                }
              }
              
              // Upgrade Bandwidth rate limit if changed
              const effectiveBandwidth = details.newBandwidth || vps.bandwidthMbps || 100;
              if (details.newBandwidth && details.newBandwidth > (vps.bandwidthMbps || 100) && vps.vmid) {
                const { bandwidthToProxmoxRate } = await import('@/lib/vps-bandwidth');
                const rateMBs = bandwidthToProxmoxRate(details.newBandwidth);
                const currentConfig = await proxmox.getVmConfig(vps.node, vps.vmid);
                const netConfigUpdates: Record<string, string> = {};
                for (let i = 0; i < 5; i++) {
                  const netKey = `net${i}`;
                  if (currentConfig[netKey]) {
                    let netStr = currentConfig[netKey];
                    if (netStr.includes("rate=")) {
                      netStr = netStr.replace(/rate=[0-9.]+/g, `rate=${rateMBs}`);
                    } else {
                      netStr = `${netStr},rate=${rateMBs}`;
                    }
                    netConfigUpdates[netKey] = netStr;
                  }
                }
                if (Object.keys(netConfigUpdates).length > 0) {
                  await proxmox.configVm(vps.node, vps.vmid, netConfigUpdates);
                }
              }

              // Network Upgrades (Add IPs)
              let networkConfigUpdate: any = {};
              if ((details.addIpv4Count > 0 || details.addIpv6Count > 0) && vps.vmid) {
                const { VpsProvisioningService } = await import('@/lib/vps-provisioning');
                const { bandwidthToProxmoxRate } = await import('@/lib/vps-bandwidth');
                const vmConfig = await proxmox.getVmConfig(vps.node, vps.vmid!);
                
                const getNextAvailableNetIndex = () => {
                  for (let i = 0; i < 10; i++) {
                    if (i === 1) continue; // Reserved strictly for VPC
                    if (vmConfig[`net${i}`] === undefined && networkConfigUpdate[`net${i}`] === undefined) {
                      return i;
                    }
                  }
                  return 10;
                };

                const provisionIps = async (count: number, ipVersion: number) => {
                   if (!count) return;
                   const pool = await prisma.ipPool.findFirst({ where: { version: ipVersion, type: 'PUBLIC' } });
                   if (!pool) return;

                   for (let i = 0; i < count; i++) {
                      try {
                         const ipAddress = await VpsProvisioningService.allocateIp(pool.id);
                         await prisma.vpsIpAssignment.create({
                           data: { vpsId: vps.id, ipPoolId: pool.id, ipAddress: ipAddress, isPrimary: false }
                         });

                         const cidrSuffix = pool.network.split('/')[1] || (ipVersion === 4 ? '24' : '64');
                         const ipKey = ipVersion === 4 ? 'ip' : 'ip6';
                         
                         const bridgeToUse = pool.type === 'PUBLIC' && server.publicNetworkBridge
                           ? server.publicNetworkBridge
                           : vps.networkBridge;

                         const nextNetIndex = getNextAvailableNetIndex();
                         const rateMBs = bandwidthToProxmoxRate(effectiveBandwidth);
                         networkConfigUpdate[`net${nextNetIndex}`] = `model=virtio,bridge=${bridgeToUse},rate=${rateMBs}`;
                         networkConfigUpdate[`ipconfig${nextNetIndex}`] = `${ipKey}=${ipAddress}/${cidrSuffix}`;
                      } catch (e) {
                         console.error(`Failed to provision IP version ${ipVersion} for VPS ${vps.id}`, e);
                      }
                   }
                };

                await provisionIps(details.addIpv4Count, 4);
                await provisionIps(details.addIpv6Count, 6);
                
                if (Object.keys(networkConfigUpdate).length > 0) {
                    await proxmox.configVm(vps.node, vps.vmid!, networkConfigUpdate);
                }
              }

              // Update Database
              await prisma.vpsService.update({
                where: { id: vps.id },
                data: {
                  cpuCores: details.newCpu || vps.cpuCores,
                  ramGb: details.newRam || vps.ramGb,
                  diskGb: details.newDisk || vps.diskGb,
                  ...(details.newBandwidth ? { bandwidthMbps: details.newBandwidth } : {}),
                  backupGb: details.newBackup !== undefined ? details.newBackup : vps.backupGb,
                  hourlyRate: details.newHourlyRate || vps.hourlyRate
                }
              });
            } catch (err) {
              console.error(`Failed to process VPS upgrade callback for invoice ${invoice.invoiceNumber}:`, err);
            }
          });
        }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Validation error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
