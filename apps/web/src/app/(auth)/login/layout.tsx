import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Login | Masdika',
  description: 'Sign in to your Masdika Cloud account to manage Cloud VPS, Managed Databases, Managed Apps, Object Storage, and AI Gateway.',
  openGraph: {
    title: 'Login | Masdika',
    description: 'Sign in to your Masdika Cloud account to manage Cloud VPS, Managed Databases, Managed Apps, Object Storage, and AI Gateway.',
    images: [OG_IMAGE_PATH],
  }
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
