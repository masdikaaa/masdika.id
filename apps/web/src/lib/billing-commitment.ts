import { prisma } from "./prisma";

export interface UserServicesCommitment {
  vpsMonthly: number;
  dbMonthly: number;
  appMonthly: number;
  subMonthly: number;
  reservedIpMonthly: number;
  objectStorageMonthly: number;
  appPlatformMonthly: number;
  emailMonthly: number;
  totalMonthly: number;
  activeVpsCount: number;
  activeDbCount: number;
  activeAppCount: number;
  activeAppPlatformCount: number;
  activeSubCount: number;
  activeIpCount: number;
  activeObjectStorageCount: number;
  activeEmailCount: number;
  totalActiveCount: number;
}

/**
 * Calculates the total monthly commitment of all active services for a given user.
 * Services include:
 * - Cloud VPS instances (hourlyRate * 730)
 * - Managed Databases (monthlyPrice or hourlyRate * 720)
 * - Managed Apps (monthlyPrice or hourlyRate * 720)
 * - Subscriptions such as File CDN and API Hub (hourlyPrice * 730 or monthly price)
 * - Standalone Reserved IPs (hourlyRate * 730)
 */
export async function getUserServicesCommitment(
  userId: number,
  tx: any = prisma
): Promise<UserServicesCommitment> {
  const [activeVps, activeDb, activeApps, activeSubs, activeIps, activeObj, activeAppPlatforms, activeEmails, activeWa, activeNatVps] = await Promise.all([
    tx.vpsService.findMany({
      where: {
        userId,
        status: { notIn: ["TERMINATED", "TERMINATING"] },
      },
      select: { hourlyRate: true },
    }),
    tx.databaseService.findMany({
      where: {
        userId,
        status: { notIn: ["TERMINATED"] },
      },
      select: { monthlyPrice: true, hourlyRate: true, billingMode: true },
    }),
    tx.appService.findMany({
      where: {
        userId,
        status: { notIn: ["TERMINATED"] },
      },
      select: { monthlyPrice: true, hourlyRate: true, billingMode: true },
    }),
    tx.subscription.findMany({
      where: {
        userId,
        status: { in: ["ACTIVE", "SUSPENDED"] },
      },
      include: {
        plan: {
          select: { price: true, hourlyPrice: true, service: true },
        },
      },
    }),
    tx.reservedIp.findMany({
      where: {
        userId,
        isAttached: false,
      },
      select: { hourlyRate: true },
    }),
    tx.objectStorageService.findMany({
      where: {
        userId,
        status: { notIn: ["TERMINATED"] },
      },
      select: { monthlyPrice: true, hourlyRate: true, billingMode: true },
    }),
    tx.appPlatformService.findMany({
      where: {
        userId,
        status: { notIn: ["TERMINATED"] },
      },
      select: { monthlyPrice: true, hourlyRate: true, billingMode: true },
    }),
    tx.emailService.findMany({
      where: {
        userId,
        status: { notIn: ["TERMINATED"] },
      },
      select: { monthlyPrice: true, hourlyRate: true, billingMode: true },
    }),
    tx.whatsAppService?.findMany
      ? tx.whatsAppService.findMany({
          where: {
            userId,
            status: { notIn: ["TERMINATED"] },
          },
          select: { monthlyPrice: true, hourlyRate: true, billingMode: true },
        })
      : Promise.resolve([]),
    tx.natVpsService?.findMany
      ? tx.natVpsService.findMany({
          where: {
            userId,
            status: { notIn: ["TERMINATED"] },
          },
          select: { monthlyPrice: true, hourlyRate: true, billingMode: true },
        })
      : Promise.resolve([]),
  ]);

  const vpsMonthly = activeVps.reduce(
    (sum: number, v: any) => sum + Math.round((v.hourlyRate || 0) * 730),
    0
  );

  const dbMonthly = activeDb.reduce((sum: number, d: any) => {
    const cost = d.monthlyPrice || Math.round((d.hourlyRate || 0) * 720);
    return sum + (cost || 0);
  }, 0);

  const appMonthly = activeApps.reduce((sum: number, a: any) => {
    const cost = a.monthlyPrice || Math.round((a.hourlyRate || 0) * 720);
    return sum + (cost || 0);
  }, 0);

  const subMonthly = activeSubs.reduce((sum: number, s: any) => {
    const cost = s.plan?.hourlyPrice ? Math.round(s.plan.hourlyPrice * 730) : (s.plan?.price || 0);
    return sum + (cost || 0);
  }, 0);

  const reservedIpMonthly = activeIps.reduce(
    (sum: number, ip: any) => sum + Math.round((ip.hourlyRate || 0) * 730),
    0
  );

  const objectStorageMonthly = activeObj.reduce((sum: number, o: any) => {
    const cost = o.monthlyPrice || Math.round((o.hourlyRate || 0) * 730);
    return sum + (cost || 0);
  }, 0);

  const appPlatformMonthly = activeAppPlatforms.reduce((sum: number, a: any) => {
    const cost = a.monthlyPrice || Math.round((a.hourlyRate || 0) * 720);
    return sum + (cost || 0);
  }, 0);

  const emailMonthly = activeEmails.reduce((sum: number, m: any) => {
    const cost = m.monthlyPrice || Math.round((m.hourlyRate || 0) * 730);
    return sum + (cost || 0);
  }, 0);

  const waMonthly = activeWa.reduce((sum: number, w: any) => {
    const cost = w.monthlyPrice || Math.round((w.hourlyRate || 0) * 730);
    return sum + (cost || 0);
  }, 0);

  const totalMonthly = vpsMonthly + dbMonthly + appMonthly + subMonthly + reservedIpMonthly + objectStorageMonthly + appPlatformMonthly + emailMonthly + waMonthly + (activeNatVps || []).reduce((sum: number, n: any) => sum + (n.monthlyPrice || Math.round((n.hourlyRate || 0) * 720)), 0);
  const totalActiveCount = activeVps.length + activeDb.length + activeApps.length + activeSubs.length + activeIps.length + activeObj.length + activeAppPlatforms.length + activeEmails.length + activeWa.length + (activeNatVps || []).length;

  return {
    vpsMonthly,
    dbMonthly,
    appMonthly,
    appPlatformMonthly,
    subMonthly,
    reservedIpMonthly,
    objectStorageMonthly,
    emailMonthly,
    totalMonthly,
    activeVpsCount: activeVps.length,
    activeDbCount: activeDb.length,
    activeAppCount: activeApps.length,
    activeAppPlatformCount: activeAppPlatforms.length,
    activeSubCount: activeSubs.length,
    activeIpCount: activeIps.length,
    activeObjectStorageCount: activeObj.length,
    activeEmailCount: activeEmails.length,
    totalActiveCount,
  };
}

