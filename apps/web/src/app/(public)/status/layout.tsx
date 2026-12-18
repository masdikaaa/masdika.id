import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Service Status - Real-Time Infrastructure & Uptime",
  description:
    "Live operational health, 90-day uptime history, and automated telemetry for Masdika main website, client portal, cloud compute, storage, and edge networks.",
  openGraph: {
    images: [OG_IMAGE_PATH],
  },
};

export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
