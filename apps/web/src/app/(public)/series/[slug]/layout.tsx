import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from "next";
import { prisma } from "@/lib/prisma";

function resolveOgImage(imageUrl: string | null | undefined): string {
  const trimmed = imageUrl?.trim();
  return trimmed ? trimmed : OG_IMAGE_PATH;
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug } = await params;

  try {
    const series = await prisma.series.findUnique({
      where: { slug },
      select: { title: true, description: true, image: true, level: true, tags: true },
    });

    if (!series) return { title: "Series Not Found" };

    const ogImage = resolveOgImage(series.image);
    const description = series.description.length > 160
      ? series.description.substring(0, 160) + "..."
      : series.description;

    const tagsList = series.tags ? ` • ${series.tags}` : "";
    const fullTitle = `${series.title} - ${series.level} Series`;

    return {
      title: fullTitle,
      description: description || `${series.level} learning series${tagsList}.`,
      openGraph: {
        title: fullTitle,
        description: description,
        images: [{ url: ogImage }],
      },
      twitter: {
        card: "summary_large_image",
        title: fullTitle,
        description: description,
        images: [ogImage],
      },
    };
  } catch {
    return { title: "Series" };
  }
}

export default function SeriesDetailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
