import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { decryptDeterministic } from "@/lib/encryption";
import { assertSufficientCommitmentBalance } from "@/lib/billing-commitment";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-ip";
import {
  normalizeVoucherCode,
  redeemVoucherAtomicallyTx,
  resolveStoredServicePricing,
  scheduleFirstMonthPaygVoucherRevertTx,
  VoucherValidationError,
  type RedeemedVoucherResult,
} from "@/lib/vouchers";
import {
  sendCustomerInvoiceEmail,
  sendCustomerPaymentSuccessEmail,
  sendAdminNewOrderEmail,
} from "@/lib/email";

function generateOrderId(prefix: string = 'INV') {
  const timestamp = Date.now().toString();
  const random = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ allowedRoles: ['ADMIN', 'USER'] });
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const userId = auth.userId!;
    const clientIp = getClientIp(req);
    if (!(await checkRateLimit("CHECKOUT_ORDER", `${userId}:${clientIp}`, 10, 60))) {
      return NextResponse.json({ error: "Too many checkout requests. Please wait a moment." }, { status: 429 });
    }

    const accountUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { isSuspended: true, suspendReason: true, role: true },
    });
    if (!accountUser || (accountUser.role !== "ADMIN" && accountUser.role !== "SUPER_ADMIN" && accountUser.isSuspended)) {
      return NextResponse.json(
        { error: accountUser?.suspendReason || "Your account is currently suspended." },
        { status: 403 }
      );
    }

    const rawEmail = auth.user!.email || '';
    const decryptedEmailVal = decryptDeterministic(rawEmail);
    const userEmail = (decryptedEmailVal && decryptedEmailVal.includes('@')) ? decryptedEmailVal : (rawEmail.includes('@') ? rawEmail : 'customer@masdika.id');
    const rawName = auth.user!.name || '';
    const decryptedName = decryptDeterministic(rawName);
    const userName = decryptedName || rawName || 'Customer';
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const { planId: rawPlanId, paymentMethodCode, upgradeSubscriptionId: rawUpgradeSubId, serviceName, voucherCode } = body;
    const cleanVoucherCode = normalizeVoucherCode(voucherCode);

    const planId = Number(rawPlanId);
    if (!Number.isSafeInteger(planId) || planId <= 0 || !paymentMethodCode) {
      return NextResponse.json({ error: "Invalid plan or missing required fields" }, { status: 400 });
    }

    let upgradeSubscriptionId: number | undefined = undefined;
    if (rawUpgradeSubId !== undefined && rawUpgradeSubId !== null && rawUpgradeSubId !== "") {
      const parsedSubId = Number(rawUpgradeSubId);
      if (!Number.isSafeInteger(parsedSubId) || parsedSubId <= 0) {
        return NextResponse.json({ error: "Invalid upgrade subscription identifier" }, { status: 400 });
      }
      upgradeSubscriptionId = parsedSubId;
    }

    const plan = await prisma.plan.findUnique({ where: { id: planId } });
    if (!plan || !plan.isActive) {
      return NextResponse.json({ error: "Invalid or inactive plan" }, { status: 400 });
    }

    const isBalancePayment = true;
    let paymentMethod = { code: 'BALANCE', name: 'Account Balance', fee: 0, isActive: true };

    if (plan.hourlyPrice === 0) {
      return NextResponse.json({ error: "This plan does not support PAYG." }, { status: 400 });
    }

    const settings = await prisma.setting.findMany();
    const getSetting = (key: string, defaultValue: string = "true") => {
      const s = settings.find(x => x.key === key);
      return s ? s.value : defaultValue;
    };

    if (plan.service === 'CDN' && getSetting('cdn_enabled') === 'false') {
      return NextResponse.json({ error: "CDN service is currently disabled." }, { status: 403 });
    }

    // Pre-Flight Capacity Check for new File CDN orders
    if (plan.service === 'CDN' && !upgradeSubscriptionId) {
      let planStorageGb = 0;
      try {
        const parsedLimits = JSON.parse(plan.limits || '{}');
        if (parsedLimits.storageGb !== undefined) {
          planStorageGb = Number(parsedLimits.storageGb) || 0;
        } else if (parsedLimits.storageGB !== undefined) {
          planStorageGb = Number(parsedLimits.storageGB) || 0;
        } else if (parsedLimits.storage) {
          const m = String(parsedLimits.storage).trim().match(/^(\d+)\s*(GB|MB|KB|TB)$/i);
          if (m) {
            const val = parseInt(m[1], 10);
            const u = m[2].toUpperCase();
            planStorageGb = u === 'TB' ? val * 1024 : u === 'GB' ? val : u === 'MB' ? val / 1024 : val / (1024 * 1024);
          }
        }
      } catch {
        planStorageGb = 0;
      }

      if (planStorageGb > 0) {
        const { getObjectStorageClusterCapacity } = await import('@/lib/customer-rustfs');
        const capacity = await getObjectStorageClusterCapacity();
        if (!capacity.available || capacity.freeGb < planStorageGb) {
          return NextResponse.json(
            { error: capacity.reason || `Cluster capacity full: only ${capacity.freeGb} GB available in storage pool.` },
            { status: 400 }
          );
        }
      }
    }



    const { getSuspendedSubscription } = await import('@/lib/subscription');

    let currentSub = null;
    let suspendedSub = null;

    if (upgradeSubscriptionId) {
      currentSub = await prisma.subscription.findUnique({
        where: { id: upgradeSubscriptionId },
        include: { plan: true }
      });

      if (!currentSub || currentSub.userId !== userId) {
        return NextResponse.json({ error: "Invalid subscription to upgrade" }, { status: 400 });
      }

      if (currentSub.status === 'SUSPENDED') {
        suspendedSub = currentSub;
        currentSub = null;
      }

      // Prevent cross-service swap, identical plan upgrade, or downgrade on active subscription
      if (currentSub) {
        if (plan.service !== currentSub.plan.service) {
          return NextResponse.json({ error: "Cannot upgrade across different service categories." }, { status: 400 });
        }
        if (currentSub.status === 'ACTIVE' && (plan.id === currentSub.planId || plan.price <= currentSub.plan.price)) {
          return NextResponse.json({
            error: `You must choose a higher-tier plan than your active ${currentSub.plan.name} plan.`
          }, { status: 400 });
        }
      }
    }

    let credit = 0;
    if (currentSub && currentSub.status === 'ACTIVE') {
      const now = new Date();
      const expires = new Date(currentSub.expiresAt);
      if (expires > now) {
        const remainingDays = Math.ceil((expires.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        const dailyValue = currentSub.plan.price / 30;
        credit = Math.floor(remainingDays * dailyValue);
      }
    }

    const lateFee = suspendedSub ? 15000 : 0;
    const basePrice = plan.hourlyPrice || 0;

    const finalSubtotal = basePrice;

    const finalPrice = Math.max(0, finalSubtotal - credit) + lateFee;

    // Security: Enforce accumulated active services commitment + 1 month new plan estimation atomically inside transaction
    const newServiceMonthly = Math.max(finalPrice, (plan.hourlyPrice || 0) * 730, plan.price || 0);
    let requiredBalance = newServiceMonthly;

    const fee = finalPrice > 0 ? (paymentMethod.fee || 0) : 0;
    const totalAmount = finalPrice + fee;

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 1);

    const initialStatus = (totalAmount <= 0 || isBalancePayment) ? 'ACTIVE' : 'PENDING';

    const merchantOrderId = generateOrderId();
    let createdSubscriptionId: number | null = null;
    let finalChargedTotal = totalAmount;

    try {
      await prisma.$transaction(async (tx) => {
        if (isBalancePayment) {
          // Serialize concurrent checkouts per user so commitment checks cannot race
          await tx.$executeRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
        }

        let redeemedVoucher: RedeemedVoucherResult | null = null;
        const baseMonthly = plan.price || 0;
        const baseHourly = plan.hourlyPrice || 0;
        let effectiveRequiredBalance = requiredBalance;
        let effectiveTotalAmount = totalAmount;

        if (cleanVoucherCode) {
          const normalizedServiceType = plan.service === 'VPS' ? ('CLOUD_VPS' as const) : ('CDN' as const);
          redeemedVoucher = await redeemVoucherAtomicallyTx(tx, {
            code: cleanVoucherCode,
            userId,
            serviceType: normalizedServiceType,
            planName: plan.name,
            baseMonthlyPrice: baseMonthly || Math.max(0, baseHourly * 730),
            baseHourlyRate: baseHourly,
          });
        }

        const voucherPricing = resolveStoredServicePricing({
          billingMode: 'PAYG',
          baseMonthlyPrice: baseMonthly,
          baseHourlyRate: baseHourly,
          redeemedVoucher,
        });
        const effectiveMonthly = voucherPricing.storedMonthlyPrice;
        const effectiveHourly = voucherPricing.storedHourlyRate;

        if (redeemedVoucher) {
          const discountedFinalPrice = Math.max(0, voucherPricing.upfrontHourlyRate - credit) + lateFee;
          const discountedFee = discountedFinalPrice > 0 ? (paymentMethod.fee || 0) : 0;
          effectiveTotalAmount = discountedFinalPrice + discountedFee;
        }
        finalChargedTotal = effectiveTotalAmount;

        if (isBalancePayment) {
          const freshUser = await tx.user.findUnique({
            where: { id: userId },
            select: { balance: true, isSuspended: true, role: true }
          });
          if (!freshUser || (freshUser.role !== 'ADMIN' && freshUser.role !== 'SUPER_ADMIN' && freshUser.isSuspended)) {
            throw new Error("USER_SUSPENDED");
          }

          const commitmentMonthly = Math.max(effectiveTotalAmount, effectiveHourly * 730, effectiveMonthly);
          const commitmentCheck = await assertSufficientCommitmentBalance({
            userId,
            userBalance: freshUser?.balance || 0,
            newServiceMonthly: commitmentMonthly,
            serviceName: `${plan.name} (${plan.service || 'Plan'})`,
            tx,
          });
          effectiveRequiredBalance = commitmentCheck.requiredBalance;
          requiredBalance = effectiveRequiredBalance;
        }

        if (initialStatus === 'ACTIVE' && currentSub) {
          const upgraded = await tx.subscription.updateMany({
            where: { id: currentSub.id, userId, status: 'ACTIVE' },
            data: { status: 'UPGRADED' }
          });
          if (upgraded.count === 0) {
            throw new Error("SUB_ALREADY_UPGRADED");
          }
        }

        if (initialStatus === 'ACTIVE' && suspendedSub) {
          const recovered = await tx.subscription.updateMany({
            where: { id: suspendedSub.id, userId, status: 'SUSPENDED' },
            data: { status: 'RECOVERED' }
          });
          if (recovered.count === 0) {
            throw new Error("SUB_ALREADY_UPGRADED");
          }
        }

        // Enforce 730h requiredBalance atomically inside transaction even when credit reduces totalAmount to 0!
        if (isBalancePayment) {
          const updateResult = await tx.user.updateMany({
            where: {
              id: userId,
              ...(accountUser.role !== 'ADMIN' && accountUser.role !== 'SUPER_ADMIN' ? { isSuspended: false } : {}),
              balance: { gte: effectiveRequiredBalance }
            },
            data: {
              ...(effectiveTotalAmount > 0 ? { balance: { decrement: effectiveTotalAmount } } : {})
            }
          });

          if (updateResult.count === 0) {
            throw new Error("INSUFFICIENT_BALANCE");
          }
        }

        const subscription = await tx.subscription.create({
          data: {
            userId,
            planId,
            name: typeof serviceName === 'string' && serviceName.trim() ? serviceName.trim().slice(0, 80) : plan.name,
            cycle: 'HOURLY',
            status: initialStatus,
            expiresAt,
            lockedPrice: effectiveMonthly,
            lockedHourlyPrice: effectiveHourly
          }
        });
        createdSubscriptionId = subscription.id;

        if (voucherPricing.shouldSchedulePaygRevert) {
          await scheduleFirstMonthPaygVoucherRevertTx(tx, {
            serviceModel: 'subscription',
            serviceId: subscription.id,
            normalMonthlyPrice: baseMonthly,
            normalHourlyRate: baseHourly,
          });
        }

        if (initialStatus === 'ACTIVE' && upgradeSubscriptionId) {
          await tx.vpsService.updateMany({
            where: { subscriptionId: upgradeSubscriptionId, userId },
            data: { subscriptionId: subscription.id }
          });
          if (plan.service === 'CDN') {
            await Promise.all([
              tx.cdnBucket.updateMany({
                where: { subscriptionId: upgradeSubscriptionId, userId },
                data: { subscriptionId: subscription.id },
              }),
              tx.cdnApiKey.updateMany({
                where: { subscriptionId: upgradeSubscriptionId, userId },
                data: { subscriptionId: subscription.id },
              }),
              tx.secureMedia.updateMany({
                where: { subscriptionId: upgradeSubscriptionId, userId },
                data: { subscriptionId: subscription.id },
              }),
            ]);
          }
        }

        await tx.invoice.create({
          data: {
            invoiceNumber: merchantOrderId,
            userId,
            subscriptionId: subscription.id,
            amount: effectiveTotalAmount,
            status: initialStatus === 'ACTIVE' ? 'PAID' : 'PENDING',
            paymentMethod: paymentMethod.name,
            merchantOrderId: merchantOrderId,
            reference: upgradeSubscriptionId ? `UPGRADE:${upgradeSubscriptionId}` : 'PAYG_RUNNING',
            paidAt: initialStatus === 'ACTIVE' ? new Date() : null,
            details: JSON.stringify({
              service: plan.service,
              planName: plan.name,
              description: plan.description,
              billingCycle: 'HOURLY',
              ...(upgradeSubscriptionId ? { upgradeFromId: upgradeSubscriptionId } : {}),
              ...(redeemedVoucher ? { voucherCode: redeemedVoucher.voucherCode, discountLabel: redeemedVoucher.discountLabel } : {}),
            }),
          }
        });

        // For upgrades: create a separate PAYG_RUNNING invoice so hourly billing can track charges
        if (upgradeSubscriptionId && initialStatus === 'ACTIVE') {
          const runningOrderId = generateOrderId('INV-PAYG');
          await tx.invoice.create({
            data: {
              invoiceNumber: runningOrderId,
              userId,
              subscriptionId: subscription.id,
              amount: 0,
              status: 'PAID',
              paymentMethod: paymentMethod.name,
              merchantOrderId: runningOrderId,
              type: 'SUBSCRIPTION',
              reference: 'PAYG_RUNNING',
              paidAt: new Date(),
              details: JSON.stringify({
                service: plan.service,
                planName: plan.name,
                description: plan.description,
                billingCycle: 'HOURLY',
              }),
            }
          });
        }
      });
    } catch (txError: any) {
      if (txError instanceof VoucherValidationError) {
        return NextResponse.json({ error: txError.message, code: txError.code }, { status: txError.status });
      }
      if (txError?.message === "USER_SUSPENDED") {
        return NextResponse.json({ error: "Your account is currently suspended." }, { status: 403 });
      }
      if (txError?.message?.startsWith("Insufficient account balance")) {
        return NextResponse.json({ error: txError.message }, { status: 400 });
      }
      if (txError.message === "INSUFFICIENT_BALANCE") {
        return NextResponse.json({ error: `A minimum balance of Rp ${requiredBalance.toLocaleString('id-ID')} is required.` }, { status: 400 });
      }
      if (txError.message === "SUB_ALREADY_UPGRADED") {
        return NextResponse.json({ error: "Subscription was already upgraded concurrently." }, { status: 409 });
      }

      throw txError;
    }

    if (plan.service === 'CDN' && !upgradeSubscriptionId && initialStatus === 'ACTIVE' && createdSubscriptionId) {
      const { ensureDefaultCdnBucket } = await import('@/lib/cdn-bucket');
      await ensureDefaultCdnBucket(userId, createdSubscriptionId).catch((err) =>
        console.error('Failed to provision default CDN bucket:', err)
      );
    }

    if (isBalancePayment && finalChargedTotal > 0) {
      // Balance payment = immediate activation, send success emails
      sendCustomerPaymentSuccessEmail({
        toEmail: userEmail,
        customerName: userName,
        type: 'SUBSCRIPTION',
        planName: plan.name,
        serviceName: plan.service,
        amount: finalChargedTotal,
        invoiceNumber: merchantOrderId,
        expiresAt,
      }).catch(e => console.error('Email error:', e));

      sendAdminNewOrderEmail({
        customerName: userName,
        customerEmail: userEmail,
        type: 'SUBSCRIPTION',
        planName: plan.name,
        serviceName: plan.service,
        amount: finalChargedTotal,
        paymentMethod: 'Account Balance',
        invoiceNumber: merchantOrderId,
      }).catch(e => console.error('Email error:', e));

      return NextResponse.json({ success: true, paymentUrl: null, subscriptionId: createdSubscriptionId });
    }

    if (finalChargedTotal <= 0) {
      return NextResponse.json({ success: true, paymentUrl: null, subscriptionId: createdSubscriptionId });
    }

    // If not balance payment, we throw error (which should never happen now)
    return NextResponse.json({ error: "Payment must use Account Balance." }, { status: 400 });
  } catch (error: any) {
    console.error("Checkout error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}
