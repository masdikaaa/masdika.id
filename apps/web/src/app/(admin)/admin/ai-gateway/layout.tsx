import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'AI Gateway | Admin Panel',
  description: 'Manage upstream routing, profit markup, chat & image models, and customer AI balances.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
