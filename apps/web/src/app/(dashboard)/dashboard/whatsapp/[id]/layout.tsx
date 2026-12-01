import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Manage WhatsApp OTP Gateway",
  description: "Pair WhatsApp devices, customize OTP banners, generate API keys, and monitor delivery logs.",
};

export default function WhatsAppDetailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
