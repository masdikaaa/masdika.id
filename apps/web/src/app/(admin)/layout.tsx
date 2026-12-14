import { OG_IMAGE_PATH } from "@/lib/og-image";
import type { Metadata } from 'next';
import { requireAuth } from '@/lib/auth-middleware';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import AdminLayoutClient from './AdminLayoutClient';
import { decryptDeterministic } from '@/lib/encryption';

export const metadata: Metadata = {
  title: 'Admin Panel',
  description: 'Masdika centralized admin dashboard for managing servers, billing, users, and cloud resources.',
  openGraph: {
    title: 'Admin Panel',
    description: 'Masdika centralized admin dashboard for managing servers, billing, users, and cloud resources.',
    images: [{ url: OG_IMAGE_PATH, width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Admin Panel',
    description: 'Masdika centralized admin dashboard for managing servers, billing, users, and cloud resources.',
    images: [OG_IMAGE_PATH],
  }
};

let cachedProfileImage: { value: string | null; expiresAt: number } | null = null;
const PROFILE_IMAGE_CACHE_TTL_MS = 15_000;

async function getCachedProfileImage(): Promise<string | null> {
  const now = Date.now();
  if (cachedProfileImage && cachedProfileImage.expiresAt > now) {
    return cachedProfileImage.value;
  }
  try {
    const profileImageSetting = await prisma.setting.findUnique({ where: { key: 'profileImage' } });
    const value = profileImageSetting?.value || null;
    cachedProfileImage = { value, expiresAt: now + PROFILE_IMAGE_CACHE_TTL_MS };
    return value;
  } catch {
    return cachedProfileImage?.value ?? null;
  }
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });

  if (auth.error || !auth.user) {
    if (auth.status === 403 && !auth.isSuspended) {
      redirect('/dashboard');
    }
    redirect('/login');
  }

  const user = auth.user;
  const profileImage = await getCachedProfileImage();

  return (
    <AdminLayoutClient 
      initialName={decryptDeterministic(user.name) || "Admin"}
      initialImage={profileImage}
    >
      {children}
    </AdminLayoutClient>
  );
}
