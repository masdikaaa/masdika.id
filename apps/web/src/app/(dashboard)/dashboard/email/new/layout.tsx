import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Deploy Email & SMTP Relay - Masdika Cloud",
  description: "Deploy high-deliverability Email & SMTP Relay service with dedicated DKIM, SPF, SpamAssassin filtering, and Webmail on Masdika Cloud.",
};

export default function NewEmailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
