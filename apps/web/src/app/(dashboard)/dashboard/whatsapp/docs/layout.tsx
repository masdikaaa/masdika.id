import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "WhatsApp OTP API Documentation",
  description: "REST API documentation and Laravel, cURL, Node.js, PHP, Python, and Go integration examples for Masdika Cloud WhatsApp OTP Gateway.",
};

export default function WhatsAppDocsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
