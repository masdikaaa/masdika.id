import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'DNS Management | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
