import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Deploy WhatsApp OTP Gateway",
  description: "Deploy a multi-session WhatsApp OTP Gateway starting from Rp 5.000/month with instant QR & 8-digit pairing on Masdika Cloud.",
};

export default function NewWhatsAppLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
