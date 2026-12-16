import { prisma } from "@/lib/prisma";
import { decryptDeterministic } from "@/lib/encryption";
import { sendLowBalanceAlertEmail } from "@/lib/email";
import { getEffectiveHourlyRate } from "@/lib/vps-billing-rate";
import { formatEmailStorageLabel } from "@/lib/email-service-plans";
import { checkAndSendBudgetGuardAlerts } from "@/lib/cost-explorer";

export interface LowBalanceCheckResult {
  checkedCustomers: number;
  lowBalanceCount: number;
  alertsSent: number;
  skippedCooldown: number;
  clearedCooldown: number;
  errors: string[];
}

/**
 * Checks all active PAYG / hourly services (VPS, Reserved IPs, Subscriptions/File CDN/etc.)
 * across all customers. If a customer's balance is running low (remaining runtime <= 24 hours),
 * dispatches a warning email with a 24-hour deduplication cooldown.
 */
export async function checkAndSendLowBalanceAlerts(): Promise<LowBalanceCheckResult> {
  const result: LowBalanceCheckResult = {
    checkedCustomers: 0,
    lowBalanceCount: 0,
    alertsSent: 0,
    skippedCooldown: 0,
    clearedCooldown: 0,
    errors: [],
  };

  try {
    // 1. Get threshold setting (default 24 hours)
    const thresholdSetting = await prisma.setting.findUnique({
      where: { key: "low_balance_hours_threshold" },
    });
    const hoursThreshold = thresholdSetting ? parseInt(thresholdSetting.value, 10) || 24 : 24;

    // 2. Fetch all active PAYG services across all categories
    // Category A: VPS Services (Running or Stopped with hourlyRate > 0)
    const activeVps = await prisma.vpsService.findMany({
      where: {
        status: { in: ["RUNNING", "STOPPED"] },
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
        assignedIps: true,
        reservedIps: true,
      },
    });

    // Category B: Reserved IPs (hourlyRate > 0)
    const activeIps = await prisma.reservedIp.findMany({
      where: {
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
        vps: { select: { hostname: true } },
      },
    });

    // Category C: Subscriptions (File CDN, etc.)
    const activeSubscriptions = await prisma.subscription.findMany({
      where: {
        status: "ACTIVE",
        plan: { hourlyPrice: { gt: 0 } },
        user: { isSuspended: false },
      },
      include: {
        plan: true,
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
    });

    // Category D: Managed Databases (Running or Stopped with hourlyRate > 0)
    const activeDatabases = await prisma.databaseService.findMany({
      where: {
        status: { in: ["RUNNING", "STOPPED"] },
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
    });

    // Category E: Managed Applications (Running or Stopped with hourlyRate > 0)
    const activeApps = await prisma.appService.findMany({
      where: {
        status: { in: ["RUNNING", "STOPPED"] },
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
    });

    // Category F: Object Storage Services (Running or Stopped with hourlyRate > 0)
    const activeObjectStorage = await prisma.objectStorageService.findMany({
      where: {
        status: { in: ["RUNNING", "STOPPED"] },
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
    });

    // Category G: App Platform Services (Running or Stopped with hourlyRate > 0)
    const activeAppPlatforms = await prisma.appPlatformService.findMany({
      where: {
        status: { in: ["RUNNING", "STOPPED"] },
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
    });

    // Category G2: NAT VPS Services (Running or Stopped with hourlyRate > 0)
    const activeNatVps = await prisma.natVpsService.findMany({
      where: {
        status: { in: ["RUNNING", "STOPPED"] },
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
    });

    // Category H: Email & SMTP Relay Services (Running or Stopped with hourlyRate > 0)
    const activeEmailServices = await prisma.emailService.findMany({
      where: {
        status: { in: ["RUNNING", "STOPPED"] },
        hourlyRate: { gt: 0 },
        user: { isSuspended: false },
      },
      include: {
        user: { select: { id: true, name: true, email: true, balance: true } },
      },
    });

    // Category I: WhatsApp OTP Gateway Services
    const activeWaServices = prisma.whatsAppService?.findMany
      ? await prisma.whatsAppService.findMany({
          where: {
            status: { in: ["RUNNING", "STOPPED"] },
            hourlyRate: { gt: 0 },
            user: { isSuspended: false },
          },
          include: {
            user: { select: { id: true, name: true, email: true, balance: true } },
          },
        })
      : [];

    // 3. Pricing lookup for effective rates (e.g. stopped VPS storage rate)
    const pricingItems = await prisma.vpsPricing.findMany();
    const pricing: Record<string, number> = {};
    pricingItems.forEach((item) => {
      pricing[item.key] = item.pricePerHour;
    });

    // 4. Group all services by Customer
    const customersMap = new Map<
      number,
      {
        id: number;
        name: string;
        email: string;
        balance: number;
        totalHourlyBurn: number;
        services: {
          name: string;
          type: string;
          hourlyRate: number;
          ipAddress?: string | null;
          publicIp?: string | null;
          vpsHostname?: string | null;
        }[];
      }
    >();

    const addService = (
      user: { id: number; name: string; email: string; balance: number },
      service: {
        name: string;
        type: string;
        hourlyRate: number;
        ipAddress?: string | null;
        publicIp?: string | null;
        vpsHostname?: string | null;
      }
    ) => {
      if (!customersMap.has(user.id)) {
        customersMap.set(user.id, {
          id: user.id,
          name: decryptDeterministic(user.name) || user.name || "Customer",
          email: decryptDeterministic(user.email) || user.email,
          balance: user.balance || 0,
          totalHourlyBurn: 0,
          services: [],
        });
      }
      const cust = customersMap.get(user.id)!;
      cust.services.push(service);
      cust.totalHourlyBurn += service.hourlyRate || 0;
    };

    for (const vps of activeVps) {
      const primaryAssigned = vps.assignedIps?.find((ip) => ip.isPrimary) || vps.assignedIps?.[0];
      const attachedReserved = vps.reservedIps?.[0];
      const localIp = primaryAssigned?.ipAddress || attachedReserved?.ipAddress || null;
      const publicIp = primaryAssigned?.publicIp || attachedReserved?.publicIp || null;

      addService(vps.user, {
        name: vps.hostname || `VPS #${vps.id}`,
        type: "VPS",
        hourlyRate: getEffectiveHourlyRate(vps, pricing),
        ipAddress: localIp,
        publicIp: publicIp || null,
      });
    }

    for (const ip of activeIps) {
      addService(ip.user, {
        name: ip.ipAddress || `IP #${ip.id}`,
        type: "Reserved IP",
        hourlyRate: ip.hourlyRate,
        ipAddress: ip.ipAddress,
        publicIp: ip.publicIp || null,
        vpsHostname: ip.vps?.hostname || null,
      });
    }

    for (const sub of activeSubscriptions) {
      addService(sub.user, {
        name: `${sub.plan.name} (${sub.plan.service.replace("_", " ")})`,
        type: "Subscription",
        hourlyRate: sub.plan.hourlyPrice,
      });
    }

    for (const db of activeDatabases) {
      addService(db.user, {
        name: `${db.name} (${db.type} ${db.version})`,
        type: "Database",
        hourlyRate: db.hourlyRate,
        ipAddress: db.host && db.port ? `${db.host}:${db.port}` : null,
      });
    }

    for (const app of activeApps) {
      const appHost = app.subdomain ? `${app.subdomain}.${app.host}` : app.host;
      addService(app.user, {
        name: `${app.name} (${app.appType})`,
        type: "Managed App",
        hourlyRate: app.hourlyRate,
        ipAddress: app.port ? `${appHost}:${app.port}` : appHost,
        publicIp: appHost || null,
      });
    }

    for (const obj of activeObjectStorage) {
      addService(obj.user, {
        name: `${obj.name} (${obj.storageGb} GB)`,
        type: "Object Storage",
        hourlyRate: obj.hourlyRate,
        ipAddress: obj.planName,
        publicIp: null,
      });
    }

    for (const mailSvc of activeEmailServices) {
      addService(mailSvc.user, {
        name: `${mailSvc.name} (${formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb)})`,
        type: "Email & SMTP Relay",
        hourlyRate: mailSvc.hourlyRate,
        ipAddress: mailSvc.planName,
        publicIp: null,
      });
    }

    for (const waSvc of activeWaServices) {
      addService(waSvc.user, {
        name: `${waSvc.name} (${waSvc.planName})`,
        type: "WhatsApp OTP Gateway",
        hourlyRate: waSvc.hourlyRate,
        ipAddress: `${waSvc.maxDevices} Devices`,
        publicIp: null,
      });
    }

    for (const app of activeAppPlatforms) {
      const appHost = app.subdomain ? `${app.subdomain}.${app.host}` : app.host;
      addService(app.user, {
        name: `${app.name} (${app.buildType})`,
        type: "App Platform",
        hourlyRate: app.hourlyRate,
        ipAddress: app.port ? `${appHost}:${app.port}` : appHost,
        publicIp: appHost || null,
      });
    }

    for (const nv of activeNatVps) {
      const nvHost = nv.subdomain ? `${nv.subdomain}.${nv.host}` : nv.host;
      addService(nv.user, {
        name: `${nv.name} (${nv.osTemplate})`,
        type: "NAT VPS",
        hourlyRate: nv.hourlyRate,
        ipAddress: nv.sshPort ? `${nvHost}:${nv.sshPort}` : nvHost,
        publicIp: nv.publicIp || nvHost || null,
      });
    }

    result.checkedCustomers = customersMap.size;
    const now = Date.now();
    const COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours anti-spam cooldown between low balance emails

    // 5. Evaluate each customer's balance and dispatch alerts
    for (const customer of customersMap.values()) {
      const burn = customer.totalHourlyBurn;
      if (burn <= 0) continue;

      const remainingHours = Math.floor(customer.balance / burn);
      const remainingDays = Math.floor(remainingHours / 24);
      const settingKey = `LOW_BALANCE_ALERT_${customer.id}`;

      // Check if balance is low (<= hoursThreshold, e.g. 24 hours) and still positive
      const isLowBalance = customer.balance > 0 && remainingHours <= hoursThreshold;

      if (isLowBalance) {
        result.lowBalanceCount++;

        // Check if an alert was already sent for this low-balance cycle.
        // SMART SYSTEM RULE: Exactly ONE email per incident — no spam / duplicate emails
        // whether automated by cron or triggered manually by admin, until the customer tops up!
        const existingAlertSetting = await prisma.setting.findUnique({
          where: { key: settingKey },
        });

        let canSend = true;
        if (existingAlertSetting?.value) {
          canSend = false;
          result.skippedCooldown++;
        }

        if (canSend) {
          try {
            await sendLowBalanceAlertEmail({
              email: customer.email,
              userName: customer.name,
              balance: customer.balance,
              totalHourlyBurn: burn,
              remainingHours,
              remainingDays,
              services: customer.services,
            });

            // Save alert record in Setting table
            const alertPayload = JSON.stringify({
              sentAt: new Date(now).toISOString(),
              remainingHours,
              balance: customer.balance,
              totalHourlyBurn: burn,
            });

            await prisma.setting.upsert({
              where: { key: settingKey },
              update: { value: alertPayload },
              create: { key: settingKey, value: alertPayload },
            });

            // Log activity to ClientActivityLog
            await prisma.clientActivityLog.create({
              data: {
                userId: customer.id,
                description: `Low balance warning alert sent to ${customer.email} (Remaining balance: Rp ${customer.balance.toLocaleString("id-ID")}, ~${remainingHours}h remaining for ${customer.services.length} active service(s))`,
                username: "System",
                ipAddress: "127.0.0.1",
                category: "billing",
              },
            }).catch(() => {});

            result.alertsSent++;
          } catch (err: any) {
            console.error(`Failed to send low balance email to user ${customer.id}:`, err);
            result.errors.push(`User ${customer.id}: ${err.message || String(err)}`);
          }
        }
      } else if (remainingHours > hoursThreshold) {
        // Customer has sufficient balance!
        // Clear previous low balance alert lock so they can be notified again when low in the future
        const existing = await prisma.setting.findUnique({ where: { key: settingKey } });
        if (existing) {
          await prisma.setting.delete({ where: { key: settingKey } }).catch(() => {});
          result.clearedCooldown++;
        }
      }
    }
  } catch (err: any) {
    console.error("checkAndSendLowBalanceAlerts error:", err);
    result.errors.push(err.message || String(err));
  }

  try {
    await checkAndSendBudgetGuardAlerts();
  } catch (err: any) {
    console.error("checkAndSendBudgetGuardAlerts error:", err);
    result.errors.push(err.message || String(err));
  }

  return result;
}

/**
 * Manually dispatches a low balance alert for a single customer.
 * Strictly verifies that the customer has NOT already received an alert for this low balance incident.
 * If already alerted, duplicate sending is strictly blocked (smart anti-spam).
 */
export async function sendSingleLowBalanceAlert(userId: number): Promise<{
  success: boolean;
  alreadySent?: boolean;
  message: string;
}> {
  try {
    const settingKey = `LOW_BALANCE_ALERT_${userId}`;

    // 1. Check if an alert was already sent for this low-balance period
    const existing = await prisma.setting.findUnique({ where: { key: settingKey } });
    if (existing?.value) {
      try {
        const data = JSON.parse(existing.value);
        const sentDate = new Date(data.sentAt).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });
        return {
          success: false,
          alreadySent: true,
          message: `An alert email has already been sent to this customer (${sentDate}). To prevent spam, only 1 email is sent per low-balance incident.`,
        };
      } catch {
        return {
          success: false,
          alreadySent: true,
          message: "An alert email has already been sent to this customer. Only 1 email is sent per low-balance incident.",
        };
      }
    }

    // 2. Run full evaluation across services to send to this customer
    const checkResult = await checkAndSendLowBalanceAlerts();
    if (checkResult.alertsSent > 0) {
      return {
        success: true,
        message: "Warning email sent successfully to customer.",
      };
    }

    if (checkResult.skippedCooldown > 0) {
      return {
        success: false,
        alreadySent: true,
        message: "Customer has already received a warning email for this low-balance incident.",
      };
    }

    return {
      success: false,
      message: "Customer balance is currently sufficient or customer has no active hourly services.",
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || "Failed to process low balance alert.",
    };
  }
}

/**
 * Resets low balance alert status for a customer (e.g. called after balance top up).
 */
export async function clearLowBalanceAlert(userId: number): Promise<void> {
  try {
    await prisma.setting.deleteMany({
      where: { key: `LOW_BALANCE_ALERT_${userId}` },
    });
  } catch {
    // Ignore error
  }
}

