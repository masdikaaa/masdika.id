import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Nat Vps | Admin Panel',
  description: 'Monitor Nat Vps cluster instances, live CPU/RAM usage, and abuse auto-suspend status.',
};

export default function AdminNatVpsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
