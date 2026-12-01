import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'File CDN & Buckets | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
