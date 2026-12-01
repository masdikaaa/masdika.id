import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Announcements | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
