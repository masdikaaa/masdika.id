import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { validateCallbackSignature } from '@/lib/duitku';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { 
  sendCustomerPaymentSuccessEmail, 
  sendAdminNewOrderEmail, 
  sendReactivatedEmail,
  sendAdminServiceReactivatedEmail
} from '@/lib/email';
import { syncInvoiceToElastic } from '@/lib/sync-elasticsearch';


export async function POST(req: NextRequest) {
  try {
    const body = await req.text();
    
    // Duitku sends data either as x-www-form-urlencoded or json. Usually x-www-form-urlencoded
    const isUrlEncoded = req.headers.get('content-type')?.includes('application/x-www-form-urlencoded');
    
    let data: any;
    if (isUrlEncoded) {
      const params = new URLSearchParams(body);
      data = Object.fromEntries(params.entries());
    } else {
      data = JSON.parse(body);
    }

    const {
      merchantCode,
      amount,
      merchantOrderId,
      signature,
      reference,
      resultCode
    } = data;

    // Strict Type Checking to prevent Prisma injection and unexpected behavior
    if (
      !merchantCode || typeof merchantCode !== 'string' ||
      amount === undefined || amount === null || (typeof amount !== 'string' && typeof amount !== 'number') ||
      !merchantOrderId || typeof merchantOrderId !== 'string' ||
      !signature || typeof signature !== 'string'
    ) {
      return NextResponse.json({ error: 'Bad Request: Invalid parameter types' }, { status: 400 });
    }

    const expectedMerchantCode = (process.env.DUITKU_MERCHANT_CODE || '').trim();
    if (!expectedMerchantCode || merchantCode !== expectedMerchantCode) {
      console.error('[SECURITY] Duitku callback merchantCode mismatch');
      return NextResponse.json({ error: 'Invalid Merchant Code' }, { status: 401 });
    }

    const isValid = validateCallbackSignature(amount, merchantOrderId, signature);
    if (!isValid) {
      console.error('Invalid Duitku Callback Signature');
      return NextResponse.json({ error: 'Invalid Signature' }, { status: 401 });
    }

    const invoice = await prisma.invoice.findUnique({
      where: { merchantOrderId },
      include: { subscription: { include: { plan: true } }, user: true }
    });

    if (!invoice) {
      console.error('Invoice not found:', merchantOrderId);
      return NextResponse.json({ error: 'Invoice Not Found' }, { status: 404 });
    }
    
    // SECURITY: Strictly verify that the paid amount from gateway matches the generated invoice amount!
    // This prevents partial payment exploits where a user tricks the gateway into accepting less,
    // but gets full balance/services activated.
    const numericAmount = Number(amount);
    if (!Number.isSafeInteger(numericAmount) || numericAmount !== invoice.amount) {
      console.error(`[SECURITY] Amount mismatch for ${merchantOrderId}: Expected ${invoice.amount}, got ${amount}`);
      return NextResponse.json({ error: 'Amount Mismatch' }, { status: 400 });
    }

    // resultCode "00" means Success in Duitku
    if (resultCode === '00') {
      const safeReference = typeof reference === 'string' ? reference.slice(0, 255) : invoice.reference;

      // Decrypt user info for emails
      let customerName = 'Customer';
      let customerEmail = '';
      try {
        customerName = invoice.user?.name ? decryptDeterministic(invoice.user.name) : 'Customer';
        customerEmail = invoice.user?.email ? decryptDeterministic(invoice.user.email) : '';
      } catch { /* fallback */ }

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
            where: { id: invoice.id, status: 'PENDING' },
            data: {
              status: 'PAID',
              reference: safeReference,
              paidAt: new Date()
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
          return NextResponse.json({ success: true, message: 'Invoice already processed concurrently' });
        }

        syncInvoiceToElastic(invoice.id).catch(e => console.debug("ES sync callback:", e));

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

        // Auto-Resume Suspended Services (VPS, CDN, File Storage, etc.) with Auto-Renew enabled
        try {
          const { attemptAutoUnsuspendAllForUser } = await import('@/lib/auto-unsuspend');
          await attemptAutoUnsuspendAllForUser(invoice.userId);
        } catch (resumeErr) {
          console.error('Failed to auto-resume services after topup:', resumeErr);
        }

        // Clear low balance alert cooldown so user can receive future alerts when low
        try {
          const { clearLowBalanceAlert } = await import('@/lib/low-balance-alert');
          await clearLowBalanceAlert(invoice.userId);
        } catch (clearAlertErr) {
          console.error('Failed to clear low balance alert after topup:', clearAlertErr);
        }

        // Send emails for top-up (fire-and-forget)
        sendCustomerPaymentSuccessEmail({
          toEmail: customerEmail,
          customerName,
          type: 'TOP_UP',
          amount: invoice.amount,
          invoiceNumber: invoice.invoiceNumber,
        }).catch(e => console.error('Email error:', e));

        sendAdminNewOrderEmail({
          customerName,
          customerEmail,
          type: 'TOP_UP',
          amount: invoice.amount,
          paymentMethod: invoice.paymentMethod || 'Unknown',
          invoiceNumber: invoice.invoiceNumber,
        }).catch(e => console.error('Email error:', e));

      } else {
        // Non-TOP_UP invoice: strictly transition from PENDING -> PAID once
        const updatedInvoice = await prisma.invoice.updateMany({
          where: { id: invoice.id, status: 'PENDING' },
          data: {
            status: 'PAID',
            reference: safeReference,
            paidAt: new Date()
          }
        });

        if (updatedInvoice.count === 0) {
          return NextResponse.json({ success: true, message: 'Invoice already processed concurrently' });
        }

        syncInvoiceToElastic(invoice.id).catch(e => console.debug("ES sync callback:", e));

        if (invoice.type === 'SUBSCRIPTION') {
        // Update Subscription to ACTIVE
        if (invoice.subscriptionId) {
          const updatedSub = await prisma.subscription.update({
            where: { id: invoice.subscriptionId },
            data: {
              status: 'ACTIVE'
            },
            include: { plan: true }
          });

          // Handle Explicit Upgrades
          if (invoice.reference && invoice.reference.startsWith('UPGRADE:')) {
            const upgradeSubId = parseInt(invoice.reference.split(':')[1]);
            if (!isNaN(upgradeSubId)) {
              await prisma.subscription.updateMany({
                where: {
                  id: upgradeSubId,
                  userId: invoice.userId
                },
                data: { status: 'UPGRADED' }
              });
              await prisma.vpsService.updateMany({
                where: { subscriptionId: upgradeSubId },
                data: { subscriptionId: invoice.subscriptionId }
              });
            }
          }



          // Send customer payment success + service activation email
          sendCustomerPaymentSuccessEmail({
            toEmail: customerEmail,
            customerName,
            type: 'SUBSCRIPTION',
            planName: updatedSub.plan.name,
            serviceName: updatedSub.plan.service,
            amount: invoice.amount,
            invoiceNumber: invoice.invoiceNumber,
            expiresAt: updatedSub.expiresAt,
          }).catch(e => console.error('Email error:', e));

          // Send admin new order notification email
          sendAdminNewOrderEmail({
            customerName,
            customerEmail,
            type: 'SUBSCRIPTION',
            planName: updatedSub.plan.name,
            serviceName: updatedSub.plan.service,
            amount: invoice.amount,
            paymentMethod: invoice.paymentMethod || 'Unknown',
            invoiceNumber: invoice.invoiceNumber,
          }).catch(e => console.error('Email error:', e));
        }
      } else if (invoice.type === 'VPS') {
        if (invoice.vpsServiceId) {
          const vps = await prisma.vpsService.findUnique({ where: { id: invoice.vpsServiceId } });
          
          if (vps && vps.vmid) {
             // IT IS A RENEWAL
             const now = new Date();
             const newExpires = new Date(vps.expiresAt || now);
             if (newExpires < now) {
                newExpires.setTime(now.getTime());
             }
             newExpires.setMonth(newExpires.getMonth() + 1);

             let newStatus = vps.status;
             if (vps.status === 'SUSPENDED') newStatus = 'STOPPED';

             await prisma.vpsService.update({
                where: { id: vps.id },
                data: { expiresAt: newExpires, status: newStatus, suspendReason: null }
             });

             // Auto-start if it was suspended
             if (vps.status === 'SUSPENDED') {
                 const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
                 if (server) {
                    import('@/lib/proxmox').then(async ({ ProxmoxClient }) => {
                       const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
                       await proxmox.startVm(vps.node, vps.vmid!).catch(console.error);
                       await prisma.vpsService.update({ where: { id: vps.id }, data: { status: 'RUNNING' }});
                       sendReactivatedEmail(customerEmail, customerName, "VPS Server", "VPS").catch(console.error);
                       sendAdminServiceReactivatedEmail(customerName, customerEmail, "VPS Server", "VPS").catch(console.error);
                    });
                 }
             }
          } else {
             // IT IS A NEW VPS ORDER
             let cycle = 1;
             try {
                if (invoice.details) {
                   const parsed = JSON.parse(invoice.details);
                   if (parsed.billingCycle) {
                     cycle = Math.max(1, Math.floor(Number(parsed.billingCycle) || 1));
                   }
                }
             } catch (e) {}

             const newExpires = new Date();
             newExpires.setMonth(newExpires.getMonth() + cycle);

             const vps = await prisma.vpsService.update({
               where: { id: invoice.vpsServiceId },
               data: { 
                 status: 'PENDING',
                 expiresAt: newExpires 
               }
             });
             
             import('@/lib/job-queue').then(({ JobQueueService }) => {
               JobQueueService.enqueue('PROVISION_VPS', {
                 vpsId: vps.id,
                 userId: invoice.userId,
                 hourlyRate: vps.hourlyRate || 0
               }).catch(err => console.error(`VPS Provisioning enqueue failed for VPS ID ${invoice.vpsServiceId}:`, err));
             });
               
               // Affiliate Commission Logic (Anti-Fraud: First VPS Purchase only)
               if (invoice.user?.referredById) {
                 try {
                   const referrerId = invoice.user.referredById;
                   const existingEarning = await prisma.affiliateEarning.findUnique({
                     where: { referredId: invoice.userId }
                   });
                   
                   if (!existingEarning) {
                     await prisma.$transaction([
                       prisma.affiliateEarning.create({
                         data: {
                           referrerId,
                           referredId: invoice.userId,
                           amount: 5000,
                           description: `Commission from VPS purchase by ${customerName}`
                         }
                       }),
                       prisma.user.update({
                         where: { id: referrerId },
                         data: { affiliateBalance: { increment: 5000 } }
                       })
                     ]);
                   }
                 } catch (e) {
                   console.error("Affiliate Commission error:", e);
                 }
               }
            }
          
          sendCustomerPaymentSuccessEmail({
            toEmail: customerEmail,
            customerName,
            type: 'SUBSCRIPTION',
            planName: 'VPS Server',
            serviceName: 'VPS',
            amount: invoice.amount,
            invoiceNumber: invoice.invoiceNumber,
          }).catch(e => console.error('Email error:', e));

          sendAdminNewOrderEmail({
            customerName,
            customerEmail,
            type: 'SUBSCRIPTION',
            planName: 'VPS Server',
            serviceName: 'VPS',
            amount: invoice.amount,
            paymentMethod: invoice.paymentMethod || 'Unknown',
            invoiceNumber: invoice.invoiceNumber,
          }).catch(e => console.error('Email error:', e));
        }
      } else if (invoice.type === 'VPS_UPGRADE') {
        if (invoice.vpsServiceId && invoice.details) {
          let details: any = null;
          try {
            details = JSON.parse(invoice.details);
          } catch {
            details = null;
          }
          const vps = await prisma.vpsService.findUnique({ where: { id: invoice.vpsServiceId } });
          const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });

          if (vps && server && details) {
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
                  const vmConfig = await proxmox.getVmConfig(vps.node, vps.vmid);
                  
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
                    ...(details.newBackup !== undefined ? { backupGb: details.newBackup } : {}),
                    hourlyRate: details.newHourlyRate || vps.hourlyRate
                  }
                });
              } catch (err) {
                console.error(`Failed to process VPS upgrade callback for invoice ${invoice.invoiceNumber}:`, err);
              }
            });

            // Send Emails
            sendCustomerPaymentSuccessEmail({
              toEmail: customerEmail,
              customerName,
              type: 'SUBSCRIPTION',
              planName: 'VPS Server Upgrade',
              serviceName: 'VPS',
              amount: invoice.amount,
              invoiceNumber: invoice.invoiceNumber,
            }).catch(e => console.error('Email error:', e));

            sendAdminNewOrderEmail({
              customerName,
              customerEmail,
              type: 'SUBSCRIPTION',
              planName: 'VPS Server Upgrade',
              serviceName: 'VPS',
              amount: invoice.amount,
              paymentMethod: invoice.paymentMethod || 'Unknown',
              invoiceNumber: invoice.invoiceNumber,
            }).catch(e => console.error('Email error:', e));
          }
        }
      }
      }


      // Create admin notification Message (shows in bell icon)
      try {
        const amountStr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(invoice.amount);
        const notifSubject = invoice.type === 'TOP_UP'
          ? `Top Up: ${customerName} - ${amountStr}`
          : `Order Paid: ${customerName} - ${invoice.subscription?.plan?.name || 'Plan'} (${amountStr})`;
        const notifContent = invoice.type === 'TOP_UP'
          ? `${customerName} (${customerEmail}) has completed a balance top-up of ${amountStr} via ${invoice.paymentMethod || 'Unknown'}.`
          : `${customerName} (${customerEmail}) has paid for ${invoice.subscription?.plan?.name || 'Plan'} (${invoice.subscription?.plan?.service?.replace('_', ' ') || 'Service'}) - ${amountStr} via ${invoice.paymentMethod || 'Unknown'}.`;

        // Get admin email dynamically from DB ONLY, no hardcoded fallbacks
        const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
        if (!adminUser || !adminUser.email) {
          throw new Error('System could not find the admin email in the database');
        }
        const adminEmailVal = decryptDeterministic(adminUser.email);

        await prisma.message.create({
          data: {
            name: encryptDeterministic('System Notification'),
            email: encryptDeterministic(adminEmailVal),
            subject: encryptDeterministic(notifSubject),
            content: encryptDeterministic(`${notifContent}\n\n- Automatically generated notification`),
            isRead: false,
          }
        });
      } catch (notifErr) {
        console.error('Failed to create admin notification:', notifErr);
      }
    } else {
      // Failed or Canceled — strictly transition ONLY from PENDING so a PAID invoice can never be reverted to FAILED
      const safeReference = typeof reference === 'string' ? reference.slice(0, 255) : invoice.reference;
      const failedUpdate = await prisma.invoice.updateMany({
        where: { id: invoice.id, status: 'PENDING' },
        data: {
          status: 'FAILED',
          reference: safeReference
        }
      });

      if (failedUpdate.count === 1) {
        syncInvoiceToElastic(invoice.id).catch(e => console.debug("ES sync callback failed:", e));
        
        if (invoice.subscriptionId) {
          await prisma.subscription.updateMany({
            where: { id: invoice.subscriptionId, status: 'PENDING' },
            data: {
              status: 'CANCELED'
            }
          });
        }

        if (invoice.details) {
          try {
            const details = JSON.parse(invoice.details);
            if (details.voucherCode && typeof details.voucherCode === 'string') {
              const voucher = await prisma.voucher.findUnique({ where: { code: details.voucherCode } });
              if (voucher) {
                await prisma.voucher.updateMany({
                  where: { id: voucher.id, currentUses: { gt: 0 } },
                  data: { currentUses: { decrement: 1 } }
                }).catch(e => console.error("Failed to decrement voucher", e));
                await prisma.voucherUsage.deleteMany({
                  where: { userId: invoice.userId, voucherId: voucher.id }
                }).catch(() => {});
              }
            }
          } catch (e) {
            console.error("Failed to parse invoice details for voucher decrement", e);
          }
        }
      }
    }

    // Duitku expects HTTP 200 OK
    return NextResponse.json({ status: 'OK' });
  } catch (error) {
    console.error('Duitku Callback Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
