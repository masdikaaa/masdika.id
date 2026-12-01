import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "WhatsApp OTP Gateway",
  description: "Manage your multi-session WhatsApp OTP Gateway instances, paired devices, and delivery logs on Masdika Cloud.",
  openGraph: {
    title: "WhatsApp OTP Gateway",
    description: "Manage your multi-session WhatsApp OTP Gateway instances, paired devices, and delivery logs on Masdika Cloud.",
    url: "https://www.masdika.id/dashboard/whatsapp",
  },
};

export default function WhatsAppIndexLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
