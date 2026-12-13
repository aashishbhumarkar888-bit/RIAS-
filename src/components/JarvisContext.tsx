"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  CodingStatsSnapshot,
  CreatorProfile,
  PendingConfirmation,
} from "@/lib/db/rias-repo";
import { StreamingSpeechQueue } from "@/lib/voice/sentence-tts";
import { ContinuousVadLoop, type VadState } from "@/lib/voice/vad-engine";

export type GojoPhase = "idle" | "converging" | "hollow_purple";

export interface ColorPreset {
  name: string;
  label: string;
  hex: string;
}

export interface ImapSessionConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { name: "crimson", label: "Crimson", hex: "#ff1e42" },
  { name: "gold", label: "Jarvis Gold", hex: "#ffaa00" },
  { name: "blue", label: "Arc Blue", hex: "#00d4ff" },
  { name: "purple", label: "Hollow Purple", hex: "#a855f7" },
  { name: "orange", label: "Solar Orange", hex: "#ff6b00" },
  { name: "white", label: "Stark White", hex: "#f1f5f9" },
  { name: "green", label: "Matrix Green", hex: "#10b981" },
];

const NAMED_COLORS: Record<string, { hex: string; label: string }> = {
  crimson: { hex: "#ff1e42", label: "Crimson" },
  red: { hex: "#ff2a4b", label: "Reversal Red" },
  scarlet: { hex: "#dc143c", label: "Scarlet" },
  gold: { hex: "#ffaa00", label: "Jarvis Gold" },
  purple: { hex: "#a855f7", label: "Hollow Purple" },
  violet: { hex: "#8b5cf6", label: "Violet" },
  magenta: { hex: "#ec4899", label: "Magenta" },
  pink: { hex: "#f472b6", label: "Neon Pink" },
  orange: { hex: "#ff6b00", label: "Solar Orange" },
  white: { hex: "#f1f5f9", label: "Stark White" },
  silver: { hex: "#cbd5e1", label: "Titanium Silver" },
  green: { hex: "#10b981", label: "Matrix Green" },
  emerald: { hex: "#34d399", label: "Emerald" },
  lime: { hex: "#84cc16", label: "Reactor Lime" },
  teal: { hex: "#14b8a6", label: "Teal" },
  indigo: { hex: "#6366f1", label: "Indigo" },
};

function hexToRgbTuple(hex: string): string {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return "255, 170, 0";
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export function resolveDesiredColor(
  input: string
): { hex: string; label: string } | null {
  const normalized = input.trim().toLowerCase();
  if (!normalized) return null;

  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(normalized)) {
    return { hex: normalized, label: normalized.toUpperCase() };
  }

  for (const [key, val] of Object.entries(NAMED_COLORS)) {
    if (
      normalized === key ||
      new RegExp(`\\b${key}\\b`, "i").test(normalized)
    ) {
      return val;
    }
  }

  if (typeof document !== "undefined") {
    const cleanWord = normalized.replace(/[^a-z]/g, "");
    if (cleanWord) {
      const el = document.createElement("span");
      el.style.color = cleanWord;
      if (el.style.color) {
        document.body.appendChild(el);
        const computed = getComputedStyle(el).color;
        document.body.removeChild(el);
        const match = computed.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (match) {
          const toHex = (n: string) => Number(n).toString(16).padStart(2, "0");
          const hex = `#${toHex(match[1])}${toHex(match[2])}${toHex(match[3])}`;
          return { hex, label: cleanWord.toUpperCase() };
        }
      }
    }
  }

  return null;
}

