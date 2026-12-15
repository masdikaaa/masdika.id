import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { prisma } from '@/lib/prisma';
import { decryptDeterministic, encryptDeterministic } from '@/lib/encryption';
import { createSessionToken } from '@/lib/session';
import { getClientIp } from '@/lib/get-ip';
import { isIpBlocked } from '@/lib/ip-check';
import { checkRateLimit } from '@/lib/rate-limit';
import { parseUserAgent } from '@/lib/device';
import { notifyUserPresencePing } from '@/lib/presence-emitter';
import {
  ensurePasskeyTable,
  getWebAuthnRpConfig,
  signWebAuthnChallenge,
  verifyWebAuthnChallenge,
} from '@/lib/webauthn';

const AUTH_COOKIE_NAME = 'masdika_webauthn_auth';

export async function POST(req: NextRequest) {
  await ensurePasskeyTable();
  const ip = getClientIp(req);

  if (!(await checkRateLimit('PASSKEY_LOGIN', ip, 20, 900))) {
    return NextResponse.json(
      { error: 'Too many biometric login attempts. Please try again later.' },
      { status: 429 }
    );
  }

  if (await isIpBlocked(ip)) {
    return NextResponse.json(
      { error: 'Your IP address is blocked due to suspicious activity.' },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const action = body?.action === 'verify' ? 'verify' : 'options';

  if (action === 'options') {
    try {
      const { rpID } = getWebAuthnRpConfig(req);
      let allowCredentials: Array<{ id: string; transports?: any[] }> | undefined;

      if (typeof body?.email === 'string' && body.email.trim()) {
        const normalizedEmail = body.email.trim().toLowerCase();
        const encryptedEmail = encryptDeterministic(normalizedEmail);
        const user = await prisma.user.findFirst({
          where: {
            OR: [{ email: normalizedEmail }, { email: encryptedEmail }],
          },
          select: {
            passkeys: { select: { credentialId: true, transports: true } },
          },
        });
        if (user && user.passkeys.length > 0) {
          allowCredentials = user.passkeys.map((pk) => ({
            id: pk.credentialId,
            transports: pk.transports as any,
          }));
        }
      }

      const options = await generateAuthenticationOptions({
        rpID,
        userVerification: 'required',
        ...(allowCredentials ? { allowCredentials } : {}),
      });

      const signedChallenge = signWebAuthnChallenge({ challenge: options.challenge });
      const res = NextResponse.json({ success: true, options });
      res.cookies.set(AUTH_COOKIE_NAME, signedChallenge, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 300,
      });
      return res;
    } catch (err: any) {
      console.error('Passkey auth options error:', err);
      return NextResponse.json(
        { error: err?.message || 'Failed to initialize biometric login' },
        { status: 500 }
      );
    }
  }

  // action === 'verify'
  try {
    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(AUTH_COOKIE_NAME)?.value;
    const challengeData = verifyWebAuthnChallenge(rawCookie);

    if (!challengeData) {
      return NextResponse.json(
        { error: 'Biometric login session expired. Please try again.' },
        { status: 400 }
      );
    }

    // Enforce single-use challenge to prevent replay attacks even when counter is 0
    const isFreshChallenge = await checkRateLimit('WEBAUTHN_AUTH_ONCE', challengeData.challenge, 1, 310);
    if (!isFreshChallenge) {
      return NextResponse.json(
        { error: 'Biometric challenge already used. Please try again.' },
        { status: 400 }
      );
    }

    const assertion = body?.response;
    if (!assertion?.id) {
      return NextResponse.json({ error: 'Invalid biometric credential payload' }, { status: 400 });
    }

    const passkey = await prisma.passkey.findUnique({
      where: { credentialId: String(assertion.id) },
      include: { user: true },
    });

    if (!passkey || !passkey.user) {
      return NextResponse.json(
        { error: 'No registered account found for this biometric passkey.' },
        { status: 401 }
      );
    }

    if (passkey.user.isSuspended) {
      return NextResponse.json(
        { error: passkey.user.suspendReason || 'Your account has been blocked.' },
        { status: 403 }
      );
    }

    const { allowedRpIDs, allowedOrigins } = getWebAuthnRpConfig(req);
    const verification = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge: challengeData.challenge,
      expectedOrigin: allowedOrigins,
      expectedRPID: allowedRpIDs,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: Buffer.from(passkey.publicKey, 'base64url'),
        counter: passkey.counter,
        transports: passkey.transports as any,
      },
    });

    if (!verification.verified) {
      return NextResponse.json({ error: 'Biometric authentication failed' }, { status: 401 });
    }

    const now = new Date();
    await prisma.passkey.update({
      where: { id: passkey.id },
      data: {
        counter: verification.authenticationInfo.newCounter,
        lastUsedAt: now,
      },
    });

    const user = passkey.user;
    const rememberMe = Boolean(body?.rememberMe);
    const { token, maxAge, sessionId } = createSessionToken(user.id, user.role, rememberMe);

    const userAgent = req.headers.get('user-agent') || '';
    const deviceInfo = parseUserAgent(userAgent);
    const existingLog = await prisma.loginLog.findFirst({
      where: { userId: user.id, ipAddress: ip, success: true },
      orderBy: { createdAt: 'desc' },
    });
    if (existingLog) {
      await prisma.loginLog.update({
        where: { id: existingLog.id },
        data: {
          sessionId,
          emailAttempt: user.email,
          device: deviceInfo.device,
          browser: deviceInfo.browser,
          os: deviceInfo.os,
          userAgent,
          isBanned: false,
          isRevoked: false,
          createdAt: now,
        },
      });
    } else {
      await prisma.loginLog.create({
        data: {
          userId: user.id,
          sessionId,
          ipAddress: ip,
          emailAttempt: user.email,
          device: deviceInfo.device,
          browser: deviceInfo.browser,
          os: deviceInfo.os,
          userAgent,
          success: true,
          isBanned: false,
          isRevoked: false,
        },
      });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastActive: now },
    }).catch(() => {});

    notifyUserPresencePing({
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      role: user.role,
      lastActive: now,
    });

    const res = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: decryptDeterministic(user.email) || user.email,
        name: decryptDeterministic(user.name) || user.name,
        role: user.role,
      },
    });
    res.cookies.delete(AUTH_COOKIE_NAME);
    res.cookies.set('admin_session', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge,
    });
    return res;
  } catch (err: any) {
    console.error('Passkey auth verify error:', err);
    return NextResponse.json(
      { error: err?.message || 'Biometric login failed' },
      { status: 500 }
    );
  }
}
