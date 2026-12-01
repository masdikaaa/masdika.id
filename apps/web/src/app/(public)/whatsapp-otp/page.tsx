import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from "next";
import WhatsAppOtpPublicClient from "./WhatsAppOtpPublicClient";
import { WA_GATEWAY_PLANS } from "@/lib/wa-plans";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: "WhatsApp OTP Gateway - Multi-Session API & Branded OTP Studio",
  },
  description:
    "Send branded WhatsApp OTP codes, invoices, and real-time notifications from your own numbers. Multi-device QR & Pairing Code sessions, anti-ban typing simulation, number checker, HMAC webhooks, and Rupiah Pay-As-You-Go billing.",
  keywords: [
    "WhatsApp OTP Gateway",
    "WhatsApp API Indonesia",
    "WhatsApp OTP Murah",
    "Branded WhatsApp OTP",
    "Multi Session WhatsApp Gateway",
    "WhatsApp Webhook HMAC",
    "Pay As You Go WhatsApp API",
    "Masdika WhatsApp OTP",
  ],
  alternates: {
    canonical: "https://www.masdika.id/whatsapp-otp",
  },
  openGraph: {
    title: "WhatsApp OTP Gateway - Multi-Session API & Branded OTP Studio",
    description:
      "Send branded WhatsApp OTP codes, invoices, and notifications from your own numbers with anti-ban jitter, HMAC webhooks, and Rupiah Pay-As-You-Go pricing.",
    url: "https://www.masdika.id/whatsapp-otp",
    siteName: "Masdika",
    images: [
      {
        url: OG_IMAGE_PATH,
        width: 1200,
        height: 630,
        alt: "Masdika WhatsApp OTP Gateway - Multi-Session API & Branded OTP Studio",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "WhatsApp OTP Gateway - Multi-Session API & Branded OTP Studio",
    description:
      "Multi-session WhatsApp OTP gateway with branded banners, typing presence simulation, number verification, and transparent Rupiah Pay-As-You-Go billing.",
    images: [OG_IMAGE_PATH],
  },
};

export default function WhatsAppOtpLandingPage() {
  const waJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        "@id": "https://www.masdika.id/whatsapp-otp#product",
        name: "WhatsApp OTP Gateway - Masdika Cloud",
        sku: "MASDIKA-WA-OTP-01",
        mpn: "WA-OTP-GATEWAY",
        description:
          "Multi-session WhatsApp OTP and transactional notification gateway with branded OTP cards, anti-ban jitter queue, batch number checker, and HMAC-SHA256 webhooks.",
        category: "Cloud Computing > Messaging & OTP",
        image: "https://www.masdika.id/images/mascots/whatsapp-otp.webp",
        brand: {
          "@type": "Brand",
          name: "Masdika",
        },
        offers: {
          "@type": "AggregateOffer",
          priceCurrency: "IDR",
          lowPrice: "7",
          highPrice: "120000",
          priceValidUntil: "2027-12-31",
          availability: "https://schema.org/InStock",
          offerCount: WA_GATEWAY_PLANS.length,
        },
      },
      {
        "@type": "FAQPage",
        "@id": "https://www.masdika.id/whatsapp-otp#faq",
        mainEntity: [
          {
            "@type": "Question",
            name: "Do I need Meta Business Verification to use WhatsApp OTP Gateway?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "No! You can pair your own WhatsApp or WhatsApp Business number in seconds via QR Code or 8-digit Pairing Code with zero Meta template approval delays.",
            },
          },
          {
            "@type": "Question",
            name: "How does the Anti-Ban protection work?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Every gateway enforces randomized queue jitter, optional typing presence simulation before sending, daily quota pacing, and batch number pre-verification to minimize spam risk.",
            },
          },
          {
            "@type": "Question",
            name: "How does Pay-As-You-Go billing work?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Starting at Rp 7/hour (Rp 5.000/month), Pay-As-You-Go deducts hourly from your account balance with zero lock-in contracts and full message logs.",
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
        dangerouslySetInnerHTML={{ __html: JSON.stringify(waJsonLd) }}
      />
      <WhatsAppOtpPublicClient plans={WA_GATEWAY_PLANS} />
    </>
  );
}
