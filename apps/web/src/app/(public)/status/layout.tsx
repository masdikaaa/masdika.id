import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Service Status - Real-Time Infrastructure & Uptime",
  description:
    "Live operational health, 90-day uptime history, and automated telemetry for Masdika main website, client portal, cloud compute, storage, and edge networks.",
  openGraph: {
    title: "Service Status - Masdika Cloud Infrastructure",
    description:
      "Live operational health, 90-day uptime history, and automated telemetry for Masdika main website, client portal, cloud compute, storage, and edge networks.",
    images: [OG_IMAGE_PATH],
  },
  twitter: {
    card: "summary_large_image",
    title: "Service Status - Masdika Cloud Infrastructure",
    description:
      "Live operational health, 90-day uptime history, and automated telemetry across all Masdika services.",
    images: [OG_IMAGE_PATH],
  },
};

export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
