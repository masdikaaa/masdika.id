import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Email & SMTP Relay",
  description: "Manage your high-deliverability Email & SMTP Relay services, mailboxes, and domains on Masdika Cloud.",
  openGraph: {
    title: "Email & SMTP Relay",
    description: "Manage your high-deliverability Email & SMTP Relay services, mailboxes, and domains on Masdika Cloud.",
    url: "https://www.masdika.id/dashboard/email",
  },
};

export default function EmailIndexLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
