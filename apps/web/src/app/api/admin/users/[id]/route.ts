import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-middleware';
import { prisma } from '@/lib/prisma';

import { decryptDeterministic } from '@/lib/encryption';
import { syncCustomerToElastic } from '@/lib/sync-elasticsearch';
import path from 'path';
import { unlink } from 'fs/promises';
import { existsSync } from 'fs';
import { deleteFromRustFS } from '@/lib/rustfs';

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const userId = parseInt(params.id);

    if (isNaN(userId)) {
      return NextResponse.json({ error: 'Invalid user ID' }, { status: 400 });
    }

    // Self-healing (idempotent): reactivate billing-suspended services when balance is
    // sufficient and rotate stale PAYG cycle invoices. Never touches admin/abuse suspensions.
    try {
      const { attemptAutoUnsuspendAllForUser } = await import('@/lib/auto-unsuspend');
      const { healPaygCycleInvoicesForUser } = await import('@/lib/payg-cycle-heal');
      const { reconcileUserPaygInvoices } = await import('@/lib/payg-invoice');
      await attemptAutoUnsuspendAllForUser(userId);
      await healPaygCycleInvoicesForUser(userId);
      await reconcileUserPaygInvoices(userId);
    } catch (healErr) {
      console.warn("Self-healing check on user profile failed:", healErr);
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        invoices: { orderBy: { createdAt: 'desc' } },
        subscriptions: { include: { plan: true } },

        apiKeys: true,
        vpsServices: { where: { kubernetesClusterId: null }, include: { assignedIps: true } },
        kubernetesClusters: true,
        databaseServices: true,
        appServices: true,
        appPlatformServices: true,
        objectStorageServices: true,
        emailServices: true,
        whatsappServices: true,
        natVpsServices: true,
      }
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const { password: _pw, twoFactorSecret: _tfa, ...safeUser } = user as any;
    safeUser.email = decryptDeterministic(user.email);
    if (user.name) safeUser.name = decryptDeterministic(user.name);
    if (Array.isArray(safeUser.apiKeys)) {
      safeUser.apiKeys = safeUser.apiKeys.map(({ keyHash: _kh, ...rest }: any) => rest);
    }

    return NextResponse.json({ success: true, data: safeUser });
  } catch (error) {
    console.error("Get User Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  if (auth.impersonatedBy) {
    return NextResponse.json({ error: 'Cannot delete users during an impersonation session.' }, { status: 403 });
  }

  try {
    const userId = parseInt(params.id, 10);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      return NextResponse.json({ error: 'Invalid user ID' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId, role: 'USER' }
    });

    if (!user) {
      return NextResponse.json({ error: "User not found or cannot delete admins" }, { status: 404 });
    }


    await prisma.apiKey.deleteMany({ where: { userId: user.id } });
    
    // 4.5. Find and delete VPC Peerings and VPC Networks from Mikrotik
    const peerings = await prisma.vpcPeering.findMany({
      where: { OR: [{ vpcA: { userId: user.id } }, { vpcB: { userId: user.id } }] },
      include: { vpcA: { include: { router: true } } }
    });
    if (peerings.length > 0) {
      const { deleteVpcPeeringFromMikrotik } = await import('@/lib/mikrotik');
      for (const peering of peerings) {
        try { await deleteVpcPeeringFromMikrotik(peering.vpcA.router, peering.id); } 
        catch (e: any) { console.warn(`Admin User Deletion: Failed to delete VPC Peering ${peering.id}:`, e.message); }
      }
    }

    const vpcs = await prisma.vpcNetwork.findMany({
      where: { userId: user.id },
      include: { router: true }
    });
    if (vpcs.length > 0) {
      const { deleteVpcFromMikrotik } = await import('@/lib/mikrotik');
      for (const vpc of vpcs) {
        try { await deleteVpcFromMikrotik(vpc.router, vpc); } 
        catch (e: any) { console.warn(`Admin User Deletion: Failed to delete VPC ${vpc.id}:`, e.message); }
      }
    }

    // 4.6. Find and physically delete all VPS Services from Proxmox
    const vpsServices = await prisma.vpsService.findMany({ where: { userId: user.id } });
    if (vpsServices.length > 0) {
      const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
      if (server) {
        const { ProxmoxClient } = await import('@/lib/proxmox');
        const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
        for (const vps of vpsServices) {
          if (vps.vmid) {
            try {
              await proxmox.stopVm(vps.node, vps.vmid);
              await new Promise(r => setTimeout(r, 5000));
              await proxmox.deleteVm(vps.node, vps.vmid);
              console.log(`Successfully deleted VMID ${vps.vmid} for deleted user ${user.id}`);
            } catch (err: any) {
              console.warn(`Admin User Deletion: Failed to delete VMID ${vps.vmid}:`, err.message);
            }
          }
        }
      }
    }

    // 4.7. Find and physically delete all Managed Databases on K8s
    const userDatabases = await prisma.databaseService.findMany({ where: { userId: user.id } });
    if (userDatabases.length > 0) {
      const { deleteDatabase } = await import('@/lib/k8s-database');
      for (const db of userDatabases) {
        try {
          await deleteDatabase(db.id, db.k8sNamespace || 'managed-db');
        } catch (e: any) {
          console.warn(`Admin User Deletion: Failed to delete DB ${db.id}:`, e.message);
        }
      }
    }

    // 4.8. Find and physically delete all Managed Apps on K8s
    const userApps = await prisma.appService.findMany({ where: { userId: user.id } });
    if (userApps.length > 0) {
      const { deleteAppService } = await import('@/lib/k8s-app');
      for (const app of userApps) {
        try {
          await deleteAppService(app as any);
        } catch (e: any) {
          console.warn(`Admin User Deletion: Failed to delete App ${app.id}:`, e.message);
        }
      }
    }

    // 5. Cleanup Object Storage & Customer CDN Buckets on Customer RustFS
    try {
      const objServices = await prisma.objectStorageService.findMany({ where: { userId: user.id }, select: { id: true } });
      if (objServices.length > 0) {
        const { terminateObjectStorageInfrastructure } = await import('@/lib/customer-rustfs');
        for (const objSvc of objServices) {
          await terminateObjectStorageInfrastructure(objSvc.id).catch(() => {});
        }
      }
      const cdnBuckets = await prisma.cdnBucket.findMany({ where: { userId: user.id }, select: { name: true } });
      if (cdnBuckets.length > 0) {
        const { deleteCustomerBucketCompletely } = await import('@/lib/customer-rustfs');
        for (const b of cdnBuckets) {
          await deleteCustomerBucketCompletely(b.name).catch(() => {});
        }
      }
    } catch (e: any) {
      console.warn('Admin User Deletion: Failed to cleanup Customer RustFS resources:', e?.message);
    }

    // 5b. Cleanup Email & SMTP Relay resources on Mail Server
    try {
      const [mbs, doms] = await Promise.all([
        prisma.emailMailbox.findMany({ where: { userId: user.id }, select: { email: true } }),
        prisma.emailDomain.findMany({ where: { userId: user.id }, select: { domain: true } }),
      ]);
      if (mbs.length > 0 || doms.length > 0) {
        const { deleteMailboxOnNode, deleteMailDomainOnNode } = await import('@/lib/kumo-mail');
        for (const mb of mbs) await deleteMailboxOnNode(mb.email).catch(() => {});
        for (const dom of doms) await deleteMailDomainOnNode(dom.domain).catch(() => {});
      }
    } catch (e: any) {
      console.warn('Admin User Deletion: Failed to cleanup Mail resources:', e?.message);
    }

    // 5c. Cleanup WhatsApp OTP Gateway sessions on whatsmeow node & custom banners in RustFS
    try {
      const [waSessions, waServices] = await Promise.all([
        prisma.whatsAppSession.findMany({ where: { userId: user.id }, select: { sessionKey: true } }),
        prisma.whatsAppService.findMany({ where: { userId: user.id }, select: { defaultBannerUrl: true } }),
      ]);
      if (waSessions.length > 0) {
        const { deleteWaSessionOnNode } = await import('@/lib/wa-gateway');
        for (const s of waSessions) await deleteWaSessionOnNode(s.sessionKey).catch(() => {});
      }
      if (waServices.length > 0) {
        const { deleteWhatsAppBannerFromRustFS } = await import('@/lib/rustfs');
        for (const ws of waServices) {
          if (ws.defaultBannerUrl) await deleteWhatsAppBannerFromRustFS(ws.defaultBannerUrl).catch(() => {});
        }
      }
    } catch (e: any) {
      console.warn('Admin User Deletion: Failed to cleanup WA resources:', e?.message);
    }

    // 5d. Cleanup PowerDNS zones
    try {
      const dnsZones = await prisma.dnsZone.findMany({ where: { userId: user.id }, select: { domain: true } });
      if (dnsZones.length > 0) {
        const { deletePdnsZone } = await import('@/lib/powerdns');
        for (const z of dnsZones) await deletePdnsZone(z.domain).catch(() => {});
      }
    } catch (e: any) {
      console.warn('Admin User Deletion: Failed to cleanup PowerDNS zones:', e?.message);
    }

    // 6. Find all SecureMedia files for this user and delete physically
    const secureFiles = await prisma.secureMedia.findMany({
      where: { userId: user.id, isFolder: false }
    });

    const candidateDirs = [
      path.join(process.cwd(), "storage", "secure-media"),
      path.join(process.cwd(), "apps", "web", "storage", "secure-media")
    ];
    for (const file of secureFiles) {
      if (file.filename) {
        deleteFromRustFS(file.filename).catch(() => {});
        for (const dir of candidateDirs) {
          const filePath = path.join(dir, file.filename);
          if (existsSync(filePath)) {
            try {
              await unlink(filePath);
            } catch (e) {
              console.error(`Failed to delete file ${filePath}:`, e);
            }
          }
        }
      }
    }
    
    // Auth dependencies & revoke/tombstone active login sessions
    await prisma.loginLog.updateMany({
      where: { userId: user.id },
      data: { isRevoked: true, userId: null, emailAttempt: '[revoked-tombstone]' }
    });
    await prisma.userVerificationOtp.deleteMany({ where: { userId: user.id } });
    await prisma.resetToken.deleteMany({ where: { userId: user.id } });

    // Affiliate system cleanup
    await prisma.withdrawalRequest.deleteMany({ where: { userId: user.id } });
    await prisma.affiliateEarning.deleteMany({ where: { OR: [{ referrerId: user.id }, { referredId: user.id }] } });
    await prisma.user.updateMany({ where: { referredById: user.id }, data: { referredById: null } });

    // Billing & Services cleanup (strict FK order: Invoice -> ReservedIp -> VpsService -> Subscription/VPC/K8s)
    await prisma.invoice.deleteMany({ where: { userId: user.id } });
    await prisma.reservedIp.deleteMany({ where: { userId: user.id } });
    await prisma.vpsService.deleteMany({ where: { userId: user.id } });
    await prisma.subscription.deleteMany({ where: { userId: user.id } });

    // 5e. Cleanup Cloudflare Tunnels & Domains (after VPS deletion so userHasActiveVps is false)
    try {
      const { cleanupUserCloudflareResourcesIfNoActiveVps } = await import('@/lib/cloudflare-cleanup');
      await cleanupUserCloudflareResourcesIfNoActiveVps(user.id, {
        enforceGracePeriod: false,
        reason: 'Admin user deletion',
      });
    } catch (e: any) {
      console.warn('Admin User Deletion: Failed to cleanup Cloudflare resources:', e?.message);
    }

    // Support cleanup
    const userTickets = await prisma.supportTicket.findMany({ where: { userId: user.id } });
    const ticketIds = userTickets.map(t => t.id);
    if (ticketIds.length > 0) {
      await prisma.ticketAttachment.deleteMany({ where: { message: { ticketId: { in: ticketIds } } } });
      await prisma.ticketMessage.deleteMany({ where: { ticketId: { in: ticketIds } } });
      await prisma.supportTicket.deleteMany({ where: { userId: user.id } });
    }
    await prisma.ticketMessage.deleteMany({ where: { userId: user.id } }); // Delete any messages they sent on other tickets

    // Remaining Services & AI Gateway cleanup
    const userAppPlatforms = await prisma.appPlatformService.findMany({ where: { userId: user.id } });
    for (const ap of userAppPlatforms) {
      try {
        const { deleteAppPlatformResources } = await import('@/lib/k8s-app-platform');
        await deleteAppPlatformResources(ap as any);
      } catch (err) {
        console.warn(`[K8s-Cleanup] Failed to delete app-platform ${ap.id} during user deletion:`, err);
      }
    }
    await prisma.appPlatformService.deleteMany({ where: { userId: user.id } });

    const userNatVps = prisma.natVpsService?.findMany
      ? await prisma.natVpsService.findMany({ where: { userId: user.id } })
      : [];
    for (const nv of userNatVps) {
      try {
        const { deleteNatVpsResources } = await import('@/lib/k8s-nat-vps');
        await deleteNatVpsResources(nv as any);
      } catch (err) {
        console.warn(`[K8s-Cleanup] Failed to delete NAT VPS ${nv.id} during user deletion:`, err);
      }
    }
    if (prisma.natVpsService?.deleteMany) {
      await prisma.natVpsService.deleteMany({ where: { userId: user.id } });
    }

    await prisma.vpcNetwork.deleteMany({ where: { userId: user.id } });
    await prisma.kubernetesCluster.deleteMany({ where: { userId: user.id } });
    await prisma.databaseService.deleteMany({ where: { userId: user.id } });
    await prisma.appService.deleteMany({ where: { userId: user.id } });
    await prisma.objectStorageService.deleteMany({ where: { userId: user.id } });
    const { DEFAULT_SHARED_MAIL_DOMAIN } = await import('@/lib/kumo-mail');
    const { preserveSharedMailDomainBeforeDelete } = await import('@/lib/email-shared-domain');
    await preserveSharedMailDomainBeforeDelete({ userId: user.id }).catch(() => {});
    await prisma.emailMailbox.deleteMany({ where: { userId: user.id } });
    await prisma.emailDomain.deleteMany({ where: { userId: user.id, domain: { not: DEFAULT_SHARED_MAIL_DOMAIN } } });
    await prisma.emailService.deleteMany({ where: { userId: user.id } });
    await prisma.whatsAppDeliveryLog.deleteMany({ where: { userId: user.id } });
    await prisma.whatsAppSession.deleteMany({ where: { userId: user.id } });
    await prisma.whatsAppService.deleteMany({ where: { userId: user.id } });
    await prisma.dnsZone.deleteMany({ where: { userId: user.id } });
    await prisma.passkey.deleteMany({ where: { userId: user.id } });
    await prisma.cdnApiKey.deleteMany({ where: { userId: user.id } });
    await prisma.cdnBucket.deleteMany({ where: { userId: user.id } });
    await prisma.aiUsageLog.deleteMany({ where: { userId: user.id } });
    await prisma.aiGatewayKey.deleteMany({ where: { userId: user.id } });
    await prisma.secureMedia.deleteMany({ where: { userId: user.id } });

    // Blog cleanup
    await prisma.blogPost.updateMany({ where: { authorId: user.id }, data: { authorId: null } });

    // 5. Finally, delete the user
    await prisma.user.delete({
      where: { id: user.id }
    });
    syncCustomerToElastic(user.id).catch(err => console.debug('ES syncCustomer error:', err));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete User Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

