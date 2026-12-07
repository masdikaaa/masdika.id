import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Nat Vps',
  description: 'Manage your lightweight Kubernetes NAT VPS containers, port forwarding, and custom HTTPS domains.',
  openGraph: {
    title: 'Nat Vps',
    description: 'Manage your lightweight Kubernetes NAT VPS containers, port forwarding, and custom HTTPS domains.',
    url: 'https://www.masdika.id/dashboard/nat-vps',
  },
};

export default function NatVpsIndexLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
