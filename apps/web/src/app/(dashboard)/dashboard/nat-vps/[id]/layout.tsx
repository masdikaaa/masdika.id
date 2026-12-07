import type { Metadata } from 'next';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-middleware';

type Props = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const auth = await requireAuth();

  let vpsName = 'Manage Instance';

  try {
    const parsedId = parseInt(id, 10);
    if (!auth.error && auth.userId && !Number.isNaN(parsedId) && parsedId > 0) {
      const vps = await prisma.natVpsService.findFirst({
        where: auth.user?.role === 'ADMIN' ? { id: parsedId } : { id: parsedId, userId: auth.userId },
        select: { name: true },
      });
      if (vps?.name) {
        vpsName = vps.name;
      }
    }
  } catch {
    // Ignore DB errors during metadata generation
  }

  return {
    title: `${vpsName} - Nat Vps`,
    description: `Manage NAT VPS container ${vpsName}, SSH credentials, port forwarding, and custom HTTPS domains.`,
  };
}

export default function NatVpsDetailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
