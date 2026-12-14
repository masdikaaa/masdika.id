import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { decryptDeterministic } from "@/lib/encryption";
import { getEffectiveHourlyRate } from "@/lib/vps-billing-rate";
import { formatEmailStorageLabel } from "@/lib/email-service-plans";

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    // 1. Get setting
    const setting = await prisma.setting.findUnique({
      where: { key: 'payg_billing_interval' }
    });
    const interval = setting?.value || 'hourly';

    // 2. Get active PAYG services
    const activeVps = await prisma.vpsService.findMany({
      where: {
        status: { in: ['RUNNING', 'STOPPED'] },
        hourlyRate: { gt: 0 }
      },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, balance: true } },
        assignedIps: true,
        reservedIps: true
      }
    });

    const activeIps = await prisma.reservedIp.findMany({
      where: { hourlyRate: { gt: 0 } },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, balance: true } },
        vps: { select: { hostname: true } }
      }
    });

    const activeSubscriptions = await prisma.subscription.findMany({
      where: {
        status: { in: ['ACTIVE', 'SUSPENDED'] },
        cycle: 'HOURLY',
        OR: [
          { lockedHourlyPrice: { gt: 0 } },
          { plan: { hourlyPrice: { gt: 0 } } },
        ],
      },
      include: { 
        plan: true,
        user: { select: { id: true, name: true, email: true, image: true, balance: true } },
        invoices: {
          where: { reference: 'PAYG_RUNNING', type: 'SUBSCRIPTION' },
          orderBy: { createdAt: 'desc' as const },
          take: 1
        }
      }
    });

    const activeDatabases = await prisma.databaseService.findMany({
      where: {
        billingMode: 'PAYG',
        status: { in: ['RUNNING', 'STOPPED', 'SUSPENDED'] },
        hourlyRate: { gt: 0 }
      },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, balance: true } }
      }
    });

    const activeApps = await prisma.appService.findMany({
      where: {
        billingMode: 'PAYG',
        status: { in: ['RUNNING', 'STOPPED', 'SUSPENDED'] },
        hourlyRate: { gt: 0 }
      },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, balance: true } }
      }
    });

    const activeObjectStorage = await prisma.objectStorageService.findMany({
      where: {
        billingMode: 'PAYG',
        status: { in: ['RUNNING', 'STOPPED', 'SUSPENDED'] },
        hourlyRate: { gt: 0 }
      },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, balance: true } }
      }
    });

    const activeAppPlatforms = await prisma.appPlatformService.findMany({
      where: {
        billingMode: 'PAYG',
        status: { in: ['RUNNING', 'STOPPED', 'SUSPENDED'] },
        hourlyRate: { gt: 0 }
      },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, balance: true } }
      }
    });

    const activeEmailServices = await prisma.emailService.findMany({
      where: {
        billingMode: 'PAYG',
        status: { in: ['RUNNING', 'STOPPED', 'SUSPENDED'] },
        hourlyRate: { gt: 0 }
      },
      include: {
        user: { select: { id: true, name: true, email: true, image: true, balance: true } }
      }
    });

    const activeWaServices = prisma.whatsAppService?.findMany
      ? await prisma.whatsAppService.findMany({
          where: {
            billingMode: 'PAYG',
            status: { in: ['RUNNING', 'STOPPED', 'SUSPENDED'] },
            hourlyRate: { gt: 0 }
          },
          include: {
            user: { select: { id: true, name: true, email: true, image: true, balance: true } }
          }
        })
      : [];

    const activeNatVps = prisma.natVpsService?.findMany
      ? await prisma.natVpsService.findMany({
          where: {
            billingMode: 'PAYG',
            status: { in: ['RUNNING', 'STOPPED', 'SUSPENDED'] },
            hourlyRate: { gt: 0 }
          },
          include: {
            user: { select: { id: true, name: true, email: true, image: true, balance: true } }
          }
        })
      : [];

    // 3. Group by customer
    const customersMap = new Map<number, any>();

    const addServiceToCustomer = (userId: number, user: any, service: any) => {
      if (!customersMap.has(userId)) {
        customersMap.set(userId, {
          id: userId,
          name: decryptDeterministic(user.name),
          email: decryptDeterministic(user.email),
          image: user.image,
          balance: user.balance || 0,
          services: [],
          totalAccumulatedCost: 0,
          totalHourlyBurn: 0,
          hasInvoiceThisMonth: false
        });
      }
      const customer = customersMap.get(userId);
      customer.services.push(service);
      customer.totalAccumulatedCost += service.accumulatedCost || 0;
      customer.totalHourlyBurn += service.hourlyRate || 0;
    };

    const pricingItems = await prisma.vpsPricing.findMany();
    const pricing: Record<string, number> = {};
    pricingItems.forEach(item => { pricing[item.key] = item.pricePerHour; });

    for (const vps of activeVps) {
      const primaryAssigned = vps.assignedIps?.find(ip => ip.isPrimary) || vps.assignedIps?.[0];
      const attachedReserved = vps.reservedIps?.[0];
      const localIp = primaryAssigned?.ipAddress || attachedReserved?.ipAddress || null;
      const publicIp = primaryAssigned?.publicIp || attachedReserved?.publicIp || null;

      addServiceToCustomer(vps.user.id, vps.user, {
        id: `vps-${vps.id}`,
        type: 'VPS',
        name: vps.hostname,
        ipAddress: localIp,
        publicIp: publicIp || null,
        // Rate actually charged right now (STOPPED => storage only)
        hourlyRate: getEffectiveHourlyRate(vps, pricing),
        fullHourlyRate: vps.hourlyRate,
        accumulatedCost: vps.accumulatedCost,
        status: vps.status,
        createdAt: vps.createdAt
      });
    }

    for (const ip of activeIps) {
      addServiceToCustomer(ip.user.id, ip.user, {
        id: `ip-${ip.id}`,
        type: 'Reserved IP',
        name: ip.ipAddress,
        ipAddress: ip.ipAddress,
        publicIp: ip.publicIp || null,
        vpsHostname: ip.vps?.hostname || null,
        hourlyRate: ip.hourlyRate,
        accumulatedCost: ip.accumulatedCost,
        status: ip.isAttached ? 'ATTACHED' : 'UNATTACHED',
        createdAt: ip.createdAt
      });
    }

    for (const sub of activeSubscriptions) {
      // Read accumulated cost from the PAYG_RUNNING invoice (incremented hourly by cron)
      const runningInvoice = sub.invoices[0];
      const accumulatedCost = runningInvoice?.amount || 0;
      const effectiveSubRate = sub.lockedHourlyPrice > 0 ? sub.lockedHourlyPrice : sub.plan.hourlyPrice;

      addServiceToCustomer(sub.user.id, sub.user, {
        id: `sub-${sub.id}`,
        type: 'Subscription',
        name: `${sub.plan.name} (${sub.plan.service})`,
        hourlyRate: sub.status === 'SUSPENDED' ? 0 : effectiveSubRate,
        fullHourlyRate: effectiveSubRate,
        accumulatedCost,
        status: sub.status,
        createdAt: sub.createdAt
      });
    }

    for (const db of activeDatabases) {
      addServiceToCustomer(db.user.id, db.user, {
        id: `db-${db.id}`,
        type: 'Database',
        name: `${db.name} (${db.type} ${db.version})`,
        ipAddress: `${db.host}:${db.port}`,
        publicIp: db.host || null,
        hourlyRate: db.status === 'SUSPENDED' ? 0 : db.hourlyRate,
        fullHourlyRate: db.hourlyRate,
        accumulatedCost: db.accumulatedCost || 0,
        status: db.status,
        createdAt: db.createdAt
      });
    }

    for (const app of activeApps) {
      const appHost = app.subdomain ? `${app.subdomain}.${app.host}` : app.host;
      addServiceToCustomer(app.user.id, app.user, {
        id: `app-${app.id}`,
        type: 'Managed App',
        name: `${app.name} (${app.appType})`,
        ipAddress: app.port ? `${appHost}:${app.port}` : appHost,
        publicIp: appHost || null,
        hourlyRate: app.status === 'SUSPENDED' ? 0 : app.hourlyRate,
        fullHourlyRate: app.hourlyRate,
        accumulatedCost: app.accumulatedCost || 0,
        status: app.status,
        createdAt: app.createdAt
      });
    }

    for (const obj of activeObjectStorage) {
      addServiceToCustomer(obj.user.id, obj.user, {
        id: `object-storage-${obj.id}`,
        type: 'Object Storage',
        name: `${obj.name} (${obj.storageGb} GB)`,
        ipAddress: obj.planName,
        publicIp: null,
        hourlyRate: obj.status === 'SUSPENDED' ? 0 : obj.hourlyRate,
        fullHourlyRate: obj.hourlyRate,
        accumulatedCost: obj.accumulatedCost || 0,
        status: obj.status,
        createdAt: obj.createdAt
      });
    }

    for (const mailSvc of activeEmailServices) {
      addServiceToCustomer(mailSvc.user.id, mailSvc.user, {
        id: `email-${mailSvc.id}`,
        type: 'Email & SMTP Relay',
        name: `${mailSvc.name} (${formatEmailStorageLabel(mailSvc.planName, mailSvc.storageGb)})`,
        ipAddress: mailSvc.planName,
        publicIp: null,
        hourlyRate: mailSvc.status === 'SUSPENDED' ? 0 : mailSvc.hourlyRate,
        fullHourlyRate: mailSvc.hourlyRate,
        accumulatedCost: mailSvc.accumulatedCost || 0,
        status: mailSvc.status,
        createdAt: mailSvc.createdAt
      });
    }

    for (const waSvc of activeWaServices) {
      addServiceToCustomer(waSvc.user.id, waSvc.user, {
        id: `whatsapp-${waSvc.id}`,
        type: 'WhatsApp OTP Gateway',
        name: `${waSvc.name} (${waSvc.planName})`,
        ipAddress: `${waSvc.maxDevices} Devices`,
        publicIp: null,
        hourlyRate: waSvc.status === 'SUSPENDED' ? 0 : waSvc.hourlyRate,
        fullHourlyRate: waSvc.hourlyRate,
        accumulatedCost: waSvc.accumulatedCost || 0,
        status: waSvc.status,
        createdAt: waSvc.createdAt
      });
    }

    for (const app of activeAppPlatforms) {
      const appHost = app.subdomain ? `${app.subdomain}.${app.host}` : app.host;
      addServiceToCustomer(app.user.id, app.user, {
        id: `app-platform-${app.id}`,
        type: 'App Platform',
        name: `${app.name} (${app.buildType})`,
        ipAddress: app.port ? `${appHost}:${app.port}` : appHost,
        publicIp: appHost || null,
        hourlyRate: app.status === 'SUSPENDED' ? 0 : app.hourlyRate,
        fullHourlyRate: app.hourlyRate,
        accumulatedCost: app.accumulatedCost || 0,
        status: app.status,
        createdAt: app.createdAt
      });
    }

    for (const nv of activeNatVps) {
      const endpoint = `${nv.host || 'nat.masdika.id'}:${nv.sshPort}`;
      addServiceToCustomer(nv.user.id, nv.user, {
        id: `nat-vps-${nv.id}`,
        type: 'NAT VPS',
        name: `${nv.name} (${nv.osTemplate})`,
        ipAddress: endpoint,
        publicIp: nv.publicIp || nv.host || null,
        hourlyRate: nv.status === 'SUSPENDED' ? 0 : nv.hourlyRate,
        fullHourlyRate: nv.hourlyRate,
        accumulatedCost: nv.accumulatedCost || 0,
        status: nv.status,
        createdAt: nv.createdAt
      });
    }

    // 4. Check for this month's invoices for these customers
    const userIds = Array.from(customersMap.keys());
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    if (userIds.length > 0) {
      const recentInvoices = await prisma.invoice.findMany({
        where: {
          userId: { in: userIds },
          OR: [
            { createdAt: { gte: startOfMonth } },
            { reference: 'PAYG_RUNNING' }
          ]
        },
        select: { userId: true }
      });

      for (const invoice of recentInvoices) {
        if (customersMap.has(invoice.userId)) {
          customersMap.get(invoice.userId).hasInvoiceThisMonth = true;
        }
      }
    }

    const customers = Array.from(customersMap.values());

    // 5. Calculate Balance Sufficiency & Projected Runtime for each customer
    for (const customer of customers) {
      const balance = customer.balance || 0;
      const hourlyBurn = customer.totalHourlyBurn || 0;

      let balanceStatus: 'SUFFICIENT' | 'LOW' | 'EXHAUSTED' = 'SUFFICIENT';
      let remainingHours = 0;
      let remainingDays = 0;

      if (hourlyBurn > 0) {
        remainingHours = Math.floor(balance / hourlyBurn);
        remainingDays = Math.floor(remainingHours / 24);
      } else {
        remainingHours = balance > 0 ? 999999 : 0;
        remainingDays = balance > 0 ? 99999 : 0;
      }

      if (balance <= 0 || (hourlyBurn > 0 && balance < hourlyBurn)) {
        balanceStatus = 'EXHAUSTED'; // Saldo Habis / Kritis (Segera Suspend)
      } else if (remainingHours < 24) {
        balanceStatus = 'LOW'; // Saldo Menipis (<24 jam)
      } else {
        balanceStatus = 'SUFFICIENT'; // Saldo Cukup
      }

      customer.balanceStatus = balanceStatus;
      customer.remainingHours = remainingHours;
      customer.remainingDays = remainingDays;
    }

    // 5b. Fetch low balance alert history for customers
    const alertSettings = await prisma.setting.findMany({
      where: { key: { startsWith: 'LOW_BALANCE_ALERT_' } }
    });
    const alertMap = new Map<number, any>();
    for (const s of alertSettings) {
      const uid = parseInt(s.key.replace('LOW_BALANCE_ALERT_', ''), 10);
      if (!isNaN(uid)) {
        try { alertMap.set(uid, JSON.parse(s.value)); } catch {}
      }
    }

    for (const customer of customers) {
      customer.lowBalanceAlert = alertMap.get(customer.id) || null;
    }

    const stats = {
      totalCustomers: customers.length,
      sufficientCustomers: customers.filter(c => c.balanceStatus === 'SUFFICIENT').length,
      lowCustomers: customers.filter(c => c.balanceStatus === 'LOW').length,
      exhaustedCustomers: customers.filter(c => c.balanceStatus === 'EXHAUSTED').length,
      totalUnbilled: customers.reduce((acc, c) => acc + c.totalAccumulatedCost, 0),
      totalServices: customers.reduce((acc, c) => acc + c.services.length, 0),
    };

    return NextResponse.json({
      interval,
      customers,
      stats
    });

  } catch (error: any) {
    console.error("GET PAYG Monitor Error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json();

    if (body.action === 'trigger-alerts') {
      const { checkAndSendLowBalanceAlerts } = await import('@/lib/low-balance-alert');
      const alertResult = await checkAndSendLowBalanceAlerts();
      return NextResponse.json({
        success: true,
        message: `Check completed. ${alertResult.alertsSent} warning email(s) sent, ${alertResult.skippedCooldown} in 24h cooldown.`,
        data: alertResult,
      });
    }

    if (body.action === 'send-single-alert' && body.userId) {
      const { sendSingleLowBalanceAlert } = await import('@/lib/low-balance-alert');
      const result = await sendSingleLowBalanceAlert(Number(body.userId));
      if (!result.success) {
        return NextResponse.json({
          success: false,
          error: result.message,
          alreadySent: result.alreadySent,
        }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        message: result.message,
      });
    }

    const { interval } = body;

    if (interval) {
      if (!['hourly', 'minutely'].includes(interval)) {
        return NextResponse.json({ error: "Invalid interval" }, { status: 400 });
      }

      await prisma.setting.upsert({
        where: { key: 'payg_billing_interval' },
        update: { value: interval },
        create: { key: 'payg_billing_interval', value: interval }
      });

      return NextResponse.json({ success: true, message: `Interval updated to ${interval}` });
    }

    return NextResponse.json({ error: "No valid action provided" }, { status: 400 });
  } catch (error: any) {
    console.error("POST PAYG Monitor Error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}
