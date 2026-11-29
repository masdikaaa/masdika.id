import { OG_IMAGE_PATH } from "@/lib/og-image";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";

type Props = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const auth = await requireAuth();

  let serviceName = "Email & SMTP Relay";

  try {
    const parsedId = parseInt(id, 10);
    if (!auth.error && auth.userId && !Number.isNaN(parsedId) && parsedId > 0) {
      const emailSvc = await prisma.emailService.findFirst({
        where: { id: parsedId, userId: auth.userId },
        select: { name: true, planName: true },
      });
      if (emailSvc?.name) {
        serviceName = emailSvc.name;
      }
    }
  } catch (error) {
    console.error("Error generating metadata for Email Service:", error);
  }

  const title = `${serviceName} - Email & SMTP Relay`;
  const description = `Manage your Email & SMTP Relay service: ${serviceName}. Configure custom domains, mailboxes, DKIM, SPF, delivery telemetry, and Webmail on Masdika Cloud.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: OG_IMAGE_PATH, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE_PATH],
    },
  };
}

export default function EmailDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
