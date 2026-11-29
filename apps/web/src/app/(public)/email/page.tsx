import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from "next";
import EmailPublicClient from "./EmailPublicClient";
import { OFFICIAL_EMAIL_SERVICE_PLANS } from "@/lib/email-service-plans";

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    absolute: "Email & SMTP Relay - High-Deliverability Cloud Mail Hosting",
  },
  description: "Enterprise transactional SMTP relay and multi-domain email hosting. Featuring 2048-bit DKIM selector rotation, 1-click DMARC wizard, autoresponders, built-in Webmail, and transparent Rupiah Pay-As-You-Go pricing.",
  keywords: [
    "Email Hosting",
    "SMTP Relay",
    "Transactional Email",
    "DKIM Rotation",
    "DMARC Wizard",
    "Custom Domain Email",
    "Webmail Indonesia",
    "Pay As You Go Email",
    "High Deliverability SMTP",
    "Masdika Email Cloud",
    "SMTP Relay Indonesia"
  ],
  alternates: {
    canonical: "https://www.masdika.id/email",
  },
  openGraph: {
    title: "Email & SMTP Relay - High-Deliverability Cloud Mail Hosting",
    description: "Enterprise transactional SMTP relay and multi-domain email hosting. Featuring 2048-bit DKIM selector rotation, 1-click DMARC wizard, autoresponders, built-in Webmail, and transparent Rupiah Pay-As-You-Go pricing.",
    url: "https://www.masdika.id/email",
    siteName: "Masdika",
    images: [
      {
        url: OG_IMAGE_PATH,
        width: 1200,
        height: 630,
        alt: "Masdika Email & SMTP Relay - High-Deliverability Cloud Mail Hosting",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Email & SMTP Relay - High-Deliverability Cloud Mail Hosting",
    description: "Enterprise transactional SMTP relay and multi-domain email hosting. Featuring 2048-bit DKIM selector rotation, 1-click DMARC wizard, autoresponders, built-in Webmail, and transparent Rupiah Pay-As-You-Go pricing.",
    images: [OG_IMAGE_PATH],
  },
};

export default function EmailLandingPage() {
  const emailJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        "@id": "https://www.masdika.id/email#product",
        "name": "Email & SMTP Relay - Masdika Cloud",
        "sku": "MASDIKA-EMAIL-01",
        "mpn": "EMAIL-SMTP-RELAY",
        "description": "High-deliverability transactional email relay and custom-domain webmail hosting with 2048-bit DKIM selector rotation, automated DMARC wizard, and Rupiah Pay-As-You-Go billing.",
        "category": "Cloud Computing > Email & Communication",
        "image": "https://www.masdika.id/images/mascots/email-smtp.webp",
        "brand": {
          "@type": "Brand",
          "name": "Masdika"
        },
        "offers": {
          "@type": "AggregateOffer",
          "priceCurrency": "IDR",
          "lowPrice": "11",
          "highPrice": "195000",
          "priceValidUntil": "2027-12-31",
          "availability": "https://schema.org/InStock",
          "offerCount": OFFICIAL_EMAIL_SERVICE_PLANS.length
        },
        "aggregateRating": {
          "@type": "AggregateRating",
          "ratingValue": "4.97",
          "reviewCount": "118",
          "bestRating": "5",
          "worstRating": "1"
        }
      },
      {
        "@type": "FAQPage",
        "@id": "https://www.masdika.id/email#faq",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Can I connect my own custom domains?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Yes! You can link your custom domains and verify SPF, 2048-bit DKIM, and DMARC in seconds. In addition, every email service comes with an instantly provisioned shared masdikacloud.my.id domain with zero DNS setup required."
            }
          },
          {
            "@type": "Question",
            "name": "How does DKIM selector rotation work?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "With zero downtime, Masdika generates fresh 2048-bit RSA keypairs under a new selector while keeping previous signatures valid during DNS propagation, preventing spoofing and ensuring uninterrupted deliverability."
            }
          },
          {
            "@type": "Question",
            "name": "What ports are supported for SMTP sending?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "We support Port 587 (Submission with STARTTLS) and Port 465 (SMTPS with SSL/TLS). Plain unencrypted Port 25 is restricted to ensure anti-abuse and anti-spam standards."
            }
          }
        ]
      }
    ]
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(emailJsonLd) }}
      />
      <EmailPublicClient plans={OFFICIAL_EMAIL_SERVICE_PLANS} />
    </>
  );
}
