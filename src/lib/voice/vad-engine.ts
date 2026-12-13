"use client";

export type VadState = "off" | "listening" | "processing" | "speaking";

interface SpeechRecInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

export class ContinuousVadLoop {
  private state: VadState = "off";
  private recognition: SpeechRecInstance | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private vadTimer: ReturnType<typeof setInterval> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private loudFrames = 0;

  private onStateChange: (s: VadState) => void;
  private onInterim: (text: string) => void;
  private onFinalUtterance: (text: string) => void;
  private onBargeIn: () => void;
  private onMicLevel?: (level: number) => void;

  constructor(opts: {
    onStateChange: (s: VadState) => void;
    onInterim: (text: string) => void;
    onFinalUtterance: (text: string) => void;
    onBargeIn: () => void;
    onMicLevel?: (level: number) => void;
  }) {
    this.onStateChange = opts.onStateChange;
    this.onInterim = opts.onInterim;
    this.onFinalUtterance = opts.onFinalUtterance;
    this.onBargeIn = opts.onBargeIn;
    this.onMicLevel = opts.onMicLevel;
  }

  getState(): VadState {
    return this.state;
  }

  setState(next: VadState) {
    if (this.state === next) return;
    this.state = next;
    this.onStateChange(next);

    if (next === "listening") {
      this.ensureRecognitionRunning();
    } else if (next === "processing" || next === "off") {
      this.stopRecognitionOnly();
    }
  }

  async start(): Promise<boolean> {
    if (typeof window === "undefined") return false;

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return false;

    // Start Web Audio RMS monitor for low-latency barge-in detection
    if (navigator.mediaDevices?.getUserMedia && !this.mediaStream) {
      try {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        this.audioCtx = new AudioContext();
        const source = this.audioCtx.createMediaStreamSource(this.mediaStream);
        const analyser = this.audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        this.vadTimer = setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          this.onMicLevel?.(rms);

          // Barge-in: if user speaks clearly while RIAS is speaking, interrupt immediately
          if (this.state === "speaking" || this.state === "processing") {
            if (rms > 0.065) {
              this.loudFrames += 1;
              if (this.loudFrames >= 3) {
                this.loudFrames = 0;
                this.onBargeIn();
                this.setState("listening");
              }
            } else {
              this.loudFrames = 0;
            }
          }
        }, 55);
      } catch {
        // SpeechRecognition can still run even if explicit Analyser mic is declined
      }
    }

    this.setState("listening");
    return true;
  }

  stop() {
    this.state = "off";
    this.onStateChange("off");
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.vadTimer) {
      clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    this.stopRecognitionOnly();
    this.mediaStream?.getTracks().forEach((t) => t.stop());
    this.mediaStream = null;
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
  }

  private stopRecognitionOnly() {
    try {
      if (this.recognition) {
        this.recognition.onend = null;
        this.recognition.stop();
        this.recognition = null;
      }
    } catch {
      // Ignore
    }
  }

  private ensureRecognitionRunning() {
    if (this.state !== "listening") return;
    if (this.recognition) return;

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      const rec = new SpeechRec();
      rec.lang = "en-US";
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (ev) => {
        let interim = "";
        let finalText = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const item = ev.results[i];
          const text = item[0]?.transcript || "";
          if (item.isFinal) finalText += text + " ";
          else interim += text;
        }

        if (interim.trim()) {
          if (this.state === "speaking") {
            this.onBargeIn();
            this.setState("listening");
          }
          this.onInterim(interim.trim());
        }

        if (finalText.trim()) {
          this.onInterim("");
          this.setState("processing");
          this.onFinalUtterance(finalText.trim());
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          this.stop();
        }
      };

      rec.onend = () => {
        this.recognition = null;
        if (this.state === "listening") {
          this.restartTimer = setTimeout(() => {
            this.ensureRecognitionRunning();
          }, 180);
        }
      };

      this.recognition = rec;
      rec.start();
    } catch {
      this.recognition = null;
    }
  }
}
