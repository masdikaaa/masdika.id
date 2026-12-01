import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Vouchers & Promos | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
