import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JarvisHeader } from "@/components/JarvisHeader";
import { RoastScorecard } from "@/components/RoastScorecard";
import { getRoastBySlug } from "@/lib/storage";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const roast = await getRoastBySlug(slug, false);
  if (!roast) {
    return { title: "Roast Not Found" };
  }

  const title = `${roast.domain} scored ${roast.overallScore}/100 (Grade ${roast.grade})`;
  const description = `${roast.oneLineVerdict} — Audited by RIAS (Roast It & Ship).`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function RoastDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const roast = await getRoastBySlug(slug, true);

  if (!roast) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-jarvis-hud">
      <JarvisHeader showBackButton />
      <main className="pt-16">
        <RoastScorecard roast={roast} />
      </main>
    </div>
  );
}
