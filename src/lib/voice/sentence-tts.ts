"use client";

export interface VoiceSynthesisSettings {
  voiceName?: string;
  pitch?: number;
  rate?: number;
}

const EXCLUDED_MALE_PATTERNS = [
  /\bdavid\b/i,
  /\bmark\b/i,
  /\bravi\b/i,
  /\bgeorge\b/i,
  /\bguy\b/i,
  /\bryan\b/i,
  /\bprabhat\b/i,
  /\bdaniel\b/i,
  /\bjames\b/i,
  /\bandrew\b/i,
  /\bchristopher\b/i,
  /\beric\b/i,
  /\broger\b/i,
  /\bsteffan\b/i,
  /\bmale\b/i,
];

const PREFERRED_FEMALE_PATTERNS = [
  /microsoft\s+aria\s+online.*natural/i,
  /microsoft\s+jenny\s+online.*natural/i,
  /microsoft\s+neerja\s+online.*natural/i,
  /microsoft\s+ava\s+online.*natural/i,
  /microsoft\s+emma\s+online.*natural/i,
  /microsoft\s+sonia\s+online.*natural/i,
  /microsoft\s+libby\s+online.*natural/i,
  /microsoft\s+michelle\s+online.*natural/i,
  /microsoft\s+natasha\s+online.*natural/i,
  /google\s+uk\s+english\s+female/i,
  /google\s+us\s+english/i,
  /microsoft\s+zira/i,
  /microsoft\s+aria/i,
  /microsoft\s+jenny/i,
  /microsoft\s+neerja/i,
  /samantha|karen|victoria|moira|tessa|serena|female/i,
];

export function isMaleVoiceName(name: string): boolean {
  return EXCLUDED_MALE_PATTERNS.some((re) => re.test(name));
}

export function selectBestFemaleVoice(
  voices: SpeechSynthesisVoice[],
  preferredName?: string
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const nonMale = voices.filter((v) => !isMaleVoiceName(v.name));
  const pool = nonMale.length > 0 ? nonMale : voices;

  if (preferredName && preferredName.trim() && !isMaleVoiceName(preferredName)) {
    const exact = pool.find((v) => v.name === preferredName);
    if (exact) return exact;
  }

  for (const pattern of PREFERRED_FEMALE_PATTERNS) {
    const match = pool.find((v) => pattern.test(v.name));
    if (match) return match;
  }

  const englishNonMale = nonMale.find((v) => /^en/i.test(v.lang));
  return englishNonMale || nonMale[0] || null;
}

export class StreamingSpeechQueue {
  private buffer = "";
  private queue: string[] = [];
  private speaking = false;
  private aborted = false;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private settings: VoiceSynthesisSettings = { pitch: 1.02, rate: 1.03 };
  private onSpeakingChange?: (speaking: boolean) => void;
  private onDrain?: () => void;
  private onVoiceResolved?: (voiceName: string) => void;

  constructor(callbacks?: {
    onSpeakingChange?: (speaking: boolean) => void;
    onDrain?: () => void;
    onVoiceResolved?: (voiceName: string) => void;
  }) {
    this.onSpeakingChange = callbacks?.onSpeakingChange;
    this.onDrain = callbacks?.onDrain;
    this.onVoiceResolved = callbacks?.onVoiceResolved;
    this.bindVoicesListener();
  }