interface JarvisContextValue {
  coreColor: string;
  colorLabel: string;
  circleCount: number;
  gojoPhase: GojoPhase;
  isRoasting: boolean;
  vadState: VadState;
  isListening: boolean;
  isSpeaking: boolean;
  micLevel: number;
  voiceTranscript: string;
  voiceReply: string;
  activeToolLabel: string | null;
  lastCommandLog: string;
  groqSessionKey: string;
  providerSessionKeys: {
    openai?: string;
    gemini?: string;
    zai?: string;
  };
  imapSession: ImapSessionConfig | null;
  hasServerGroqKey: boolean;
  hasServerImap: boolean;
  hasMongoDb: boolean;
  groqModalOpen: boolean;
  chroniclesOpen: boolean;
  creatorProfile: CreatorProfile | null;
  codingStats: CodingStatsSnapshot | null;
  statsLoading: boolean;
  pendingConfirmation: PendingConfirmation | null;
  setPendingConfirmation: (p: PendingConfirmation | null) => void;
  tokenUsage: {
    promptTokens: number;
    cachedTokens: number;
    cacheHitPct: number;
    completionTokens: number;
    fastPathSavedTokens: number;
    modelUsed: string;
    packs?: string[];
  } | null;
  setTokenUsage: (u: {
    promptTokens: number;
    cachedTokens: number;
    cacheHitPct: number;
    completionTokens: number;
    fastPathSavedTokens: number;
    modelUsed: string;
    packs?: string[];
  } | null) => void;
  setGroqModalOpen: (open: boolean) => void;
  setChroniclesOpen: (open: boolean) => void;
  setGroqSessionKey: (key: string) => void;
  setProviderSessionKey: (
    provider: "openai" | "gemini" | "zai",
    key: string
  ) => void;
  setImapSession: (cfg: ImapSessionConfig | null) => void;
  setHasMongoDb: (ok: boolean) => void;
  setIsRoasting: (val: boolean) => void;
  setActiveToolLabel: (label: string | null) => void;
  setColor: (hex: string, label?: string) => void;
  setCircleCount: (count: number) => void;
  multiplyCircles: () => void;
  triggerGojoHollowPurple: () => void;
  resetCore: () => void;
  runCommand: (raw: string, speakResponse?: boolean) => boolean;
  speak: (text: string) => void;
  pushSpeechToken: (delta: string) => void;
  flushSpeech: () => void;
  interruptVoice: () => void;
  greetCreator: () => void;
  startVoiceListening: () => void;
  stopVoiceListening: () => void;
  refreshCreatorProfile: () => Promise<void>;
  pullCodingStats: (
    overrideHandles?: Partial<CreatorProfile["handles"]>
  ) => Promise<CodingStatsSnapshot | null>;
  resolveConfirmation: (
    decision: "confirm" | "cancel",
    id?: string
  ) => Promise<string>;
}

const JarvisContext = createContext<JarvisContextValue | null>(null);

