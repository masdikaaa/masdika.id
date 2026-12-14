import { Metadata } from "next";
import { OG_IMAGE_PATH } from "@/lib/og-image";
import { getDynamicNatVpsPlans } from "@/lib/nat-vps-plans-server";
import NatVpsClient from "./NatVpsClient";

export const revalidate = 60;

export const metadata: Metadata = {
  title: {
    absolute: "Nat Vps - Lightweight Container Hosting & Instant Port Forwarding",
  },
  description:
    "Deploy lightweight Linux container NAT VPS with dedicated SSH access, 20 TCP/UDP port forwards, automated Let's Encrypt HTTPS domains, and live Web Terminal.",
  keywords: [
    "NAT VPS",
    "NAT VPS Indonesia",
    "VPS Murah",
    "Container VPS",
    "Kubernetes NAT VPS",
    "Port Forwarding VPS",
    "Masdika NAT VPS",
  ],
  alternates: {
    canonical: "https://www.masdika.id/nat-vps",
  },
  openGraph: {
    title: "Nat Vps - Lightweight Container Hosting & Instant Port Forwarding",
    description:
      "Deploy lightweight Linux container NAT VPS with dedicated SSH access, 20 TCP/UDP port forwards, and automated Let's Encrypt HTTPS domains.",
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
    title: "Nat Vps - Lightweight Container Hosting & Instant Port Forwarding",
    description:
      "Deploy lightweight Linux container NAT VPS with dedicated SSH access, 20 TCP/UDP port forwards, and automated Let's Encrypt HTTPS domains.",
    images: [OG_IMAGE_PATH],
  },
};

export default async function PublicNatVpsPage() {
  const plans = await getDynamicNatVpsPlans();
  const prices = plans.map((p) => p.monthlyPrice).filter((p) => p > 0);
  const lowPrice = prices.length > 0 ? String(Math.min(...prices)) : "10000";
  const highPrice = prices.length > 0 ? String(Math.max(...prices)) : "420000";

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
          lowPrice,
          highPrice,
          offerCount: plans.length,
          availability: "https://schema.org/InStock",
        },
      },
      {
        "@type": "FAQPage",
        "@id": "https://www.masdika.id/nat-vps#faq",
        mainEntity: [
          {
            "@type": "Question",
            name: "What is the difference between NAT VPS and Cloud VPS?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "NAT VPS runs as an isolated Linux container sharing a public NAT IPv4 gateway via dedicated NodePorts starting at Rp 10.000/month, while Cloud VPS uses KVM virtualization with a dedicated IPv4 address.",
            },
          },
          {
            "@type": "Question",
            name: "How many ports can I forward on a NAT VPS?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Every NAT VPS instance includes 1 dedicated SSH NodePort plus up to 20 extra TCP/UDP port forwards (range 30000-32767).",
            },
          },
          {
            "@type": "Question",
            name: "Can I host websites on standard HTTPS (port 443)?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yes. Point your domain A record to your assigned NAT IP and attach it in Domains & Web Routes for automatic Let's Encrypt HTTPS on port 443.",
            },
          },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(natVpsJsonLd) }}
      />
      <NatVpsClient plans={plans} />
    </>
  );
}
