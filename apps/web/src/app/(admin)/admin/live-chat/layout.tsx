import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Live Chat | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