  private bindVoicesListener() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const refresh = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        this.cachedVoices = list;
        const chosen = selectBestFemaleVoice(list, this.settings.voiceName);
        if (chosen) {
          this.onVoiceResolved?.(chosen.name);
        }
      }
    };
    refresh();
    window.speechSynthesis.addEventListener?.("voiceschanged", refresh);
  }

  updateSettings(settings: VoiceSynthesisSettings) {
    this.settings = {
      ...this.settings,
      ...settings,
      pitch: settings.pitch ?? this.settings.pitch ?? 1.02,
      rate: settings.rate ?? this.settings.rate ?? 1.03,
    };
  }

  isSpeaking(): boolean {
    return this.speaking || this.queue.length > 0;
  }

  pushToken(delta: string) {
    if (!delta) return;
    this.aborted = false;
    this.buffer += delta;

    // Emit immediately on sentence boundaries or natural breaks to eliminate wait lag
    while (true) {
      const sentenceMatch = this.buffer.match(/^([\s\S]*?[.!?](?:\s+|$))/);
      if (sentenceMatch && sentenceMatch[1].trim().length >= 6) {
        const chunk = sentenceMatch[1].trim();
        this.buffer = this.buffer.slice(sentenceMatch[1].length);
        this.enqueue(chunk);
        continue;
      }

      const newlineIdx = this.buffer.indexOf("\n");
      if (
        newlineIdx !== -1 &&
        this.buffer.slice(0, newlineIdx).trim().length >= 6
      ) {
        const chunk = this.buffer.slice(0, newlineIdx).trim();
        this.buffer = this.buffer.slice(newlineIdx + 1);
        this.enqueue(chunk);
        continue;
      }

      if (this.buffer.length >= 68) {
        const clauseMatch = this.buffer.match(/^([\s\S]{30,}?[,;:]\s+)/);
        if (clauseMatch) {
          const chunk = clauseMatch[1].trim();
          this.buffer = this.buffer.slice(clauseMatch[1].length);
          this.enqueue(chunk);
          continue;
        }
      }

      break;
    }
  }

  flush() {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (rest) {
      this.enqueue(rest);
    } else if (!this.speaking && this.queue.length === 0) {
      this.onDrain?.();
    }
  }

  speakImmediate(text: string) {
    this.interrupt();
    this.aborted = false;
    this.pushToken(text);
    this.flush();
  }

  interrupt() {
    this.aborted = true;
    this.buffer = "";
    this.queue = [];
    this.speaking = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.onSpeakingChange?.(false);
  }

  private sanitizeForSpeech(raw: string): string {
    return raw
      .replace(/```[\s\S]*?```/g, "the code is ready on screen.")
      .replace(/[*`#_~>]/g, "")
      .replace(/https?:\/\/\S+/g, "the link")
      .replace(/\bR\.?I\.?A\.?S\.?\b/g, "Ree-ahs")
      .replace(/\bRias\b/gi, "Ree-ahs")
      .replace(/\s+/g, " ")
      .trim();
  }

  private enqueue(rawChunk: string) {
    const clean = this.sanitizeForSpeech(rawChunk);
    if (!clean) return;
    this.queue.push(clean);
    if (!this.speaking) {
      this.pump();
    }
  }

  private resolveVoice(): SpeechSynthesisVoice | null {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return null;
    }
    const fresh = window.speechSynthesis.getVoices();
    const list = fresh.length > 0 ? fresh : this.cachedVoices;
    if (fresh.length > 0) this.cachedVoices = fresh;
    return selectBestFemaleVoice(list, this.settings.voiceName);
  }

  private pump() {
    if (this.aborted) {
      this.queue = [];
      this.speaking = false;
      this.onSpeakingChange?.(false);
      return;
    }

    const next = this.queue.shift();
    if (!next) {
      this.speaking = false;
      this.onSpeakingChange?.(false);
      this.onDrain?.();
      return;
    }

    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.pump();
      return;
    }

    try {
      this.speaking = true;
      this.onSpeakingChange?.(true);

      const utter = new SpeechSynthesisUtterance(next);
      utter.lang = "en-US";
      utter.pitch = this.settings.pitch ?? 1.02;
      utter.rate = this.settings.rate ?? 1.03;

      const voice = this.resolveVoice();
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang || "en-US";
      }

      // Immediately chain next queued sentence on end to avoid dead gaps
      utter.onend = () => {
        if (!this.aborted) this.pump();
      };
      utter.onerror = () => {
        if (!this.aborted) this.pump();
      };

      window.speechSynthesis.speak(utter);
    } catch {
      this.speaking = false;
      this.onSpeakingChange?.(false);
    }
  }
}
