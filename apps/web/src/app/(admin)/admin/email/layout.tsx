import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Email & SMTP Monitor | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
