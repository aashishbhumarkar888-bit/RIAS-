import type { Metadata } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { GroqSetupModal } from "@/components/GroqSetupModal";
import { JarvisProvider } from "@/components/JarvisContext";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const baseUrl =
  process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: "RIAS — Responsive Intelligence & Autonomous System",
    template: "%s | RIAS",
  },
  description:
    "RIAS (Responsive Intelligence & Autonomous System) — Aashish Bhumarkar's voice-first AI command center with MongoDB memory, Visual Computer CDP, C++17 coding automation, and Gmail.",
  openGraph: {
    title: "RIAS — Responsive Intelligence & Autonomous System",
    description:
      "Voice-first autonomous AI command center with Visual Chrome Computer, C++17 coding automation, and Gmail.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "RIAS — Responsive Intelligence & Autonomous System",
    description:
      "Voice-first autonomous AI command center with Visual Chrome Computer, C++17 coding automation, and Gmail.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${jetbrainsMono.variable} dark`}
    >
      <body className="min-h-screen bg-[#03060f] text-zinc-50 antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        <JarvisProvider>
          {children}
          <GroqSetupModal />
        </JarvisProvider>
      </body>
    </html>
  );
}
