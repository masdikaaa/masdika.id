import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Dashboard',
  description: 'Manage your Cloud VPS, Managed Databases, Managed Apps, Object Storage, File CDN, AI Gateway API keys, and Pay-As-You-Go billing from one cloud console.',
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
