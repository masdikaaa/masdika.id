import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';
import { decryptDeterministic } from '@/lib/encryption';
import { parseUserAgent } from '@/lib/device';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  ensurePasskeyTable,
  getWebAuthnRpConfig,
  signWebAuthnChallenge,
  verifyWebAuthnChallenge,
} from '@/lib/webauthn';

const REG_COOKIE_NAME = 'masdika_webauthn_reg';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN', 'SUPER_ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const user = auth.user!;

  await ensurePasskeyTable();

  const passkeys = await prisma.passkey.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      deviceName: true,
      transports: true,
      lastUsedAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ success: true, data: passkeys });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN', 'SUPER_ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (auth.impersonatedBy) {
    return NextResponse.json({ error: 'Disabled during impersonation' }, { status: 403 });
  }
  const authUser = auth.user!;

  if (!(await checkRateLimit('PASSKEY_REGISTER', String(authUser.id), 15, 900))) {
    return NextResponse.json(
      { error: 'Too many biometric registration attempts. Please try again later.' },
      { status: 429 }
    );
  }

  await ensurePasskeyTable();

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: authUser.id },
      select: {
        id: true,
        email: true,
        name: true,
        passkeys: { select: { credentialId: true, transports: true } },
      },
    });
    if (!dbUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    if (dbUser.passkeys.length >= 10) {
      return NextResponse.json(
        { error: 'Maximum of 10 biometric passkeys per account reached.' },
        { status: 400 }
      );
    }

    const { rpID, rpName } = getWebAuthnRpConfig(req);
    const userEmail = decryptDeterministic(dbUser.email) || dbUser.email;
    const userName = decryptDeterministic(dbUser.name) || dbUser.name || userEmail;

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: userEmail,
      userDisplayName: userName,
      attestationType: 'none',
      excludeCredentials: dbUser.passkeys.map((pk) => ({
        id: pk.credentialId,
        transports: pk.transports as any,
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'required',
      },
    });

    const signedChallenge = signWebAuthnChallenge({
      challenge: options.challenge,
      userId: dbUser.id,
    });

    const res = NextResponse.json({ success: true, options });
    res.cookies.set(REG_COOKIE_NAME, signedChallenge, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 300,
    });
    return res;
  } catch (err: any) {
    console.error('Passkey registration options error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to generate biometric registration options' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN', 'SUPER_ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (auth.impersonatedBy) {
    return NextResponse.json({ error: 'Disabled during impersonation' }, { status: 403 });
  }
  const user = auth.user!;

  if (!(await checkRateLimit('PASSKEY_REGISTER_VERIFY', String(user.id), 15, 900))) {
    return NextResponse.json(
      { error: 'Too many biometric verification attempts. Please try again later.' },
      { status: 429 }
    );
  }

  try {
    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(REG_COOKIE_NAME)?.value;
    const challengeData = verifyWebAuthnChallenge(rawCookie);

    if (!challengeData || challengeData.userId !== user.id) {
      return NextResponse.json(
        { error: 'Biometric registration session expired. Please try again.' },
        { status: 400 }
      );
    }

    const isFreshChallenge = await checkRateLimit('WEBAUTHN_REG_ONCE', challengeData.challenge, 1, 310);
    if (!isFreshChallenge) {
      return NextResponse.json(
        { error: 'Biometric registration challenge already used. Please try again.' },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body?.response) {
      return NextResponse.json({ error: 'Missing WebAuthn credential response' }, { status: 400 });
    }

    const { allowedRpIDs, allowedOrigins } = getWebAuthnRpConfig(req);
    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challengeData.challenge,
      expectedOrigin: allowedOrigins,
      expectedRPID: allowedRpIDs,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json({ error: 'Biometric verification failed' }, { status: 400 });
    }

    const { credential } = verification.registrationInfo;
    const uaInfo = parseUserAgent(req.headers.get('user-agent') || '');
    const customName =
      typeof body.deviceName === 'string' && body.deviceName.trim()
        ? body.deviceName.trim().slice(0, 80)
        : `${uaInfo.os} (${uaInfo.browser})`;

    const created = await prisma.passkey.create({
      data: {
        userId: user.id,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        deviceName: customName,
        transports: Array.isArray(credential.transports) ? credential.transports : [],
      },
      select: {
        id: true,
        deviceName: true,
        transports: true,
        lastUsedAt: true,
        createdAt: true,
      },
    });

    const res = NextResponse.json({
      success: true,
      message: 'Biometric passkey registered successfully!',
      data: created,
    });
    res.cookies.delete(REG_COOKIE_NAME);
    return res;
  } catch (err: any) {
    console.error('Passkey registration verify error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to verify biometric passkey' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth({ allowedRoles: ['USER', 'ADMIN', 'SUPER_ADMIN'] });
  if (auth.error) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (auth.impersonatedBy) {
    return NextResponse.json({ error: 'Disabled during impersonation' }, { status: 403 });
  }
  const user = auth.user!;

  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ error: 'Passkey ID is required' }, { status: 400 });
  }

  const existing = await prisma.passkey.findFirst({
    where: { id, userId: user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Passkey not found' }, { status: 404 });
  }

  await prisma.passkey.delete({ where: { id: existing.id } });
  return NextResponse.json({ success: true, message: 'Biometric passkey removed.' });
}
