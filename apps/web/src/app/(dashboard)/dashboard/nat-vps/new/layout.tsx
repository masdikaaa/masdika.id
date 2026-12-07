import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Deploy Container - Nat Vps',
  description: 'Provision a new lightweight Linux container NAT VPS with SSH NodePort and Traefik HTTPS routing.',
  openGraph: {
    title: 'Deploy Container - Nat Vps',
    description: 'Provision a new lightweight Linux container NAT VPS with SSH NodePort and Traefik HTTPS routing.',
    url: 'https://www.masdika.id/dashboard/nat-vps/new',
  },
};

export default function NewNatVpsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