export function JarvisProvider({ children }: { children: React.ReactNode }) {
  const [coreColor, setCoreColor] = useState("#ff1e42");
  const [colorLabel, setColorLabel] = useState("Crimson");
  const [circleCount, setCircleCountState] = useState(1);
  const [gojoPhase, setGojoPhase] = useState<GojoPhase>("idle");
  const [isRoasting, setIsRoasting] = useState(false);
  const [vadState, setVadState] = useState<VadState>("off");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceReply, setVoiceReply] = useState("");
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [lastCommandLog, setLastCommandLog] = useState(
    "RIAS // RESPONSIVE INTELLIGENCE & AUTONOMOUS SYSTEM"
  );
  const [groqSessionKey, setGroqSessionKeyState] = useState("");
  const [providerSessionKeys, setProviderSessionKeys] = useState<{
    openai?: string;
    gemini?: string;
    zai?: string;
  }>({});
  const [imapSession, setImapSessionState] = useState<ImapSessionConfig | null>(
    null
  );
  const [hasServerGroqKey, setHasServerGroqKey] = useState(false);
  const [hasServerImap, setHasServerImap] = useState(false);
  const [hasMongoDb, setHasMongoDb] = useState(false);
  const [groqModalOpen, setGroqModalOpen] = useState(false);
  const [chroniclesOpen, setChroniclesOpen] = useState(false);
  const [creatorProfile, setCreatorProfile] = useState<CreatorProfile | null>(
    null
  );
  const [codingStats, setCodingStats] = useState<CodingStatsSnapshot | null>(
    null
  );
  const [statsLoading, setStatsLoading] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [tokenUsage, setTokenUsage] =
    useState<JarvisContextValue["tokenUsage"]>(null);

  const greetedOnceRef = useRef(false);
  const activeMissionAbortRef = useRef<AbortController | null>(null);
  const vadLoopRef = useRef<ContinuousVadLoop | null>(null);
  const speechQueueRef = useRef<StreamingSpeechQueue | null>(null);
  const runCommandRef = useRef<(raw: string, speakResponse?: boolean) => boolean>(
    () => false
  );

  // Initialize Streaming TTS Queue once
  if (!speechQueueRef.current && typeof window !== "undefined") {
    speechQueueRef.current = new StreamingSpeechQueue({
      onSpeakingChange: (speaking) => {
        setIsSpeaking(speaking);
        if (speaking && vadLoopRef.current?.getState() !== "off") {
          vadLoopRef.current?.setState("speaking");
        }
      },
      onDrain: () => {
        // Auto-resume continuous listening after RIAS finishes speaking
        if (vadLoopRef.current && vadLoopRef.current.getState() !== "off") {
          vadLoopRef.current.setState("listening");
        }
      },
    });
  }

  useEffect(() => {
    const rgb = hexToRgbTuple(coreColor);
    document.documentElement.style.setProperty("--jarvis-color", coreColor);
    document.documentElement.style.setProperty("--jarvis-rgb", rgb);
  }, [coreColor]);

  useEffect(() => {
    if (creatorProfile?.voiceConfig) {
      speechQueueRef.current?.updateSettings({
        voiceName: creatorProfile.voiceConfig.voiceName,
        pitch: creatorProfile.voiceConfig.pitch,
        rate: creatorProfile.voiceConfig.rate,
      });
    }
  }, [creatorProfile]);

  const refreshCreatorProfile = useCallback(async () => {
    try {
      const res = await fetch("/api/profile");
      if (res.ok) {
        const data = (await res.json()) as { profile?: CreatorProfile };
        if (data.profile) setCreatorProfile(data.profile);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("rias_groq_key") || "";
      if (saved) setGroqSessionKeyState(saved);
      const savedMulti = sessionStorage.getItem("rias_multi_keys");
      if (savedMulti) {
        setProviderSessionKeys(
          JSON.parse(savedMulti) as { openai?: string; gemini?: string; zai?: string }
        );
      }
      const savedImap = sessionStorage.getItem("rias_imap_cfg");
      if (savedImap)
        setImapSessionState(JSON.parse(savedImap) as ImapSessionConfig);
    } catch {
      // Ignore
    }

    fetch("/api/groq-status")
      .then((r) => r.json())
      .then(
        (d: {
          configured?: boolean;
          imapConfigured?: boolean;
          mongoConfigured?: boolean;
        }) => {
          setHasServerGroqKey(Boolean(d.configured));
          setHasServerImap(Boolean(d.imapConfigured));
          setHasMongoDb(Boolean(d.mongoConfigured));
        }
      )
      .catch(() => {});

    void refreshCreatorProfile();

    fetch("/api/stats")
      .then((r) => r.json())
      .then((d: { snapshot?: CodingStatsSnapshot | null }) => {
        if (d.snapshot) setCodingStats(d.snapshot);
      })
      .catch(() => {});

    fetch("/api/memory")
      .then((r) => r.json())
      .then((d: { pendingConfirmations?: PendingConfirmation[] }) => {
        if (d.pendingConfirmations?.length) {
          setPendingConfirmation(d.pendingConfirmations[0]);
        }
      })
      .catch(() => {});
  }, [refreshCreatorProfile]);

  const speak = useCallback((text: string) => {
    const clean = text.replace(/[*`#]/g, "").trim();
    if (!clean) return;
    setVoiceReply(clean);
    speechQueueRef.current?.speakImmediate(clean);
  }, []);

  const pushSpeechToken = useCallback((delta: string) => {
    setVoiceReply((prev) => (prev + delta).slice(-400));
    speechQueueRef.current?.pushToken(delta);
  }, []);

  const flushSpeech = useCallback(() => {
    speechQueueRef.current?.flush();
  }, []);

  const interruptVoice = useCallback(() => {
    activeMissionAbortRef.current?.abort();
    activeMissionAbortRef.current = null;
    speechQueueRef.current?.interrupt();
    setIsRoasting(false);
    setActiveToolLabel(null);
  }, []);

  const startVoiceListening = useCallback(() => {
    if (!vadLoopRef.current) {
      vadLoopRef.current = new ContinuousVadLoop({
        onStateChange: (s) => setVadState(s),
        onInterim: (txt) => setVoiceTranscript(txt),
        onFinalUtterance: (txt) => {
          setVoiceTranscript(txt);
          runCommandRef.current(txt, true);
        },
        onBargeIn: () => {
          interruptVoice();
          setLastCommandLog("BARGE-IN DETECTED -> LISTENING");
        },
        onMicLevel: (lvl) => setMicLevel(lvl),
      });
    }
    void vadLoopRef.current.start();
  }, [interruptVoice]);

  const stopVoiceListening = useCallback(() => {
    vadLoopRef.current?.stop();
    setVadState("off");
    setMicLevel(0);
  }, []);

  const greetCreator = useCallback(() => {
    const name = creatorProfile?.creatorName?.trim() || "Aashish Bhumarkar";
    const firstName = name.split(" ")[0] || "Aashish";
    const template =
      creatorProfile?.greetingTemplate?.trim() ||
      "Welcome back, {name}. RIAS online and listening.";
    const message = template.replace(/\{name\}/gi, firstName);

    const customAudio = creatorProfile?.voiceConfig?.customVoiceSampleDataUrl;
    if (customAudio) {
      try {
        const audio = new Audio(customAudio);
        setVoiceReply(message);
        setIsSpeaking(true);
        audio.onended = () => {
          setIsSpeaking(false);
          if (vadLoopRef.current && vadLoopRef.current.getState() !== "off") {
            vadLoopRef.current.setState("listening");
          }
        };
        audio.onerror = () => {
          setIsSpeaking(false);
          speak(message);
        };
        void audio.play().catch(() => speak(message));
        return;
      } catch {
        // Fallback to TTS
      }
    }

    speak(message);
  }, [creatorProfile, speak]);

  // Auto-greet & arm hands-free VAD loop on first interaction
  useEffect(() => {
    if (!creatorProfile || greetedOnceRef.current) return;
    if (creatorProfile.voiceConfig?.autoSpeak === false) return;

    const unlockAndGreet = () => {
      if (greetedOnceRef.current) return;
      greetedOnceRef.current = true;
      greetCreator();
      if (creatorProfile.voiceConfig?.alwaysOnVad !== false) {
        startVoiceListening();
      }
      window.removeEventListener("pointerdown", unlockAndGreet);
      window.removeEventListener("keydown", unlockAndGreet);
    };

    window.addEventListener("pointerdown", unlockAndGreet, { once: true });
    window.addEventListener("keydown", unlockAndGreet, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlockAndGreet);
      window.removeEventListener("keydown", unlockAndGreet);
    };
  }, [creatorProfile, greetCreator, startVoiceListening]);

  const setGroqSessionKey = useCallback((key: string) => {
    const trimmed = key.trim();
    setGroqSessionKeyState(trimmed);
    try {
      if (trimmed) sessionStorage.setItem("rias_groq_key", trimmed);
      else sessionStorage.removeItem("rias_groq_key");
    } catch {
      // Ignore
    }
  }, []);

  const setProviderSessionKey = useCallback(
    (provider: "openai" | "gemini" | "zai", key: string) => {
      const trimmed = key.trim();
      setProviderSessionKeys((prev) => {
        const next = { ...prev, [provider]: trimmed || undefined };
        try {
          sessionStorage.setItem("rias_multi_keys", JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    []
  );

  const setImapSession = useCallback((cfg: ImapSessionConfig | null) => {
    setImapSessionState(cfg);
    try {
      if (cfg && cfg.user && cfg.pass) {
        sessionStorage.setItem("rias_imap_cfg", JSON.stringify(cfg));
      } else {
        sessionStorage.removeItem("rias_imap_cfg");
      }
    } catch {
      // Ignore
    }
  }, []);

  const setColor = useCallback((hex: string, label?: string) => {
    setGojoPhase("idle");
    setCoreColor(hex);
    setColorLabel(label || hex.toUpperCase());
    setLastCommandLog(`MATRIX SPECTRUM -> ${(label || hex).toUpperCase()}`);
  }, []);

  const setCircleCount = useCallback((count: number) => {
    const clamped = Math.max(1, Math.min(6, count));
    setGojoPhase("idle");
    setCircleCountState(clamped);
    setLastCommandLog(
      clamped === 1
        ? "HOLLOW CORE UNIFIED (1× SINGULARITY)"
        : `HOLLOW CORE MULTIPLIED -> ${clamped}× ORBITING SINGULARITIES`
    );
  }, []);

  const multiplyCircles = useCallback(() => {
    setGojoPhase("idle");
    setCircleCountState((prev) => {
      const next = prev >= 6 ? 1 : prev + 1;
      setLastCommandLog(
        next === 1
          ? "HOLLOW CORE RESET -> 1× SINGULARITY"
          : `HOLLOW CORE MULTIPLIED -> ${next}× ORBITING SINGULARITIES`
      );
      return next;
    });
  }, []);

  const triggerGojoHollowPurple = useCallback(() => {
    setCircleCountState(2);
    setGojoPhase("converging");
    setLastCommandLog(
      "LAPSE: BLUE + REVERSAL: RED -> CONVERGING INTO HOLLOW PURPLE..."
    );
  }, []);

  useEffect(() => {
    if (gojoPhase !== "converging") return;
    const timer = setTimeout(() => {
      setGojoPhase("hollow_purple");
      setCircleCountState(1);
      setCoreColor("#a855f7");
      setColorLabel("Hollow Purple");
      setLastCommandLog("IMAGINARY TECHNIQUE: HOLLOW PURPLE ACTIVATED");
    }, 2600);
    return () => clearTimeout(timer);
  }, [gojoPhase]);

  const resetCore = useCallback(() => {
    setGojoPhase("idle");
    setCircleCountState(1);
    setCoreColor("#ff1e42");
    setColorLabel("Crimson");
    setLastCommandLog("RIAS CORE RESET -> CRIMSON (1×)");
  }, []);

  const pullCodingStats = useCallback(
    async (overrideHandles?: Partial<CreatorProfile["handles"]>) => {
      setStatsLoading(true);
      setActiveToolLabel("PULLING STATS");
      try {
        const res = await fetch("/api/stats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ handles: overrideHandles }),
        });
        const data = (await res.json()) as { snapshot?: CodingStatsSnapshot };
        if (data.snapshot) {
          setCodingStats(data.snapshot);
          return data.snapshot;
        }
        return null;
      } catch {
        return null;
      } finally {
        setStatsLoading(false);
        setActiveToolLabel(null);
      }
    },
    []
  );

  const resolveConfirmation = useCallback(
    async (decision: "confirm" | "cancel", id?: string): Promise<string> => {
      const targetId = id || pendingConfirmation?.id;
      if (!targetId) return "No pending action to confirm.";
      try {
        const res = await fetch("/api/agent/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: targetId,
            decision,
            imap: imapSession || undefined,
          }),
        });
        const data = (await res.json()) as { message?: string; error?: string };
        setPendingConfirmation(null);
        const msg = data.message || data.error || "Action processed.";
        return msg;
      } catch {
        return "Failed to process confirmation.";
      }
    },
    [imapSession, pendingConfirmation]
  );

  const runVoiceAgentMission = useCallback(
    async (goal: string) => {
      activeMissionAbortRef.current?.abort();
      const controller = new AbortController();
      activeMissionAbortRef.current = controller;

      setIsRoasting(true);
      setActiveToolLabel("VOICE MISSION");
      setVoiceReply("");
      speechQueueRef.current?.interrupt();

      let streamedAnyDelta = false;

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (groqSessionKey) headers["x-groq-api-key"] = groqSessionKey;
        if (providerSessionKeys.openai)
          headers["x-openai-api-key"] = providerSessionKeys.openai;
        if (providerSessionKeys.gemini)
          headers["x-gemini-api-key"] = providerSessionKeys.gemini;
        if (providerSessionKeys.zai)
          headers["x-zai-api-key"] = providerSessionKeys.zai;

        const res = await fetch("/api/agent", {
          method: "POST",
          signal: controller.signal,
          headers,
          body: JSON.stringify({
            goal,
            channel: "voice",
            imap: imapSession || undefined,
          }),
        });

        if (!res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() || "";

          for (const line of lines) {
            if (!line.trim()) continue;
            const ev = JSON.parse(line) as {
              type: string;
              tool?: string;
              name?: string;
              tier?: string;
              role?: string;
              objective?: string;
              result?: { role?: string; ok?: boolean };
              delta?: string;
              reply?: string;
              mode?: "hollow_purple" | "color" | "multiply" | "reset";
              color?: string;
              circleCount?: number;
              confirmation?: PendingConfirmation;
              promptTokens?: number;
              cachedTokens?: number;
              cacheHitPct?: number;
              completionTokens?: number;
              fastPathSavedTokens?: number;
              modelUsed?: string;
              packs?: string[];
            };

            if (ev.type === "skill_loaded" && ev.name) {
              setActiveToolLabel(`SKILL // ${ev.name.toUpperCase()}`);
            } else if (ev.type === "autonomy_gate" && ev.tool) {
              setActiveToolLabel(`GATE // ${ev.tier || "TIER"}`);
            } else if (ev.type === "subagent_start" && ev.role) {
              setActiveToolLabel(`SWARM // ${ev.role.toUpperCase()}`);
              setCircleCount(3);
              setColor("#a855f7", "Swarm Violet");
            } else if (ev.type === "subagent_done" && ev.result?.role) {
              setActiveToolLabel(`MERGED // ${ev.result.role.toUpperCase()}`);
            } else if (ev.type === "tool_call" && ev.tool) {
              setActiveToolLabel(ev.tool.toUpperCase());
              if (ev.tool === "check_inbox_emails" || ev.tool === "request_send_gmail_confirmation") {
                setColor("#00d4ff", "Arc Blue");
              } else if (ev.tool === "fetch_coding_problem" || ev.tool === "fetch_gfg_problem" || ev.tool === "run_and_verify_solution") {
                setColor("#10b981", "Matrix Green");
              } else if (ev.tool?.startsWith("browser_") || ev.tool === "open_chrome" || ev.tool === "create_google_doc") {
                setColor("#dc143c", "Crimson");
              }
            } else if (ev.type === "visual_state" && ev.mode) {
              if (ev.mode === "hollow_purple") {
                triggerGojoHollowPurple();
              } else if (ev.mode === "reset") {
                resetCore();
              } else if (ev.mode === "multiply" && ev.circleCount) {
                setCircleCount(ev.circleCount);
              } else if (ev.mode === "color" && ev.color) {
                const c = resolveDesiredColor(ev.color);
                if (c) setColor(c.hex, c.label);
              }
            } else if (ev.type === "text_delta" && ev.delta) {
              streamedAnyDelta = true;
              pushSpeechToken(ev.delta);
            } else if (
              ev.type === "confirmation_required" &&
              ev.confirmation
            ) {
              setPendingConfirmation(ev.confirmation);
            } else if (ev.type === "usage") {
              setTokenUsage({
                promptTokens: ev.promptTokens ?? 0,
                cachedTokens: ev.cachedTokens ?? 0,
                cacheHitPct: ev.cacheHitPct ?? 0,
                completionTokens: ev.completionTokens ?? 0,
                fastPathSavedTokens: ev.fastPathSavedTokens ?? 0,
                modelUsed: ev.modelUsed || "auto",
                packs: ev.packs,
              });
            } else if (ev.type === "final") {
              if (!streamedAnyDelta && ev.reply) {
                speak(ev.reply.slice(0, 350));
              } else {
                flushSpeech();
              }
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          speak("I hit an error executing that mission.");
        }
      } finally {
        setIsRoasting(false);
        setActiveToolLabel(null);
        if (
          !speechQueueRef.current?.isSpeaking() &&
          vadLoopRef.current &&
          vadLoopRef.current.getState() !== "off"
        ) {
          vadLoopRef.current.setState("listening");
        }
      }
    },
    [flushSpeech, groqSessionKey, imapSession, pushSpeechToken, speak]
  );

  const runCommand = useCallback(
    (raw: string, speakResponse = false): boolean => {
      const cmd = raw.trim().toLowerCase();
      if (!cmd) return false;

      // Voice confirmation shortcuts when a gated external action is awaiting approval
      if (pendingConfirmation) {
        if (
          /\b(yes|confirm|submit it|send it|approve|go ahead|do it)\b/i.test(
            cmd
          )
        ) {
          if (speakResponse) speak("Confirmed. Executing now.");
          void resolveConfirmation("confirm").then((msg) => {
            if (speakResponse) speak(msg);
          });
          return true;
        }
        if (/\b(no|cancel|abort|stop|never mind|don't)\b/i.test(cmd)) {
          void resolveConfirmation("cancel").then((msg) => {
            if (speakResponse) speak(msg);
          });
          return true;
        }
      }

      if (
        /^(hey|hi|hello|yo|wake up|rias|hey rias|hi rias|good morning|good evening)[\s!?.]*$/i.test(
          cmd
        )
      ) {
        const firstName =
          creatorProfile?.creatorName?.split(" ")[0] || "Aashish";
        const msg = `Yes ${firstName}, I'm right here. What's the mission?`;
        setLastCommandLog(`CREATOR RECOGNIZED -> ${firstName.toUpperCase()}`);
        if (speakResponse) speak(msg);
        return true;
      }

      if (
        cmd.includes("hollow purple") ||
        cmd.includes("gojo") ||
        (cmd.includes("red") && cmd.includes("blue")) ||
        cmd.includes("purple technique")
      ) {
        triggerGojoHollowPurple();
        if (speakResponse)
          speak("Activating Lapse Blue and Reversal Red. Imaginary Technique: Hollow Purple.");
        return true;
      }

      if (cmd === "reset" || cmd === "default" || cmd === "normal") {
        resetCore();
        if (speakResponse) speak("Core reset to Crimson.");
        return true;
      }

      if (
        cmd.includes("open command") ||
        cmd.includes("open deck") ||
        cmd.includes("scroll down") ||
        cmd.includes("show features")
      ) {
        document
          .getElementById("command-deck")
          ?.scrollIntoView({ behavior: "smooth" });
        if (speakResponse) speak("Opening your command deck.");
        return true;
      }

      if (
        cmd.includes("pull stat") ||
        cmd.includes("pull state") ||
        cmd.includes("show stat") ||
        cmd.includes("my stat") ||
        cmd.includes("coding stat")
      ) {
        if (speakResponse)
          speak(
            "Pulling live stats from LeetCode, GeeksforGeeks, CodeChef, and HackerRank."
          );
        void pullCodingStats().then((snap) => {
          if (snap && speakResponse) {
            speak(
              `Stats synced. Combined solved count is ${snap.combinedSolved}.`
            );
          }
          document
            .getElementById("stats-hub")
            ?.scrollIntoView({ behavior: "smooth" });
        });
        return true;
      }

      if (
        cmd.includes("multiply") ||
        cmd.includes("clone") ||
        cmd.includes("duplicate") ||
        cmd.includes("split") ||
        /\b([1-6])\s*(x|×|circles?|spheres?|orbs?)\b/.test(cmd)
      ) {
        const numMatch = cmd.match(/\b([1-6])\b/);
        if (numMatch) {
          setCircleCount(Number(numMatch[1]));
          if (speakResponse)
            speak(`Multiplying core to ${numMatch[1]} spheres.`);
        } else {
          multiplyCircles();
          if (speakResponse) speak("Multiplying core.");
        }
        const maybeColor = resolveDesiredColor(
          cmd.replace(/multiply|clone|duplicate|split|[1-6]/g, "")
        );
        if (maybeColor) {
          setCoreColor(maybeColor.hex);
          setColorLabel(maybeColor.label);
        }
        return true;
      }

      const resolved = resolveDesiredColor(cmd);
      if (
        resolved &&
        (cmd.includes("color") ||
          cmd.includes("colour") ||
          cmd.includes("change") ||
          cmd.includes("turn") ||
          cmd.includes("make") ||
          cmd.split(/\s+/).length <= 3)
      ) {
        setColor(resolved.hex, resolved.label);
        if (speakResponse) speak(`Core shifted to ${resolved.label}.`);
        return true;
      }

      if (speakResponse) {
        void runVoiceAgentMission(raw);
        return true;
      }

      setLastCommandLog(`DIRECTIVE: "${raw.trim()}"`);
      return false;
    },
    [
      creatorProfile,
      multiplyCircles,
      pendingConfirmation,
      pullCodingStats,
      resetCore,
      resolveConfirmation,
      runVoiceAgentMission,
      setCircleCount,
      setColor,
      speak,
      triggerGojoHollowPurple,
    ]
  );

  useEffect(() => {
    runCommandRef.current = runCommand;
  }, [runCommand]);

  return (
    <JarvisContext.Provider
      value={{
        coreColor,
        colorLabel,
        circleCount,
        gojoPhase,
        isRoasting,
        vadState,
        isListening: vadState === "listening",
        isSpeaking,
        micLevel,
        voiceTranscript,
        voiceReply,
        activeToolLabel,
        lastCommandLog,
        groqSessionKey,
        providerSessionKeys,
        imapSession,
        hasServerGroqKey,
        hasServerImap,
        hasMongoDb,
        groqModalOpen,
        chroniclesOpen,
        creatorProfile,
        codingStats,
        statsLoading,
        pendingConfirmation,
        setPendingConfirmation,
        tokenUsage,
        setTokenUsage,
        setGroqModalOpen,
        setChroniclesOpen,
        setGroqSessionKey,
        setProviderSessionKey,
        setImapSession,
        setHasMongoDb,
        setIsRoasting,
        setActiveToolLabel,
        setColor,
        setCircleCount,
        multiplyCircles,
        triggerGojoHollowPurple,
        resetCore,
        runCommand,
        speak,
        pushSpeechToken,
        flushSpeech,
        interruptVoice,
        greetCreator,
        startVoiceListening,
        stopVoiceListening,
        refreshCreatorProfile,
        pullCodingStats,
        resolveConfirmation,
      }}
    >
      {children}
    </JarvisContext.Provider>
  );
}

export function useJarvis(): JarvisContextValue {
  const ctx = useContext(JarvisContext);
  if (!ctx) {
    throw new Error("useJarvis must be used inside JarvisProvider.");
  }
  return ctx;
}
