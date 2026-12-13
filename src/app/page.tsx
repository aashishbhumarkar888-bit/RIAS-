import { AgentConsole } from "@/components/AgentConsole";
import { AutomationsPanel } from "@/components/AutomationsPanel";
import { ChroniclesDrawer } from "@/components/ChroniclesDrawer";
import { CodingStatsHub } from "@/components/CodingStatsHub";
import { JarvisCore } from "@/components/JarvisCore";
import { JarvisHeader } from "@/components/JarvisHeader";
import { RecentRoasts } from "@/components/RecentRoasts";
import { RiasComputerView } from "@/components/RiasComputerView";
import { RiasStageHero } from "@/components/RiasStageHero";
import { RoastForm } from "@/components/RoastForm";
import { listRecentRoasts } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const recentRoasts = await listRecentRoasts(6);

  return (
    <div className="min-h-screen bg-[#02040a]">
      {/* Header stays completely hidden on initial 100vh view; reveals on scroll */}
      <JarvisHeader revealOnScroll />

      {/* 100vh Pure Blank Void + Living Voice-First RIAS Core */}
      <RiasStageHero />

      {/* Inspectable Chronicles Memory, SOUL.md & Skills Drawer */}
      <ChroniclesDrawer />

      {/* Revealed Only Upon Scrolling */}
      <div id="command-deck" className="bg-jarvis-hud border-t border-white/10">
        <main className="mx-auto max-w-7xl px-4 sm:px-6 pt-24 pb-16 space-y-14">
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono tracking-widest text-zinc-400">
                  RIAS OS • RESPONSIVE INTELLIGENCE &amp; AUTONOMOUS SYSTEM
                </div>
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                  Command{" "}
                  <span style={{ color: "var(--jarvis-color)" }}>RIAS</span> —
                  Visual Computer, Voice, Coding &amp; Gmail
                </h1>
              </div>
              <div className="text-[11px] font-mono text-zinc-400">
                NERDCONF BENGALURU &apos;26
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-6">
                <JarvisCore compact />
              </div>
              <div className="lg:col-span-6">
                <AgentConsole />
              </div>
            </div>

            {/* Live ChatGPT Dots–Grade Chrome Computer Stream & Controls */}
            <RiasComputerView />
          </section>

          {/* Unified Multi-Platform Coding Stats + Browser Linker */}
          <CodingStatsHub />

          {/* 24/7 Proactive Daemon, Briefings & Tiered Autonomy Policy */}
          <AutomationsPanel />

          {/* Web Teardown / Roast It & Ship Scanner */}
          <section className="space-y-4 border-t border-white/10 pt-10 text-center">
            <div className="space-y-1">
              <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
                SUBSYSTEM // VIRAL LANDING PAGE TEARDOWN
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-white">
                Roast Any Live URL &amp; Ship Tailwind Fixes
              </h2>
            </div>
            <RoastForm />
          </section>

          <RecentRoasts roasts={recentRoasts} />
        </main>
      </div>
    </div>
  );
}