/**
 * Validates that user balance is sufficient to cover ALL current active services plus the new service.
 * Enforces strict commitment consistency in English across all services.
 */
export async function assertSufficientCommitmentBalance({
  userId,
  userBalance,
  newServiceMonthly,
  serviceName,
  tx = prisma,
}: {
  userId: number;
  userBalance: number;
  newServiceMonthly: number;
  serviceName: string;
  tx?: any;
}): Promise<{
  requiredBalance: number;
  currentCommitment: number;
}> {
  const commitment = await getUserServicesCommitment(userId, tx);
  const requiredBalance = commitment.totalMonthly + newServiceMonthly;

  if (userBalance < requiredBalance) {
    const breakdownParts = [];
    if (commitment.activeVpsCount > 0) breakdownParts.push(`${commitment.activeVpsCount} VPS (Rp ${commitment.vpsMonthly.toLocaleString("id-ID")}/mo)`);
    if (commitment.activeDbCount > 0) breakdownParts.push(`${commitment.activeDbCount} Database (Rp ${commitment.dbMonthly.toLocaleString("id-ID")}/mo)`);
    if (commitment.activeAppCount > 0) breakdownParts.push(`${commitment.activeAppCount} Managed App (Rp ${commitment.appMonthly.toLocaleString("id-ID")}/mo)`);
    if (commitment.activeSubCount > 0) breakdownParts.push(`${commitment.activeSubCount} Subscription/CDN (Rp ${commitment.subMonthly.toLocaleString("id-ID")}/mo)`);
    if (commitment.activeIpCount > 0) breakdownParts.push(`${commitment.activeIpCount} Reserved IP (Rp ${commitment.reservedIpMonthly.toLocaleString("id-ID")}/mo)`);
    if (commitment.activeObjectStorageCount > 0) breakdownParts.push(`${commitment.activeObjectStorageCount} Object Storage (Rp ${commitment.objectStorageMonthly.toLocaleString("id-ID")}/mo)`);
    if (commitment.activeEmailCount > 0) breakdownParts.push(`${commitment.activeEmailCount} Email & SMTP (Rp ${commitment.emailMonthly.toLocaleString("id-ID")}/mo)`);

    const activeDetails =
      commitment.totalMonthly > 0
        ? `Current active services commitment: Rp ${commitment.totalMonthly.toLocaleString("id-ID")}/mo [${breakdownParts.join(", ")}]. `
        : "";

    throw new Error(
      `Insufficient account balance for accumulated services commitment. ${activeDetails}Estimated cost for ${serviceName}: Rp ${newServiceMonthly.toLocaleString("id-ID")}/mo. Total required balance: Rp ${requiredBalance.toLocaleString("id-ID")}, but your current balance is Rp ${userBalance.toLocaleString("id-ID")}. Please top up your balance to deploy.`
    );
  }

  return {
    requiredBalance,
    currentCommitment: commitment.totalMonthly,
  };
}
