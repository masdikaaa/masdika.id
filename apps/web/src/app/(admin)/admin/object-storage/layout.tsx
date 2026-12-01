import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Object Storage (S3) | Admin Panel',
};

export default function AdminSectionLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
