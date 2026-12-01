import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pay-As-You-Go Monitor | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
