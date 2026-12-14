import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSendMail = vi.hoisted(() => vi.fn().mockResolvedValue({ messageId: 'msg-1' }));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(() => ({
      sendMail: mockSendMail,
      verify: vi.fn().mockResolvedValue(true),
    })),
  },
}));

const mockPrisma = vi.hoisted(() => ({
  setting: { findUnique: vi.fn().mockResolvedValue(null) },
  emailLog: { create: vi.fn().mockResolvedValue({}) },
  clientActivityLog: { create: vi.fn().mockResolvedValue({}) },
  user: {
    findFirst: vi.fn().mockResolvedValue(null),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn().mockResolvedValue({}),
  },
  registrationOtp: {
    findUnique: vi.fn(),
    deleteMany: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  loginLog: { create: vi.fn().mockResolvedValue({}) },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/encryption', () => ({
  decryptDeterministic: vi.fn((v: string) => v),
  encryptDeterministic: vi.fn((v: string) => `enc:${v}`),
  hashPassword: vi.fn((v: string) => `hash:${v}`),
}));

import { sendCustomerWelcomeEmail } from '../email';

describe('Customer Welcome Email on Email & Google Registration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SMTP_HOST = 'smtp.masdika.local';
    process.env.NEXT_PUBLIC_APP_URL = 'https://masdika.id';
  });

  it('sends escaped welcome email for Google Sign-In registration', async () => {
    await sendCustomerWelcomeEmail({
      toEmail: 'customer@example.com',
      userName: '<script>Andika</script>',
      registrationMethod: 'GOOGLE',
    });

    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const mail = mockSendMail.mock.calls[0][0];
    expect(mail.to).toBe('customer@example.com');
    expect(mail.subject).toContain('Welcome to');
    expect(mail.html).toContain('Registration Successful');
    expect(mail.html).toContain('Google Sign-In');
    expect(mail.html).toContain('&lt;script&gt;Andika&lt;/script&gt;');
    expect(mail.html).toContain('https://masdika.id/dashboard');
  });

  it('sends verified welcome email for manual Email Registration', async () => {
    await sendCustomerWelcomeEmail({
      toEmail: 'budi@example.com',
      userName: 'Budi Santoso',
      registrationMethod: 'EMAIL',
    });

    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const mail = mockSendMail.mock.calls[0][0];
    expect(mail.to).toBe('budi@example.com');
    expect(mail.html).toContain('Email Registration (Verified)');
    expect(mail.html).toContain('Your email verification succeeded');
    expect(mail.html).toContain('Budi Santoso');
  });

  it('triggers welcome email cleanly inside verify-register after OTP completion and inside google callback only for new users', async () => {
    vi.resetModules();
    // Verify route files wire sendCustomerWelcomeEmail on both flows cleanly
    const mockSendWelcome = vi.fn().mockResolvedValue(undefined);
    vi.doMock('@/lib/email', () => ({
      sendCustomerWelcomeEmail: mockSendWelcome,
    }));
    vi.doMock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn().mockResolvedValue(true) }));
    vi.doMock('@/lib/get-ip', () => ({ getClientIp: vi.fn().mockReturnValue('1.2.3.4') }));
    vi.doMock('@/lib/ip-check', () => ({ isIpBlocked: vi.fn().mockResolvedValue(false) }));
    vi.doMock('@/lib/sync-elasticsearch', () => ({ syncCustomerToElastic: vi.fn().mockResolvedValue(undefined) }));
    vi.doMock('@/lib/presence-emitter', () => ({ notifyUserPresencePing: vi.fn() }));
    vi.doMock('@/lib/device', () => ({
      parseUserAgent: vi.fn().mockReturnValue({ device: 'Desktop', browser: 'Chrome', os: 'Windows' }),
    }));
    vi.doMock('@/lib/session', () => ({
      create2FAChallengeToken: vi.fn().mockReturnValue('2fa-tok'),
      createSessionToken: vi.fn().mockReturnValue({ token: 'sess-tok', maxAge: 3600, sessionId: 'sid-1' }),
    }));
    vi.doMock('next/headers', () => ({
      cookies: vi.fn().mockResolvedValue({
        get: vi.fn().mockReturnValue({ value: 'valid-state' }),
      }),
    }));

    // 1. Test POST /api/auth/verify-register
    mockPrisma.registrationOtp.findUnique.mockResolvedValueOnce({
      email: 'enc:newuser@example.com',
      name: 'New User',
      password: 'hash:pw',
      code: '123456',
      attempts: 0,
      referralCode: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mockPrisma.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        registrationOtp: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        user: { create: vi.fn().mockResolvedValue({ id: 55 }) },
      })
    );
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);

    const { POST: verifyPost } = await import('@/app/api/auth/verify-register/route');
    const verifyRes = await verifyPost(
      new Request('http://localhost/api/auth/verify-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'newuser@example.com', code: '123456' }),
      }) as any
    );
    expect(verifyRes.status).toBe(200);
    expect(mockSendWelcome).toHaveBeenCalledWith({
      toEmail: 'newuser@example.com',
      userName: 'New User',
      registrationMethod: 'EMAIL',
    });

    mockSendWelcome.mockClear();

    // 2. Test GET /api/auth/google/callback for brand-new user vs existing user
    process.env.GOOGLE_CLIENT_ID = 'cid';
    process.env.GOOGLE_CLIENT_SECRET = 'csec';
    const origFetch = global.fetch;
    global.fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'gtok' }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          email: 'googleuser@gmail.com',
          verified_email: true,
          name: 'Google Customer',
          picture: 'https://lh3.googleusercontent.com/a/avatar',
        }),
      } as any);

    mockPrisma.user.findUnique.mockResolvedValueOnce(null); // New Google user
    mockPrisma.user.create.mockResolvedValueOnce({
      id: 77,
      email: 'enc:googleuser@gmail.com',
      name: 'enc:Google Customer',
      image: null,
      role: 'USER',
      isSuspended: false,
      twoFactorEnabled: false,
    });

    const { GET: googleGet } = await import('@/app/api/auth/google/callback/route');
    const gRes1 = await googleGet(
      new Request('https://masdika.id/api/auth/google/callback?code=abc&state=valid-state')
    );
    expect(gRes1.status).toBe(307);
    expect(mockSendWelcome).toHaveBeenCalledTimes(1);
    expect(mockSendWelcome).toHaveBeenCalledWith({
      toEmail: 'googleuser@gmail.com',
      userName: 'Google Customer',
      registrationMethod: 'GOOGLE',
    });

    mockSendWelcome.mockClear();

    // Existing Google user signing in again -> should NOT re-send welcome email
    global.fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'gtok' }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          email: 'googleuser@gmail.com',
          verified_email: true,
          name: 'Google Customer',
        }),
      } as any);
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 77,
      email: 'enc:googleuser@gmail.com',
      name: 'enc:Google Customer',
      image: null,
      role: 'USER',
      isSuspended: false,
      twoFactorEnabled: false,
    });

    const gRes2 = await googleGet(
      new Request('https://masdika.id/api/auth/google/callback?code=def&state=valid-state')
    );
    expect(gRes2.status).toBe(307);
    expect(mockSendWelcome).not.toHaveBeenCalled();

    global.fetch = origFetch;
  });
});
