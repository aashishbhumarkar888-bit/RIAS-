"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Database,
  KeyRound,
  Loader2,
  Mail,
  Mic,
  ShieldAlert,
  Square,
  UserCheck,
  Volume2,
  X,
} from "lucide-react";
import { isMaleVoiceName, selectBestFemaleVoice } from "@/lib/voice/sentence-tts";
import { useJarvis } from "./JarvisContext";

export function GroqSetupModal() {
  const {
    coreColor,
    groqModalOpen,
    setGroqModalOpen,
    groqSessionKey,
    setGroqSessionKey,
    providerSessionKeys,
    setProviderSessionKey,
    imapSession,
    setImapSession,
    hasServerGroqKey,
    hasServerImap,
    hasMongoDb,
    setHasMongoDb,
    creatorProfile,
    refreshCreatorProfile,
    speak,
  } = useJarvis();

  const [tab, setTab] = useState<
    "groq" | "mongo" | "creator" | "imap"
  >("groq");
  const [draftKey, setDraftKey] = useState(groqSessionKey);
  const [draftOpenAi, setDraftOpenAi] = useState(
    providerSessionKeys.openai || ""
  );
  const [draftGemini, setDraftGemini] = useState(
    providerSessionKeys.gemini || ""
  );
  const [draftZai, setDraftZai] = useState(providerSessionKeys.zai || "");
  const [poolSummary, setPoolSummary] = useState<{
    totalKeys: number;
    providers: { groq: number; gemini: number; openai: number; zai: number };
    lastRoutedModel: string | null;
  } | null>(null);
  const [mongoUri, setMongoUri] = useState("");
  const [imapHost, setImapHost] = useState(imapSession?.host || "imap.gmail.com");
  const [imapPort, setImapPort] = useState(String(imapSession?.port || 993));
  const [imapUser, setImapUser] = useState(imapSession?.user || "");
  const [imapPass, setImapPass] = useState(imapSession?.pass || "");

  const [creatorName, setCreatorName] = useState("Aashish Bhumarkar");
  const [greetingTemplate, setGreetingTemplate] = useState(
    "Welcome back, {name}. RIAS online and listening."
  );
  const [voiceName, setVoiceName] = useState("");
  const [pitch, setPitch] = useState(1.02);
  const [rate, setRate] = useState(1.03);
  const [availableVoices, setAvailableVoices] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [customVoiceSampleDataUrl, setCustomVoiceSampleDataUrl] = useState<
    string | undefined
  >(undefined);
  const mediaRecRef = useRef<MediaRecorder | null>(null);

  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    if (creatorProfile) {
      setCreatorName(creatorProfile.creatorName || "Aashish Bhumarkar");
      setGreetingTemplate(creatorProfile.greetingTemplate || "");
      setVoiceName(creatorProfile.voiceConfig?.voiceName || "");
      setPitch(creatorProfile.voiceConfig?.pitch ?? 1.02);
      setRate(creatorProfile.voiceConfig?.rate ?? 1.03);
      setCustomVoiceSampleDataUrl(
        creatorProfile.voiceConfig?.customVoiceSampleDataUrl
      );
    }
  }, [creatorProfile]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      const nonMaleNames = voices
        .filter((v) => !isMaleVoiceName(v.name))
        .map((v) => v.name);
      if (nonMaleNames.length) setAvailableVoices(nonMaleNames);
      if (!voiceName && voices.length) {
        const best = selectBestFemaleVoice(voices);
        if (best) setVoiceName(best.name);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", loadVoices);
    };
  }, [voiceName]);

  useEffect(() => {
    if (!groqModalOpen) return;
    fetch("/api/groq-status")
      .then((r) => r.json())
      .then((d: { providerPool?: typeof poolSummary }) => {
        if (d.providerPool) setPoolSummary(d.providerPool);
      })
      .catch(() => {});
  }, [groqModalOpen]);

  if (!groqModalOpen) return null;

  async function handleVerifyExtraProvider(
    provider: "openai" | "gemini" | "zai",
    rawKey: string
  ) {
    const trimmed = rawKey.trim();
    if (!trimmed) {
      setProviderSessionKey(provider, "");
      setStatusMsg({ ok: true, text: `${provider.toUpperCase()} session key cleared.` });
      return;
    }
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/groq-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: provider, apiKey: trimmed }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        detail?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || data.detail || "Key verification failed.");
      }
      setProviderSessionKey(provider, trimmed);
      setStatusMsg({
        ok: true,
        text: data.detail || `${provider.toUpperCase()} key verified & active!`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Verification failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleVerifyGroq(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = draftKey.trim();
    if (!trimmed) {
      setGroqSessionKey("");
      setStatusMsg({ ok: true, text: "Session key cleared." });
      return;
    }

    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/groq-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "groq", apiKey: trimmed }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        modelCount?: number;
        hasVision?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Key verification failed.");
      }

      setGroqSessionKey(trimmed);
      setStatusMsg({
        ok: true,
        text: `Connected! ${data.modelCount ?? 0} Groq models accessible.`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Could not verify Groq key.",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleTestMongo(e: React.FormEvent) {
    e.preventDefault();
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/groq-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "mongodb",
          mongoUri: mongoUri.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        dbName?: string;
        collections?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "MongoDB connection failed.");
      }
      setHasMongoDb(true);
      setStatusMsg({
        ok: true,
        text: `MongoDB connected (${data.dbName})! Collections: ${
          data.collections?.join(", ") || "initialized"
        }.`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "MongoDB check failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleSaveCreatorProfile(e: React.FormEvent) {
    e.preventDefault();
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creatorName,
          greetingTemplate,
          voiceConfig: {
            voiceName,
            pitch,
            rate,
            autoSpeak: true,
            customVoiceSampleDataUrl,
          },
        }),
      });
      if (!res.ok) throw new Error("Failed to save creator profile.");
      await refreshCreatorProfile();
      setStatusMsg({
        ok: true,
        text: `Creator "${creatorName}" & voice profile saved!`,
      });
      speak(greetingTemplate.replace(/\{name\}/gi, creatorName));
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Save failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  async function toggleRecordVoice() {
    if (recording) {
      mediaRecRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === "string") {
            setCustomVoiceSampleDataUrl(reader.result);
            setStatusMsg({
              ok: true,
              text: "Recorded custom creator voice greeting! Click Save Creator Profile to store it.",
            });
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setStatusMsg({
        ok: false,
        text: "Microphone permission denied or unavailable.",
      });
    }
  }

  async function handleVerifyImap(e: React.FormEvent) {
    e.preventDefault();
    if (!imapUser.trim() || !imapPass.trim()) {
      setImapSession(null);
      setStatusMsg({ ok: true, text: "Session IMAP credentials cleared." });
      return;
    }

    setTesting(true);
    setStatusMsg(null);
    try {
      const cfg = {
        host: imapHost.trim() || "imap.gmail.com",
        port: Number(imapPort) || 993,
        user: imapUser.trim(),
        pass: imapPass.trim(),
      };
      const res = await fetch("/api/groq-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "imap", imap: cfg }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        totalMessages?: number;
        unreadCount?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "IMAP connection failed.");
      }

      setImapSession(cfg);
      setStatusMsg({
        ok: true,
        text: `Inbox connected! ${data.unreadCount ?? 0} unread of ${
          data.totalMessages ?? 0
        } messages.`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "IMAP verification failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
      <div className="relative w-full max-w-xl rounded-2xl border border-white/15 bg-[#050914] p-6 shadow-[0_0_60px_rgba(var(--jarvis-rgb),0.25)] max-h-[90vh] overflow-y-auto">
        <button
          type="button"
          onClick={() => setGroqModalOpen(false)}
          aria-label="Close setup"
          className="absolute right-4 top-4 rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/5"
            style={{ color: coreColor }}
          >
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white font-mono">
              RIAS SYSTEM CORE &amp; DATABASE SETUP
            </h2>
            <p className="text-xs text-zinc-400">
              Groq AI • MongoDB Persistence • Creator Voice • IMAP Inbox
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 border-b border-white/10 pb-3">
          {[
            { id: "groq", label: "AI Auto-Router", icon: Cpu },
            { id: "mongo", label: "MongoDB", icon: Database },
            { id: "creator", label: "Aashish & Voice", icon: UserCheck },
            { id: "imap", label: "Gmail IMAP", icon: Mail },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id as typeof tab);
                  setStatusMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-mono font-semibold cursor-pointer ${
                  tab === t.id
                    ? "bg-white/15 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === "groq" && (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs font-mono space-y-1">
              <div className="flex justify-between">
                <span className="text-zinc-400">SERVER .ENV.LOCAL KEY:</span>
                <span
                  className={
                    hasServerGroqKey ? "text-emerald-400" : "text-amber-400"
                  }
                >
                  {hasServerGroqKey ? "CONFIGURED" : "NOT SET"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">GROQ SESSION KEY:</span>
                <span
                  className={groqSessionKey ? "text-emerald-400" : "text-zinc-500"}
                >
                  {groqSessionKey ? "ACTIVE" : "NONE"}
                </span>
              </div>
              {poolSummary && (
                <div className="pt-1 border-t border-white/10 text-[11px] text-zinc-300 flex flex-wrap justify-between gap-2">
                  <span>
                    POOL KEYS: Groq({poolSummary.providers.groq}) • Gemini(
                    {poolSummary.providers.gemini}) • OpenAI(
                    {poolSummary.providers.openai}) • Z.ai(
                    {poolSummary.providers.zai})
                  </span>
                  {poolSummary.lastRoutedModel && (
                    <span className="text-emerald-300">
                      LAST: {poolSummary.lastRoutedModel}
                    </span>
                  )}
                </div>
              )}
            </div>

            <form onSubmit={handleVerifyGroq} className="space-y-2.5">
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                <input
                  type="password"
                  value={draftKey}
                  onChange={(e) => setDraftKey(e.target.value)}
                  placeholder="Groq key (gsk_...) — supports fallback via .env.local GROQ_API_KEYS"
                  className="w-full rounded-xl border border-white/15 bg-black/60 pl-9 pr-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <button
                type="submit"
                disabled={testing}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-1.5 text-xs font-mono font-bold text-zinc-950 cursor-pointer"
                style={{ backgroundColor: coreColor }}
              >
                {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Verify Groq Key
              </button>
            </form>

            <div className="border-t border-white/10 pt-3 space-y-2.5">
              <div className="text-[11px] font-mono font-bold text-zinc-300">
                MULTI-PROVIDER AUTO-FAILOVER (GEMINI • OPENAI • Z.AI)
              </div>
              {(
                [
                  {
                    id: "gemini" as const,
                    label: "Gemini (AIza...)",
                    val: draftGemini,
                    setVal: setDraftGemini,
                  },
                  {
                    id: "openai" as const,
                    label: "OpenAI (sk-...)",
                    val: draftOpenAi,
                    setVal: setDraftOpenAi,
                  },
                  {
                    id: "zai" as const,
                    label: "Z.ai / GLM",
                    val: draftZai,
                    setVal: setDraftZai,
                  },
                ]
              ).map((p) => (
                <div key={p.id} className="flex gap-2">
                  <input
                    type="password"
                    value={p.val}
                    onChange={(e) => p.setVal(e.target.value)}
                    placeholder={`${p.label} session key`}
                    className="flex-1 rounded-lg border border-white/15 bg-black/60 px-3 py-1.5 text-xs font-mono text-white"
                  />
                  <button
                    type="button"
                    disabled={testing}
                    onClick={() => void handleVerifyExtraProvider(p.id, p.val)}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-mono text-zinc-200 hover:bg-white/15 cursor-pointer"
                  >
                    Verify &amp; Save
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "mongo" && (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs font-mono space-y-1">
              <div className="flex justify-between">
                <span className="text-zinc-400">MONGODB STATUS:</span>
                <span
                  className={hasMongoDb ? "text-emerald-400" : "text-amber-400"}
                >
                  {hasMongoDb ? "LINKED" : "LOCAL JSON FALLBACK"}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 pt-1">
                Collections auto-created: <code>creator_profiles</code>,{" "}
                <code>coding_stats_snapshots</code>, <code>daily_history</code>,{" "}
                <code>agent_notes</code>, <code>roasts</code>.
              </p>
            </div>

            <form onSubmit={handleTestMongo} className="space-y-3">
              <label className="block text-xs font-mono text-zinc-300">
                TEST MONGODB URI (leave empty to test .env.local MONGODB_URI)
              </label>
              <input
                type="text"
                value={mongoUri}
                onChange={(e) => setMongoUri(e.target.value)}
                placeholder="mongodb+srv://user:pass@cluster.mongodb.net/rias_os"
                className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-xs font-mono text-white"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono text-zinc-500">
                  Paste live URI into .env.local MONGODB_URI for persistence.
                </span>
                <button
                  type="submit"
                  disabled={testing}
                  className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-mono font-bold text-zinc-950 cursor-pointer"
                  style={{ backgroundColor: coreColor }}
                >
                  {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Test &amp; Init Collections
                </button>
              </div>
            </form>
          </div>
        )}

        {tab === "creator" && (
          <form onSubmit={handleSaveCreatorProfile} className="mt-4 space-y-3">
            <div>
              <label className="block text-[11px] font-mono text-zinc-300 mb-1">
                CREATOR NAME (RIAS recognizes &amp; greets you by this name)
              </label>
              <input
                type="text"
                value={creatorName}
                onChange={(e) => setCreatorName(e.target.value)}
                placeholder="Ashish"
                className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-mono text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-zinc-300 mb-1">
                GREETING PHRASE (use {"{name}"} for your name)
              </label>
              <input
                type="text"
                value={greetingTemplate}
                onChange={(e) => setGreetingTemplate(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-mono text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-1">
                <label className="block text-[10px] font-mono text-zinc-400 mb-1">
                  SYSTEM VOICE
                </label>
                <select
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-black/70 px-2 py-2 text-xs font-mono text-white"
                >
                  <option value="">Default Voice</option>
                  {availableVoices.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-mono text-zinc-400 mb-1">
                  PITCH ({pitch.toFixed(2)})
                </label>
                <input
                  type="range"
                  min="0.6"
                  max="1.5"
                  step="0.05"
                  value={pitch}
                  onChange={(e) => setPitch(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono text-zinc-400 mb-1">
                  RATE ({rate.toFixed(2)})
                </label>
                <input
                  type="range"
                  min="0.7"
                  max="1.4"
                  step="0.05"
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/40 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-mono text-zinc-300">
                <div>INBUILT CREATOR VOICE SAMPLE</div>
                <div className="text-[10px] text-zinc-500">
                  {customVoiceSampleDataUrl
                    ? "Custom audio greeting stored"
                    : "Record your own voice greeting for RIAS to play on boot"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void toggleRecordVoice()}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-mono cursor-pointer ${
                    recording
                      ? "border-rose-400 bg-rose-500/20 text-rose-200 animate-pulse"
                      : "border-white/15 bg-white/10 text-white"
                  }`}
                >
                  {recording ? (
                    <>
                      <Square className="h-3 w-3" /> Stop
                    </>
                  ) : (
                    <>
                      <Mic className="h-3 w-3" /> Record Voice
                    </>
                  )}
                </button>
                {customVoiceSampleDataUrl && (
                  <button
                    type="button"
                    onClick={() => setCustomVoiceSampleDataUrl(undefined)}
                    className="text-[10px] font-mono text-zinc-400 hover:text-rose-300 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex justify-between items-center pt-1">
              <button
                type="button"
                onClick={() =>
                  speak(greetingTemplate.replace(/\{name\}/gi, creatorName))
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-mono text-zinc-200 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Preview Voice
              </button>
              <button
                type="submit"
                disabled={testing}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-mono font-bold text-zinc-950 cursor-pointer"
                style={{ backgroundColor: coreColor }}
              >
                {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Creator Profile
              </button>
            </div>
          </form>
        )}

        {tab === "imap" && (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-white/10 bg-black/40 p-3 text-xs font-mono space-y-1">
              <div className="flex justify-between">
                <span className="text-zinc-400">SERVER .ENV.LOCAL IMAP:</span>
                <span
                  className={hasServerImap ? "text-emerald-400" : "text-amber-400"}
                >
                  {hasServerImap ? "CONFIGURED" : "NOT SET"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">SESSION IMAP:</span>
                <span
                  className={imapSession ? "text-emerald-400" : "text-zinc-500"}
                >
                  {imapSession ? imapSession.user : "NONE"}
                </span>
              </div>
            </div>

            <form onSubmit={handleVerifyImap} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={imapHost}
                  onChange={(e) => setImapHost(e.target.value)}
                  placeholder="imap.gmail.com"
                  className="col-span-2 rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-mono text-white"
                />
                <input
                  type="text"
                  value={imapPort}
                  onChange={(e) => setImapPort(e.target.value)}
                  placeholder="993"
                  className="rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <input
                type="email"
                value={imapUser}
                onChange={(e) => setImapUser(e.target.value)}
                placeholder="your.email@gmail.com"
                className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-mono text-white"
              />
              <input
                type="password"
                value={imapPass}
                onChange={(e) => setImapPass(e.target.value)}
                placeholder="Gmail App Password"
                className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs font-mono text-white"
              />
              <button
                type="submit"
                disabled={testing}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-mono font-bold text-zinc-950 cursor-pointer"
                style={{ backgroundColor: coreColor }}
              >
                {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Connect Inbox
              </button>
            </form>
          </div>
        )}

        {statusMsg && (
          <div
            className={`mt-4 flex items-start gap-2 rounded-xl border p-3 text-xs ${
              statusMsg.ok
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/40 bg-rose-500/10 text-rose-200"
            }`}
          >
            {statusMsg.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}
