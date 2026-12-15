import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Register | Masdika',
  description: 'Create a free Masdika Cloud account to deploy Cloud VPS, Managed Databases, Managed Apps, Object Storage, and AI Gateway with Pay-As-You-Go billing.',
  openGraph: {
    title: 'Register | Masdika',
    description: 'Create a free Masdika Cloud account to deploy Cloud VPS, Managed Databases, Managed Apps, Object Storage, and AI Gateway with Pay-As-You-Go billing.',
    images: [OG_IMAGE_PATH],
  }
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
