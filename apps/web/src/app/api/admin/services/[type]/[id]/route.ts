import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-middleware';
import { prisma } from '@/lib/prisma';
import { cleanupUserCloudflareResourcesIfNoActiveVps } from '@/lib/cloudflare-cleanup';
import { ProxmoxClient } from '@/lib/proxmox';
import { sendTerminationEmail } from '@/lib/email';
import { settleServicePaygInvoices } from '@/lib/payg-invoice';

async function settleAdminTerminatedInvoice(type: string, id: number, record: any) {
  const userId = record?.userId;
  if (!userId) return;
  switch (type) {
    case 'subscriptions':
      await settleServicePaygInvoices(prisma, { userId, subscriptionId: id });
      break;
    case 'vps':
      await settleServicePaygInvoices(prisma, { userId, vpsServiceId: id });
      break;
    case 'database':
      await settleServicePaygInvoices(prisma, {
        userId,
        serviceIdField: 'databaseServiceId',
        serviceId: id,
        serviceName: record?.name,
        type: 'MANAGED_DATABASE',
      });
      break;
    case 'apps':
    case 'app':
      await settleServicePaygInvoices(prisma, {
        userId,
        serviceIdField: 'appServiceId',
        serviceId: id,
        serviceName: record?.name,
        type: 'MANAGED_APP',
      });
      break;
    case 'app-platform':
      await settleServicePaygInvoices(prisma, {
        userId,
        serviceIdField: 'appPlatformServiceId',
        serviceId: id,
        serviceName: record?.name,
        type: 'APP_PLATFORM',
      });
      break;
    case 'nat-vps':
      await settleServicePaygInvoices(prisma, {
        userId,
        serviceIdField: 'natVpsServiceId',
        serviceId: id,
        serviceName: record?.name,
        type: 'NAT_VPS',
      });
      break;
    case 'object-storage':
      await settleServicePaygInvoices(prisma, {
        userId,
        serviceIdField: 'objectStorageServiceId',
        serviceId: id,
        serviceName: record?.name,
        type: 'OBJECT_STORAGE',
      });
      break;
    case 'email':
      await settleServicePaygInvoices(prisma, {
        userId,
        serviceIdField: 'emailServiceId',
        serviceId: id,
        serviceName: record?.name,
        type: 'EMAIL_SMTP',
      });
      break;
    case 'whatsapp':
      await settleServicePaygInvoices(prisma, {
        userId,
        serviceIdField: 'whatsappServiceId',
        serviceId: id,
        serviceName: record?.name,
        type: 'WHATSAPP_OTP',
      });
      break;
  }
}

