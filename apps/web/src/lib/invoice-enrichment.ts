import { prisma } from '@/lib/prisma';
import { parseInvoiceDetails } from '@/lib/invoice-display';

/**
 * Enriches invoices that reference Managed App, Managed Database, Object Storage, or WhatsApp OTP
 * via JSON `details` so legacy and new invoices always display full plan & spec info.
 */
export async function enrichInvoicesWithServiceDetails<T extends { type?: string | null; details?: string | null; invoiceNumber?: string | null }>(
  invoices: T[]
): Promise<T[]> {
  if (!Array.isArray(invoices) || invoices.length === 0) return invoices;

  const appIds = new Set<number>();
  const dbIds = new Set<number>();
  const s3Ids = new Set<number>();
  const waIds = new Set<number>();
  const natIds = new Set<number>();

  const parsedMap = new Map<number, Record<string, any>>();

  invoices.forEach((inv, idx) => {
    const d = parseInvoiceDetails(inv.details);
    if (!d) return;
    parsedMap.set(idx, d);

    const hasSpecs = Boolean(d.planName && (d.storageGb || d.cpuShares || d.memoryMb || d.maxDevices));
    if (hasSpecs) return;

    if (typeof d.appServiceId === 'number') appIds.add(d.appServiceId);
    if (typeof d.databaseServiceId === 'number') dbIds.add(d.databaseServiceId);
    if (typeof d.objectStorageServiceId === 'number') s3Ids.add(d.objectStorageServiceId);
    if (typeof d.whatsappServiceId === 'number') waIds.add(d.whatsappServiceId);
    if (typeof d.natVpsServiceId === 'number') natIds.add(d.natVpsServiceId);
  });

  if (appIds.size === 0 && dbIds.size === 0 && s3Ids.size === 0 && waIds.size === 0 && natIds.size === 0) {
    return invoices;
  }

  const [apps, dbs, s3s, was, nats] = await Promise.all([
    appIds.size > 0
      ? prisma.appService.findMany({
          where: { id: { in: Array.from(appIds) } },
          select: { id: true, name: true, appType: true, planName: true, cpuShares: true, memoryMb: true, storageGb: true, billingMode: true },
        })
      : Promise.resolve([]),
    dbIds.size > 0
      ? prisma.databaseService.findMany({
          where: { id: { in: Array.from(dbIds) } },
          select: { id: true, name: true, type: true, version: true, planName: true, cpuShares: true, memoryMb: true, storageGb: true, billingMode: true },
        })
      : Promise.resolve([]),
    s3Ids.size > 0
      ? prisma.objectStorageService.findMany({
          where: { id: { in: Array.from(s3Ids) } },
          select: { id: true, name: true, planName: true, storageGb: true, billingMode: true },
        })
      : Promise.resolve([]),
    waIds.size > 0
      ? prisma.whatsAppService.findMany({
          where: { id: { in: Array.from(waIds) } },
          select: { id: true, name: true, planName: true, maxDevices: true, dailySendLimit: true, billingMode: true },
        })
      : Promise.resolve([]),
    natIds.size > 0
      ? prisma.natVpsService.findMany({
          where: { id: { in: Array.from(natIds) } },
          select: { id: true, name: true, planName: true, osTemplate: true, cpuShares: true, memoryMb: true, storageGb: true, billingMode: true },
        })
      : Promise.resolve([]),
  ]);

  const appById = new Map(apps.map((a) => [a.id, a]));
  const dbById = new Map(dbs.map((d) => [d.id, d]));
  const s3ById = new Map(s3s.map((s) => [s.id, s]));
  const waById = new Map(was.map((w) => [w.id, w]));
  const natById = new Map(nats.map((n) => [n.id, n]));

  return invoices.map((inv, idx) => {
    const d = parsedMap.get(idx);
    if (!d) return inv;

    let enriched: Record<string, any> | null = null;

    if (typeof d.appServiceId === 'number' && appById.has(d.appServiceId)) {
      const a = appById.get(d.appServiceId)!;
      enriched = {
        ...d,
        name: d.name || a.name,
        appType: d.appType || a.appType,
        planName: d.planName || a.planName,
        cpuShares: d.cpuShares ?? a.cpuShares,
        memoryMb: d.memoryMb ?? a.memoryMb,
        storageGb: d.storageGb ?? a.storageGb,
        billingMode: d.billingMode || a.billingMode,
      };
    } else if (typeof d.databaseServiceId === 'number' && dbById.has(d.databaseServiceId)) {
      const db = dbById.get(d.databaseServiceId)!;
      enriched = {
        ...d,
        name: d.name || db.name,
        dbType: d.dbType || db.type,
        version: d.version || db.version,
        planName: d.planName || db.planName,
        cpuShares: d.cpuShares ?? db.cpuShares,
        memoryMb: d.memoryMb ?? db.memoryMb,
        storageGb: d.storageGb ?? db.storageGb,
        billingMode: d.billingMode || db.billingMode,
      };
    } else if (typeof d.objectStorageServiceId === 'number' && s3ById.has(d.objectStorageServiceId)) {
      const s3 = s3ById.get(d.objectStorageServiceId)!;
      enriched = {
        ...d,
        name: d.name || s3.name,
        planName: d.planName || s3.planName,
        storageGb: d.storageGb ?? s3.storageGb,
        billingMode: d.billingMode || s3.billingMode,
      };
    } else if (typeof d.whatsappServiceId === 'number' && waById.has(d.whatsappServiceId)) {
      const wa = waById.get(d.whatsappServiceId)!;
      enriched = {
        ...d,
        name: d.name || wa.name,
        planName: d.planName || wa.planName,
        maxDevices: d.maxDevices ?? wa.maxDevices,
        dailySendLimit: d.dailySendLimit ?? wa.dailySendLimit,
        billingMode: d.billingMode || wa.billingMode,
      };
    } else if (typeof d.natVpsServiceId === 'number' && natById.has(d.natVpsServiceId)) {
      const nv = natById.get(d.natVpsServiceId)!;
      enriched = {
        ...d,
        name: d.name || nv.name,
        planName: d.planName || nv.planName,
        os: d.os || nv.osTemplate,
        cpuShares: d.cpuShares ?? nv.cpuShares,
        memoryMb: d.memoryMb ?? nv.memoryMb,
        storageGb: d.storageGb ?? nv.storageGb,
        billingMode: d.billingMode || nv.billingMode,
      };
    }

    if (!enriched) return inv;
    return {
      ...inv,
      details: JSON.stringify(enriched),
    };
  });
}
