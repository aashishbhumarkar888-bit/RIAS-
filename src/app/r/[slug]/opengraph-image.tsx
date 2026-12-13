import { ImageResponse } from "next/og";
import { PERSONAS } from "@/lib/personas";
import { getRoastBySlug } from "@/lib/storage";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

interface OgProps {
  params: Promise<{ slug: string }>;
}

export default async function RoastOpenGraphImage({ params }: OgProps) {
  const { slug } = await params;
  const roast = await getRoastBySlug(slug, false);

  if (!roast) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#09090b",
            color: "#fafafa",
            fontSize: 48,
            fontWeight: 800,
          }}
        >
          RIAS — Roast It &amp; Ship
        </div>
      ),
      size
    );
  }

  const persona = PERSONAS[roast.persona];
  const scoreColor =
    roast.overallScore >= 80
      ? "#34d399"
      : roast.overallScore >= 60
      ? "#fbbf24"
      : "#f97316";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#09090b",
          backgroundImage:
            "radial-gradient(circle at 85% 15%, rgba(249, 115, 22, 0.22), transparent 45%), radial-gradient(circle at 15% 85%, rgba(16, 185, 129, 0.16), transparent 40%)",
          padding: "54px 64px",
          color: "#fafafa",
          fontFamily: "sans-serif",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                background: "linear-gradient(135deg, #f97316, #f59e0b)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#09090b",
                fontWeight: 900,
                fontSize: "24px",
              }}
            >
              R
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "26px", fontWeight: 900 }}>RIAS</span>
              <span style={{ fontSize: "14px", color: "#a1a1aa" }}>
                ROAST IT &amp; SHIP
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              borderRadius: "999px",
              border: "1px solid #27272a",
              backgroundColor: "#18181b",
              padding: "10px 20px",
              fontSize: "20px",
              color: "#e4e4e7",
            }}
          >
            <span>{persona.emoji}</span>
            <span>{persona.name}</span>
          </div>
        </div>

        {/* Center Content */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "44px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              gap: "18px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <span
                style={{
                  fontSize: "20px",
                  color: "#fbbf24",
                  border: "1px solid rgba(251, 191, 36, 0.35)",
                  backgroundColor: "rgba(251, 191, 36, 0.12)",
                  padding: "6px 14px",
                  borderRadius: "8px",
                  fontWeight: 700,
                }}
              >
                {roast.badgeTitle}
              </span>
            </div>

            <div
              style={{
                display: "flex",
                fontSize: "48px",
                fontWeight: 900,
                color: "#ffffff",
                letterSpacing: "-0.02em",
              }}
            >
              {roast.domain}
            </div>

            <div
              style={{
                display: "flex",
                fontSize: "30px",
                lineHeight: 1.32,
                color: "#d4d4d8",
              }}
            >
              {`"${roast.oneLineVerdict}"`}
            </div>
          </div>

          {/* Score Box */}
          <div
            style={{
              width: "250px",
              height: "250px",
              borderRadius: "32px",
              border: `3px solid ${scoreColor}`,
              backgroundColor: "rgba(24, 24, 27, 0.9)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <span
              style={{
                display: "flex",
                fontSize: "92px",
                fontWeight: 900,
                lineHeight: 1,
                color: scoreColor,
              }}
            >
              {String(roast.overallScore)}
            </span>
            <span
              style={{
                display: "flex",
                fontSize: "20px",
                color: "#a1a1aa",
                marginTop: "10px",
                fontWeight: 700,
              }}
            >
              {`GRADE ${roast.grade}`}
            </span>
          </div>
        </div>

        {/* Footer Subscores */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #27272a",
            paddingTop: "22px",
            fontSize: "20px",
            color: "#a1a1aa",
          }}
        >
          <div style={{ display: "flex", gap: "28px" }}>
            <span>{`Clarity: ${roast.subScores.clarity}`}</span>
            <span>{`Trust: ${roast.subScores.trust}`}</span>
            <span>{`Hierarchy: ${roast.subScores.hierarchy}`}</span>
            <span>{`CTA: ${roast.subScores.ctaPunch}`}</span>
          </div>
          <span style={{ color: "#f97316", fontWeight: 700 }}>
            Roast yours in 15s →
          </span>
        </div>
      </div>
    ),
    size
  );
}
