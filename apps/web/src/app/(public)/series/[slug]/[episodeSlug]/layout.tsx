import { OG_IMAGE_PATH } from "@/lib/og-image";
import { Metadata } from "next";
import { prisma } from "@/lib/prisma";

function resolveOgImage(imageUrl: string | null | undefined): string {
  const trimmed = imageUrl?.trim();
  return trimmed ? trimmed : OG_IMAGE_PATH;
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string; episodeSlug: string }> }
): Promise<Metadata> {
  const { slug, episodeSlug } = await params;

  try {
    const series = await prisma.series.findUnique({
      where: { slug },
      select: { id: true, title: true },
    });

    if (!series) return { title: "Episode Not Found" };

    const episode = await prisma.episode.findFirst({
      where: { seriesId: series.id, slug: episodeSlug },
      select: { title: true, excerpt: true, image: true, order: true },
    });

    if (!episode) return { title: "Episode Not Found" };

    // Use episode image first, fallback to series image, fallback to og-image.webp
    const seriesFull = await prisma.series.findUnique({
      where: { slug },
      select: { image: true },
    });

    const rawImage = episode.image || seriesFull?.image || null;
    const ogImage = resolveOgImage(rawImage);

    const epTitle = `${episode.title} - ${series.title}`;
    const description = episode.excerpt
      ? episode.excerpt.length > 160
        ? episode.excerpt.substring(0, 160) + "..."
        : episode.excerpt
      : `Episode ${episode.order + 1} of the ${series.title} series.`;

    return {
      title: epTitle,
      description,
      openGraph: {
        title: epTitle,
        description,
        images: [{ url: ogImage }],
      },
      twitter: {
        card: "summary_large_image",
        title: epTitle,
        description,
        images: [ogImage],
      },
    };
  } catch {
    return { title: "Episode" };
  }
}

export default function EpisodeLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
