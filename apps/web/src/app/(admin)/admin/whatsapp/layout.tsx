import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Admin — WhatsApp OTP Monitor",
  description: "Monitor WhatsApp OTP gateways, paired devices, daily quotas, and abuse telemetry.",
};

export default function AdminWhatsAppLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
