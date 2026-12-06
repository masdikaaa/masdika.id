import { Metadata } from "next";
import { OG_IMAGE_PATH } from "@/lib/og-image";
import NatVpsClient from "./NatVpsClient";

export const revalidate = 60;

export const metadata: Metadata = {
  title: {
    absolute: "NAT VPS - Affordable Container Hosting Starting at Rp 10.000/mo",
  },
  description:
    "Deploy Kubernetes-powered container NAT VPS starting at Rp 10.000/month with dedicated NodePort SSH, up to 20 TCP/UDP port forwards, auto Let's Encrypt HTTPS routes, and live Web Terminal.",
  keywords: [
    "NAT VPS",
    "NAT VPS Indonesia",
    "VPS Murah Rp 10.000",
    "Container VPS",
    "Kubernetes NAT VPS",
    "Port Forwarding VPS",
    "Masdika NAT VPS",
  ],
  alternates: {
    canonical: "https://www.masdika.id/nat-vps",
  },
  openGraph: {
    title: "NAT VPS - Affordable Container Hosting Starting at Rp 10.000/mo",
    description:
      "Deploy Kubernetes-powered container NAT VPS starting at Rp 10.000/month with dedicated NodePort SSH, up to 20 TCP/UDP port forwards, and auto HTTPS routes.",
    url: "https://www.masdika.id/nat-vps",
    siteName: "Masdika",
    images: [
      {
        url: OG_IMAGE_PATH,
        width: 1200,
        height: 630,
        alt: "Masdika NAT VPS Container Hosting",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "NAT VPS - Affordable Container Hosting Starting at Rp 10.000/mo",
    description:
      "Deploy Kubernetes-powered container NAT VPS starting at Rp 10.000/month with dedicated NodePort SSH, up to 20 TCP/UDP port forwards, and auto HTTPS routes.",
    images: [OG_IMAGE_PATH],
  },
};

export default function PublicNatVpsPage() {
  const natVpsJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        "@id": "https://www.masdika.id/nat-vps#product",
        name: "NAT VPS - Container-Based Compute",
        sku: "MASDIKA-NAT-VPS-ID",
        description:
          "Affordable Kubernetes container NAT VPS starting at Rp 10.000/month with dedicated NodePort SSH, up to 20 TCP/UDP port forwards, and automatic Let's Encrypt HTTPS web routes.",
        category: "Cloud Computing > NAT Virtual Private Server",
        image: `https://www.masdika.id${OG_IMAGE_PATH}`,
        brand: {
          "@type": "Brand",
          name: "Masdika",
        },
        offers: {
          "@type": "AggregateOffer",
          priceCurrency: "IDR",
          lowPrice: "10000",
          highPrice: "420000",
          availability: "https://schema.org/InStock",
        },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(natVpsJsonLd) }}
      />
      <NatVpsClient />
    </>
  );
}
