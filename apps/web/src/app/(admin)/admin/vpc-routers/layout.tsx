import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'VPC Routers | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