export async function DELETE(req: Request, props: { params: Promise<{ type: string; id: string }> }) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const params = await props.params;
    const type = params.type.toLowerCase();
    const id = parseInt(params.id, 10);
    const { searchParams } = new URL(req.url);
    const hardDelete = searchParams.get('hardDelete') === 'true';
    
    if (isNaN(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });

    const statusValue = 'TERMINATED';
    let result = null;

    if (hardDelete) {
      switch (type) {
        case 'subscriptions': {
          const subHard = await prisma.subscription.findUnique({
            where: { id },
            include: { plan: true, cdnBuckets: true },
          });
          if (subHard && (subHard.plan?.service === 'CDN' || subHard.cdnBuckets.length > 0)) {
            const { cleanupSubscriptionCdnResources } = await import('@/lib/cdn-bucket');
            await cleanupSubscriptionCdnResources(subHard.id, subHard.userId);
          }
          result = await prisma.subscription.delete({ where: { id } });
          break;
        }
        case 'apikeys': 
          result = await prisma.apiKey.delete({ where: { id } }); 
          break;
        case 'vps': {
          const vpsHard = await prisma.vpsService.findUnique({ where: { id } });
          if (vpsHard && vpsHard.vmid) {
            const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
            if (server) {
              const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
              try {
                await proxmox.stopVm(vpsHard.node, vpsHard.vmid);
                await proxmox.deleteVm(vpsHard.node, vpsHard.vmid);
              } catch (e: any) {
                if (e && !String(e.message).includes("does not exist")) {
                  throw new Error(`Failed to delete VMID ${vpsHard.vmid} from Proxmox: ${e.message}`);
                }
              }
            }
          }
          await prisma.vpsIpAssignment.deleteMany({ where: { vpsId: id } });
          result = await prisma.vpsService.delete({ where: { id } }); 
          if (vpsHard && vpsHard.userId) {
            cleanupUserCloudflareResourcesIfNoActiveVps(vpsHard.userId).catch((err) => {
              console.error("[Auto-Cleanup] Failed to cleanup Cloudflare resources after admin VPS hard delete:", err);
            });
          }
          break;
        }
        case 'database': {
          const dbHard = await prisma.databaseService.findUnique({ where: { id } });
          if (dbHard) {
            try {
              const { deleteDatabase } = await import('@/lib/k8s-database');
              await deleteDatabase(id, dbHard.k8sNamespace || 'managed-db');
            } catch (k8sErr) {
              console.warn(`[K8s-Cleanup] Failed to delete database ${id} resources:`, k8sErr);
            }
          }
          result = await prisma.databaseService.delete({ where: { id } });
          break;
        }
        case 'apps':
        case 'app': {
          const appHard = await prisma.appService.findUnique({ where: { id } });
          if (appHard) {
            try {
              const { deleteAppService } = await import('@/lib/k8s-app');
              await deleteAppService(appHard as any);
            } catch (k8sErr) {
              console.warn(`[K8s-Cleanup] Failed to delete app ${id} resources:`, k8sErr);
            }
          }
          result = await prisma.appService.delete({ where: { id } });
          break;
        }
        case 'app-platform': {
          const appHard = await prisma.appPlatformService.findUnique({ where: { id } });
          if (appHard) {
            try {
              const { deleteAppPlatformResources } = await import('@/lib/k8s-app-platform');
              await deleteAppPlatformResources(appHard as any);
            } catch (k8sErr) {
              console.warn(`[K8s-Cleanup] Failed to delete app-platform ${id} resources:`, k8sErr);
            }
          }
          result = await prisma.appPlatformService.delete({ where: { id } });
          break;
        }
        case 'nat-vps': {
          const vpsHard = await prisma.natVpsService.findUnique({ where: { id } });
          if (vpsHard) {
            try {
              const { deleteNatVpsResources } = await import('@/lib/k8s-nat-vps');
              await deleteNatVpsResources(vpsHard as any);
            } catch (k8sErr) {
              console.warn(`[K8s-Cleanup] Failed to delete NAT VPS ${id} resources:`, k8sErr);
            }
          }
          result = await prisma.natVpsService.delete({ where: { id } });
          break;
        }
        case 'object-storage': {
          try {
            const { terminateObjectStorageInfrastructure } = await import('@/lib/customer-rustfs');
            await terminateObjectStorageInfrastructure(id);
          } catch (err) {
            console.warn(`[RustFS-Cleanup] Failed to delete object storage ${id} resources:`, err);
          }
          await prisma.objectStorageKey.deleteMany({ where: { serviceId: id } });
          await prisma.objectStorageBucket.deleteMany({ where: { serviceId: id } });
          result = await prisma.objectStorageService.delete({ where: { id } });
          break;
        }
        case 'email': {
          try {
            const [mbs, doms] = await Promise.all([
              prisma.emailMailbox.findMany({ where: { serviceId: id }, select: { email: true } }),
              prisma.emailDomain.findMany({ where: { serviceId: id }, select: { domain: true } }),
            ]);
            const { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailboxOnNode, deleteMailDomainOnNode } = await import('@/lib/kumo-mail');
            const { preserveSharedMailDomainBeforeDelete } = await import('@/lib/email-shared-domain');
            for (const mb of mbs) await deleteMailboxOnNode(mb.email).catch(() => {});
            for (const dom of doms) await deleteMailDomainOnNode(dom.domain).catch(() => {});
            await preserveSharedMailDomainBeforeDelete({ serviceId: id });
            await prisma.emailMailbox.deleteMany({ where: { serviceId: id } });
            await prisma.emailDomain.deleteMany({
              where: { serviceId: id, domain: { not: DEFAULT_SHARED_MAIL_DOMAIN } },
            });
          } catch (err) {
            console.warn(`[Mail-Cleanup] Failed to delete email service ${id} resources:`, err);
          }
          result = await prisma.emailService.delete({ where: { id } });
          break;
        }
        case 'whatsapp': {
          try {
            const sessions = await prisma.whatsAppSession.findMany({ where: { serviceId: id }, select: { sessionKey: true } });
            const { deleteWaSessionOnNode } = await import('@/lib/wa-gateway');
            for (const s of sessions) await deleteWaSessionOnNode(s.sessionKey).catch(() => {});
            await prisma.whatsAppSession.deleteMany({ where: { serviceId: id } });
          } catch (err) {
            console.warn(`[WA-Cleanup] Failed to delete WhatsApp service ${id} resources:`, err);
          }
          result = await prisma.whatsAppService.delete({ where: { id } });
          break;
        }
        case 'kubernetes': 
          await prisma.vpsService.deleteMany({ where: { kubernetesClusterId: id } });
          result = await prisma.kubernetesCluster.delete({ where: { id } }); 
          break;
        default: 
          return NextResponse.json({ error: 'Unknown service type' }, { status: 400 });
      }
      await settleAdminTerminatedInvoice(type, id, result);
      return NextResponse.json({ success: true, message: 'Service deleted permanently' });
    }

    // Soft termination (stop & remove compute/pod resources, set TERMINATED status)
    switch (type) {
      case 'subscriptions': {
        const sub = await prisma.subscription.findUnique({
          where: { id },
          include: { plan: true, user: true, cdnBuckets: true }
        });
        if (sub && (sub.plan?.service === 'CDN' || sub.cdnBuckets.length > 0)) {
          const { cleanupSubscriptionCdnResources } = await import('@/lib/cdn-bucket');
          await cleanupSubscriptionCdnResources(sub.id, sub.userId);
        }
        result = await prisma.subscription.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date(), autoRenew: false }
        });
        if (sub?.user) {
          sendTerminationEmail(
            sub.user.email,
            sub.user.name || 'Customer',
            sub.plan?.name || 'Subscription',
            sub.plan?.service || 'Subscription'
          ).catch(console.error);
        }
        break;
      }
      case 'apikeys': {
        result = await prisma.apiKey.update({
          where: { id },
          data: { status: statusValue }
        });
        break;
      }
      case 'vps': {
        const vpsSoft = await prisma.vpsService.findUnique({ 
          where: { id },
          include: { user: true }
        });
        if (vpsSoft && vpsSoft.vmid) {
          const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
          if (server) {
            const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
            try {
              await proxmox.stopVm(vpsSoft.node, vpsSoft.vmid);
              await proxmox.deleteVm(vpsSoft.node, vpsSoft.vmid);
            } catch (e: any) {
              if (e && !String(e.message).includes("does not exist")) {
                throw new Error(`Failed to delete VMID ${vpsSoft.vmid} from Proxmox: ${e.message}`);
              }
            }
          }
        }
        await prisma.vpsIpAssignment.deleteMany({ where: { vpsId: id } });
        await prisma.reservedIp.updateMany({ where: { vpsId: id }, data: { isAttached: false, vpsId: null } });
        result = await prisma.vpsService.update({
          where: { id },
          data: { status: statusValue, vmid: null, vpcIp: null, vpcId: null, terminationDate: new Date() }
        });
        if (vpsSoft && vpsSoft.user) {
          sendTerminationEmail(
            vpsSoft.user.email,
            vpsSoft.user.name || 'Customer',
            `${vpsSoft.cpuCores}C/${vpsSoft.ramGb}G`,
            vpsSoft.hostname
          ).catch(console.error);
          cleanupUserCloudflareResourcesIfNoActiveVps(vpsSoft.userId).catch((err) => {
            console.error("[Auto-Cleanup] Failed to cleanup Cloudflare resources after admin VPS termination:", err);
          });
        }
        break;
      }
      case 'database': {
        const dbSoft = await prisma.databaseService.findUnique({
          where: { id },
          include: { user: true }
        });
        if (dbSoft) {
          try {
            const { deleteDatabase } = await import('@/lib/k8s-database');
            await deleteDatabase(id, dbSoft.k8sNamespace || 'managed-db');
          } catch (k8sErr) {
            console.warn(`[K8s-Cleanup] Failed to delete database ${id} resources:`, k8sErr);
          }
        }
        result = await prisma.databaseService.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date() }
        });
        if (dbSoft?.user) {
          sendTerminationEmail(
            dbSoft.user.email,
            dbSoft.user.name || 'Customer',
            dbSoft.planName,
            dbSoft.name
          ).catch(console.error);
        }
        break;
      }
      case 'apps':
      case 'app': {
        const appSoft = await prisma.appService.findUnique({
          where: { id },
          include: { user: true }
        });
        if (appSoft) {
          try {
            const { deleteAppService } = await import('@/lib/k8s-app');
            await deleteAppService(appSoft as any);
          } catch (k8sErr) {
            console.warn(`[K8s-Cleanup] Failed to delete app ${id} resources:`, k8sErr);
          }
        }
        result = await prisma.appService.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date() }
        });
        if (appSoft?.user) {
          sendTerminationEmail(
            appSoft.user.email,
            appSoft.user.name || 'Customer',
            appSoft.planName,
            appSoft.name
          ).catch(console.error);
        }
        break;
      }
      case 'app-platform': {
        const appSoft = await prisma.appPlatformService.findUnique({
          where: { id },
          include: { user: true }
        });
        if (appSoft) {
          try {
            const { deleteAppPlatformResources } = await import('@/lib/k8s-app-platform');
            await deleteAppPlatformResources(appSoft as any);
          } catch (k8sErr) {
            console.warn(`[K8s-Cleanup] Failed to delete app-platform ${id} resources:`, k8sErr);
          }
        }
        result = await prisma.appPlatformService.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date() }
        });
        if (appSoft?.user) {
          sendTerminationEmail(
            appSoft.user.email,
            appSoft.user.name || 'Customer',
            appSoft.planName,
            appSoft.name
          ).catch(console.error);
        }
        break;
      }
      case 'nat-vps': {
        const vpsSoft = await prisma.natVpsService.findUnique({
          where: { id },
          include: { user: true }
        });
        if (vpsSoft) {
          try {
            const { deleteNatVpsResources } = await import('@/lib/k8s-nat-vps');
            await deleteNatVpsResources(vpsSoft as any);
          } catch (k8sErr) {
            console.warn(`[K8s-Cleanup] Failed to delete NAT VPS ${id} resources:`, k8sErr);
          }
        }
        result = await prisma.natVpsService.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date() }
        });
        if (vpsSoft?.user) {
          sendTerminationEmail(
            vpsSoft.user.email,
            vpsSoft.user.name || 'Customer',
            vpsSoft.planName,
            vpsSoft.name
          ).catch(console.error);
        }
        break;
      }
      case 'object-storage': {
        const objSoft = await prisma.objectStorageService.findUnique({
          where: { id },
          include: { user: true }
        });
        if (objSoft) {
          try {
            const { terminateObjectStorageInfrastructure } = await import('@/lib/customer-rustfs');
            await terminateObjectStorageInfrastructure(id);
          } catch (err) {
            console.warn(`[RustFS-Cleanup] Failed to terminate object storage ${id} resources:`, err);
          }
          await prisma.objectStorageKey.deleteMany({ where: { serviceId: id } });
          await prisma.objectStorageBucket.deleteMany({ where: { serviceId: id } });
        }
        result = await prisma.objectStorageService.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date() }
        });
        if (objSoft?.user) {
          sendTerminationEmail(
            objSoft.user.email,
            objSoft.user.name || 'Customer',
            objSoft.planName,
            objSoft.name
          ).catch(console.error);
        }
        break;
      }
      case 'email': {
        const mailSoft = await prisma.emailService.findUnique({
          where: { id },
          include: { user: true },
        });
        if (mailSoft) {
          try {
            const [mbs, doms] = await Promise.all([
              prisma.emailMailbox.findMany({ where: { serviceId: id }, select: { email: true } }),
              prisma.emailDomain.findMany({ where: { serviceId: id }, select: { domain: true } }),
            ]);
            const { DEFAULT_SHARED_MAIL_DOMAIN, deleteMailboxOnNode, deleteMailDomainOnNode } = await import('@/lib/kumo-mail');
            const { preserveSharedMailDomainBeforeDelete } = await import('@/lib/email-shared-domain');
            for (const mb of mbs) await deleteMailboxOnNode(mb.email).catch(() => {});
            for (const dom of doms) await deleteMailDomainOnNode(dom.domain).catch(() => {});
            await preserveSharedMailDomainBeforeDelete({ serviceId: id });
            await prisma.emailMailbox.deleteMany({ where: { serviceId: id } });
            await prisma.emailDomain.deleteMany({
              where: { serviceId: id, domain: { not: DEFAULT_SHARED_MAIL_DOMAIN } },
            });
          } catch (err) {
            console.warn(`[Mail-Cleanup] Failed to terminate email service ${id} resources:`, err);
          }
        }
        result = await prisma.emailService.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date() },
        });
        if (mailSoft?.user) {
          sendTerminationEmail(
            mailSoft.user.email,
            mailSoft.user.name || 'Customer',
            mailSoft.planName,
            mailSoft.name
          ).catch(console.error);
        }
        break;
      }
      case 'whatsapp': {
        const waSoft = await prisma.whatsAppService.findUnique({
          where: { id },
          include: { user: true },
        });
        if (waSoft) {
          try {
            const sessions = await prisma.whatsAppSession.findMany({ where: { serviceId: id }, select: { sessionKey: true } });
            const { deleteWaSessionOnNode } = await import('@/lib/wa-gateway');
            for (const s of sessions) await deleteWaSessionOnNode(s.sessionKey).catch(() => {});
            await prisma.whatsAppSession.deleteMany({ where: { serviceId: id } });
          } catch (err) {
            console.warn(`[WA-Cleanup] Failed to terminate WhatsApp service ${id} resources:`, err);
          }
        }
        result = await prisma.whatsAppService.update({
          where: { id },
          data: { status: statusValue, terminationDate: new Date() },
        });
        if (waSoft?.user) {
          sendTerminationEmail(
            waSoft.user.email,
            waSoft.user.name || 'Customer',
            waSoft.planName,
            waSoft.name
          ).catch(console.error);
        }
        break;
      }
      case 'kubernetes': {
        const cluster = await prisma.kubernetesCluster.findUnique({ 
          where: { id }, 
          include: { nodes: true, user: true } 
        });
        if (cluster) {
          const server = await prisma.proxmoxServer.findFirst({ where: { isActive: true } });
          if (server) {
            const { ProxmoxClient } = await import('@/lib/proxmox');
            const proxmox = new ProxmoxClient(server.host, server.tokenId, server.tokenSecret);
            for (const node of cluster.nodes) {
              if (node.vmid) {
                try {
                  await proxmox.stopVm(node.node, node.vmid);
                  await proxmox.deleteVm(node.node, node.vmid);
                } catch (err) {
                  console.error(`Failed to delete k8s VM ${node.vmid}:`, err);
                }
              }
            }
          }
          await prisma.vpsService.updateMany({
            where: { kubernetesClusterId: id },
            data: { status: statusValue, vmid: null, vpcId: null, vpcIp: null }
          });
          const nodesWithVpc = cluster.nodes.filter(n => n.vpcId);
          if (nodesWithVpc.length > 0) {
            const vpcIds = [...new Set(nodesWithVpc.map(n => n.vpcId!))];
            for (const vId of vpcIds) {
              await prisma.vpcNetwork.update({
                where: { id: vId },
                data: { lastUsedAt: new Date() }
              });
            }
          }
          result = await prisma.kubernetesCluster.update({
            where: { id },
            data: { status: statusValue }
          });
          if (cluster.user) {
            sendTerminationEmail(
              cluster.user.email,
              cluster.user.name || 'Customer',
              cluster.version || 'Kubernetes',
              cluster.name
            ).catch(console.error);
          }
        }
        break;
      }
      default:
        return NextResponse.json({ error: 'Unknown service type' }, { status: 400 });
    }

    await settleAdminTerminatedInvoice(type, id, result);
    return NextResponse.json({ success: true, message: 'Service terminated successfully', data: result });
  } catch (error: any) {
    console.error('Service termination error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
