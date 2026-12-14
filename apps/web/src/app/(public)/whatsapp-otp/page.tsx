import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from "next";
import WhatsAppOtpPublicClient from "./WhatsAppOtpPublicClient";
import { getDynamicWaPlans } from "@/lib/wa-plans-server";

export const revalidate = 60;

export const metadata: Metadata = {
  title: {
    absolute: "WhatsApp OTP Gateway - Multi-Session API, Broadcast & AI Bot (RAG)",
  },
  description:
    "Send branded WhatsApp OTP codes, run GUI media & group broadcasts, and automate 24/7 replies with AI Chat Bot (RAG), multi-model fallback, and keyword rules from your own paired numbers.",
  keywords: [
    "WhatsApp OTP Gateway",
    "WhatsApp AI Bot RAG",
    "WhatsApp Broadcast API",
    "WhatsApp API Indonesia",
    "WhatsApp OTP Murah",
    "Branded WhatsApp OTP",
    "Multi Session WhatsApp Gateway",
    "WhatsApp Multi Model AI Bot",
    "WhatsApp Webhook HMAC",
    "Pay As You Go WhatsApp API",
    "Masdika WhatsApp OTP",
  ],
  alternates: {
    canonical: "https://www.masdika.id/whatsapp-otp",
  },
  openGraph: {
    title: "WhatsApp OTP Gateway - Multi-Session API, Broadcast & AI Bot (RAG)",
    description:
      "Send branded WhatsApp OTP codes, bulk media/group broadcasts, and AI auto-replies (RAG + multi-model fallback) with anti-ban jitter and Rupiah Pay-As-You-Go pricing.",
    url: "https://www.masdika.id/whatsapp-otp",
    siteName: "Masdika",
    images: [
      {
        url: OG_IMAGE_PATH,
        width: 1200,
        height: 630,
        alt: "Masdika WhatsApp OTP Gateway - Multi-Session API, Broadcast & AI Bot",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "WhatsApp OTP Gateway - Multi-Session API, Broadcast & AI Bot (RAG)",
    description:
      "Multi-session WhatsApp OTP, Broadcast & AI Chat Bot (RAG) gateway with branded banners, typing presence anti-ban jitter, and Rupiah Pay-As-You-Go billing.",
    images: [OG_IMAGE_PATH],
  },
};

export default async function WhatsAppOtpLandingPage() {
  const plans = await getDynamicWaPlans();
  const hourlyRates = plans.map((p) => p.hourlyRate).filter((v) => v > 0);
  const monthlyPrices = plans.map((p) => p.monthlyPrice).filter((v) => v > 0);
  const lowPrice = hourlyRates.length > 0 ? String(Math.min(...hourlyRates)) : "7";
  const highPrice = monthlyPrices.length > 0 ? String(Math.max(...monthlyPrices)) : "120000";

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
          "Multi-session WhatsApp OTP, bulk media/group broadcast, and AI Chat Bot (RAG + multi-model fallback) gateway with branded OTP cards, anti-ban jitter queue, batch number checker, and HMAC-SHA256 webhooks.",
        category: "Cloud Computing > Messaging & OTP",
        image: "https://www.masdika.id/images/mascots/whatsapp-otp.webp",
        brand: {
          "@type": "Brand",
          name: "Masdika",
        },
        offers: {
          "@type": "AggregateOffer",
          priceCurrency: "IDR",
          lowPrice,
          highPrice,
          priceValidUntil: "2027-12-31",
          availability: "https://schema.org/InStock",
          offerCount: plans.length,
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
            name: "Can I connect my own AI models (9Router, OpenAI, Gemini, Claude) and train RAG / Catalog data?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yes! Every gateway includes a Smart AI Customer Bot with comma-separated multi-model auto-fallback, RAG document/FAQ/catalog training (ISP WiFi CS, Online Shop with auto product photos, SaaS Helpdesk, or pure Contextual General AI), plus free Keyword Auto-Reply rules.",
            },
          },
          {
            "@type": "Question",
            name: "How does the Anti-Ban protection work for fast AI replies and broadcasts?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Every gateway enforces per-session serialized queue pacing with randomized jitter, optional typing presence simulation, inbound 1-on-1 chat isolation (ignoring groups and newsletters), daily quota limits, and batch number pre-verification.",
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
      <WhatsAppOtpPublicClient plans={plans} />
    </>
  );
}
