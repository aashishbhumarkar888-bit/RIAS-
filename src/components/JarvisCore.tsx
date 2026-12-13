"use client";

import { useEffect, useRef, useState } from "react";
import {
  CopyPlus,
  Mic,
  MicOff,
  Palette,
  RotateCcw,
  Sparkles,
  Terminal,
} from "lucide-react";
import { COLOR_PRESETS, useJarvis } from "./JarvisContext";

interface Node3D {
  x: number;
  y: number;
  z: number;
  shell: number;
  size: number;
  phase: number;
}

interface ProjectedNode {
  sx: number;
  sy: number;
  z: number;
  scale: number;
  shell: number;
  size: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [255, 170, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, alpha))})`;
}

function buildFibonacciSphere(count: number, shell: number, radius: number): Node3D[] {
  const nodes: Node3D[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    nodes.push({
      x: Math.cos(theta) * r * radius,
      y: y * radius,
      z: Math.sin(theta) * r * radius,
      shell,
      size: shell === 0 ? 1.5 : shell === 1 ? 1.8 : 2.1,
      phase: i * 0.37,
    });
  }
  return nodes;
}

function rotate3D(
  x: number,
  y: number,
  z: number,
  ax: number,
  ay: number,
  az: number
): [number, number, number] {
  // Rotate X
  const cy = Math.cos(ax);
  const sy = Math.sin(ax);
  const y1 = y * cy - z * sy;
  const z1 = y * sy + z * cy;
  // Rotate Y
  const cx = Math.cos(ay);
  const sx = Math.sin(ay);
  const x2 = x * cx + z1 * sx;
  const z2 = -x * sx + z1 * cx;
  // Rotate Z
  const cz = Math.cos(az);
  const sz = Math.sin(az);
  const x3 = x2 * cz - y1 * sz;
  const y3 = x2 * sz + y1 * cz;
  return [x3, y3, z2];
}

export function JarvisCore({ compact = false }: { compact?: boolean }) {
  const {
    coreColor,
    colorLabel,
    circleCount,
    gojoPhase,
    isRoasting,
    activeToolLabel,
    lastCommandLog,
    setColor,
    setCircleCount,
    multiplyCircles,
    triggerGojoHollowPurple,
    resetCore,
    runCommand,
  } = useJarvis();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [commandInput, setCommandInput] = useState("");
  const [listening, setListening] = useState(false);
  const convergeStartRef = useRef<number>(0);
  const purpleStartRef = useRef<number>(0);

  useEffect(() => {
    if (gojoPhase === "converging") {
      convergeStartRef.current = performance.now();
    } else if (gojoPhase === "hollow_purple") {
      purpleStartRef.current = performance.now();
    }
  }, [gojoPhase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Multi-shell 3D volumetric holographic sphere matching Age of Ultron J.A.R.V.I.S.
    const nodes: Node3D[] = [
      ...buildFibonacciSphere(55, 0, 0.52),
      ...buildFibonacciSphere(85, 1, 0.78),
      ...buildFibonacciSphere(115, 2, 1.0),
    ];

    let rafId = 0;
    let tick = 0;

    function drawVolumetricSphere(
      cx: number,
      cy: number,
      baseR: number,
      rgb: [number, number, number],
      t: number,
      intensity: number,
      innerCoreCount: number,
      mode: "normal" | "blue_pull" | "red_push" | "hollow_void"
    ) {
      if (!ctx) return;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      // 1. Deep volumetric halo glow
      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.1, cx, cy, baseR * 1.48);
      halo.addColorStop(0, rgba([255, 248, 220], 0.24 * intensity));
      halo.addColorStop(0.28, rgba(rgb, 0.26 * intensity));
      halo.addColorStop(0.68, rgba(rgb, 0.1 * intensity));
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.48, 0, Math.PI * 2);
      ctx.fill();

      // 2. 3D tilted holographic data wedges & gyroscope arc plates (signature Ultron/Jarvis look)
      const planes = [
        { tiltX: 0.35, tiltY: 0.2, speed: 0.011, rMul: 1.06, segs: 5, width: 2.2 },
        { tiltX: -0.62, tiltY: 0.48, speed: -0.015, rMul: 0.94, segs: 4, width: 1.8 },
        { tiltX: 0.92, tiltY: -0.35, speed: 0.019, rMul: 0.82, segs: 6, width: 1.4 },
        { tiltX: -0.18, tiltY: -0.78, speed: -0.009, rMul: 1.15, segs: 3, width: 2.5 },
        { tiltX: 0.54, tiltY: 0.86, speed: 0.014, rMul: 0.66, segs: 5, width: 1.5 },
        { tiltX: -0.84, tiltY: 0.14, speed: -0.018, rMul: 1.22, segs: 7, width: 1.1 },
      ];

      // Radial holographic projection rays like Age of Ultron neural sphere
      ctx.strokeStyle = rgba(rgb, 0.14 * intensity);
      ctx.lineWidth = 0.85;
      for (let ray = 0; ray < 18; ray++) {
        const a = t * 0.003 + (ray * Math.PI * 2) / 18;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * baseR * 0.28, cy + Math.sin(a) * baseR * 0.28);
        ctx.lineTo(cx + Math.cos(a) * baseR * 1.24, cy + Math.sin(a) * baseR * 1.24);
        ctx.stroke();
      }

      for (let pIdx = 0; pIdx < planes.length; pIdx++) {
        const p = planes[pIdx];
        const rot = t * p.speed * (isRoasting ? 2.4 : 1);
        const r = baseR * p.rMul;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(p.tiltY + rot * 0.25);
        ctx.scale(1, Math.cos(p.tiltX + Math.sin(t * 0.006 + pIdx) * 0.2));

        // Translucent telemetry sector wedge (like the top-right radar slice in the photo)
        const wedgeStart = rot + pIdx * 1.3;
        const wedgeSpan = 0.65;
        ctx.fillStyle = rgba(rgb, 0.085 * intensity);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r * 0.98, wedgeStart, wedgeStart + wedgeSpan);
        ctx.closePath();
        ctx.fill();

        // Segmented glowing gyro arcs
        ctx.strokeStyle = rgba(rgb, 0.58 * intensity);
        ctx.lineWidth = p.width;
        const step = (Math.PI * 2) / p.segs;
        for (let s = 0; s < p.segs; s++) {
          const a0 = rot + s * step;
          ctx.beginPath();
          ctx.arc(0, 0, r, a0, a0 + step * 0.62);
          ctx.stroke();
        }

        // Radial calibration ticks on outer ring
        ctx.strokeStyle = rgba([255, 250, 230], 0.38 * intensity);
        ctx.lineWidth = 1;
        for (let k = 0; k < 24; k++) {
          if (k % 3 === 0) continue;
          const a = rot * 0.6 + (k * Math.PI * 2) / 24;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (r * 0.91), Math.sin(a) * (r * 0.91));
          ctx.lineTo(Math.cos(a) * (r * 0.99), Math.sin(a) * (r * 0.99));
          ctx.stroke();
        }

        ctx.restore();
      }

      // 3. Project 3D Fibonacci neural point cloud & synaptic filaments
      const fov = 420;
      const speedMult = isRoasting ? 2.6 : 1;
      const projected: ProjectedNode[] = [];

      for (const n of nodes) {
        const ax = t * 0.0045 * speedMult * (n.shell % 2 === 0 ? 1 : -1.2);
        const ay = t * 0.0072 * speedMult + n.shell * 0.7;
        const az = t * 0.0028 * speedMult;

        let radialPulse = 1 + Math.sin(t * 0.04 + n.phase) * 0.03;
        if (mode === "blue_pull") {
          radialPulse = 0.76 + (1 - ((t * 0.025 + n.phase) % 1)) * 0.42;
        } else if (mode === "red_push") {
          radialPulse = 0.8 + ((t * 0.03 + n.phase) % 1) * 0.45;
        }

        const [rx, ry, rz] = rotate3D(
          n.x * baseR * radialPulse,
          n.y * baseR * radialPulse,
          n.z * baseR * radialPulse,
          ax,
          ay,
          az
        );
        const scale = fov / (fov + rz + baseR * 0.35);
        projected.push({
          sx: cx + rx * scale,
          sy: cy + ry * scale,
          z: rz,
          scale,
          shell: n.shell,
          size: n.size,
        });
      }

      // Synaptic web filaments between spatially close projected nodes
      ctx.lineWidth = 0.75;
      const maxDistSq = (baseR * 0.32) ** 2;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        let links = 0;
        for (let j = i + 1; j < projected.length && links < 3; j++) {
          const b = projected[j];
          if (Math.abs(a.shell - b.shell) > 1) continue;
          const dx = a.sx - b.sx;
          const dy = a.sy - b.sy;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDistSq) {
            const alpha = (1 - d2 / maxDistSq) * 0.32 * intensity * a.scale;
            ctx.strokeStyle = rgba(rgb, alpha);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
            links++;
          }
        }
      }

      // Glowing neural point nodes
      for (const p of projected) {
        const depthAlpha = Math.max(0.18, Math.min(1, p.scale * 0.85)) * intensity;
        ctx.fillStyle =
          p.z < 0
            ? rgba([255, 250, 235], depthAlpha * 0.9)
            : rgba(rgb, depthAlpha * 0.75);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.8, p.size * p.scale), 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Outer boundary energy flare & concentric reticle circles
      ctx.strokeStyle = rgba(rgb, 0.35 * intensity);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.16, 0, Math.PI * 2);
      ctx.stroke();

      // 5. Central Hollow Reactor Core(s) — supports multiplying 1x..6x!
      const corePositions: Array<{ x: number; y: number }> = [];
      if (innerCoreCount === 1) {
        corePositions.push({ x: cx, y: cy });
      } else {
        const orbitR = baseR * (innerCoreCount <= 3 ? 0.34 : 0.4);
        for (let k = 0; k < innerCoreCount; k++) {
          const a = (Math.PI * 2 * k) / innerCoreCount + t * 0.02;
          corePositions.push({
            x: cx + Math.cos(a) * orbitR,
            y: cy + Math.sin(a) * orbitR,
          });
        }
        // Energy beams linking multiplied hollow cores
        ctx.strokeStyle = rgba([255, 245, 220], 0.6 * intensity);
        ctx.lineWidth = 1.4;
        for (let k = 0; k < corePositions.length; k++) {
          const next = corePositions[(k + 1) % corePositions.length];
          ctx.beginPath();
          ctx.moveTo(corePositions[k].x, corePositions[k].y);
          ctx.lineTo(next.x, next.y);
          ctx.stroke();
        }
      }

      const hollowR =
        innerCoreCount === 1
          ? baseR * 0.21
          : baseR * (innerCoreCount <= 3 ? 0.135 : 0.105);

      for (const pos of corePositions) {
        // Refined holographic core bloom (crisp rings without washing out inner mesh)
        const coreGlow = ctx.createRadialGradient(
          pos.x,
          pos.y,
          hollowR * 0.55,
          pos.x,
          pos.y,
          hollowR * 1.9
        );
        coreGlow.addColorStop(0, "rgba(0,0,0,0)");
        coreGlow.addColorStop(0.45, rgba([255, 252, 235], 0.52 * intensity));
        coreGlow.addColorStop(0.7, rgba(rgb, 0.45 * intensity));
        coreGlow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = coreGlow;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR * 1.9, 0, Math.PI * 2);
        ctx.fill();

        // Dark hollow singularity center
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = mode === "hollow_void" ? "#05010d" : "#03060f";
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR * 0.64, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Double white-hot hollow ring + rotating inner gyro arcs
        ctx.strokeStyle = rgba([255, 252, 240], 0.88);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = rgba(rgb, 0.92);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR * 1.28, t * 0.03, t * 0.03 + Math.PI * 1.4);
        ctx.stroke();

        ctx.strokeStyle = rgba(rgb, 0.65);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR * 0.8, -t * 0.04, -t * 0.04 + Math.PI * 1.15);
        ctx.stroke();
      }

      if (mode === "hollow_void") {
        // Crackling imaginary purple lightning filaments
        ctx.strokeStyle = "rgba(240, 171, 252, 0.92)";
        ctx.lineWidth = 1.8;
        for (let l = 0; l < 6; l++) {
          const a = t * 0.13 + (l * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * baseR * 0.25, cy + Math.sin(a) * baseR * 0.25);
          ctx.lineTo(
            cx + Math.cos(a + 0.18) * baseR * 0.72,
            cy + Math.sin(a + 0.18) * baseR * 0.72
          );
          ctx.lineTo(
            cx + Math.cos(a - 0.06) * baseR * 1.18,
            cy + Math.sin(a - 0.06) * baseR * 1.18
          );
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    function render(now: number) {
      if (!canvas || !ctx) return;
      tick += 1;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const sphereRadius = Math.min(w, h) * 0.36;

      if (gojoPhase === "converging") {
        const elapsed = Math.min(1, (now - convergeStartRef.current) / 2600);
        const ease = elapsed * elapsed * (3 - 2 * elapsed);
        const sep = (1 - ease) * Math.min(145, w * 0.27);
        const spin = elapsed * Math.PI * 2.5;

        const blueX = cx - Math.cos(spin) * sep;
        const blueY = cy - Math.sin(spin) * sep * 0.38;
        const redX = cx + Math.cos(spin) * sep;
        const redY = cy + Math.sin(spin) * sep * 0.38;

        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const tether = ctx.createLinearGradient(blueX, blueY, redX, redY);
        tether.addColorStop(0, "rgba(0, 180, 255, 0.9)");
        tether.addColorStop(0.5, "rgba(192, 132, 252, 0.95)");
        tether.addColorStop(1, "rgba(255, 30, 66, 0.9)");
        ctx.strokeStyle = tether;
        ctx.lineWidth = 2 + ease * 5;
        ctx.beginPath();
        ctx.moveTo(blueX, blueY);
        ctx.lineTo(redX, redY);
        ctx.stroke();
        ctx.restore();

        drawVolumetricSphere(
          blueX,
          blueY,
          sphereRadius * 0.62,
          [0, 180, 255],
          tick,
          1.2,
          1,
          "blue_pull"
        );
        drawVolumetricSphere(
          redX,
          redY,
          sphereRadius * 0.62,
          [255, 34, 68],
          tick,
          1.2,
          1,
          "red_push"
        );

        if (elapsed > 0.85) {
          const flashAlpha = (elapsed - 0.85) / 0.15;
          const flash = ctx.createRadialGradient(cx, cy, 4, cx, cy, sphereRadius * 1.4);
          flash.addColorStop(0, `rgba(255,255,255,${flashAlpha * 0.95})`);
          flash.addColorStop(0.4, `rgba(192,132,252,${flashAlpha * 0.7})`);
          flash.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = flash;
          ctx.beginPath();
          ctx.arc(cx, cy, sphereRadius * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (gojoPhase === "hollow_purple") {
        const sinceFusion = (now - purpleStartRef.current) / 1000;
        if (sinceFusion < 1.2) {
          const shockR = sphereRadius * 0.4 + sinceFusion * sphereRadius * 1.8;
          ctx.strokeStyle = `rgba(232, 121, 249, ${Math.max(0, 1 - sinceFusion)})`;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(cx, cy, shockR, 0, Math.PI * 2);
          ctx.stroke();
        }
        drawVolumetricSphere(
          cx,
          cy,
          sphereRadius * 1.06,
          [168, 85, 247],
          tick,
          1.4,
          1,
          "hollow_void"
        );
      } else {
        drawVolumetricSphere(
          cx,
          cy,
          sphereRadius,
          hexToRgb(coreColor),
          tick,
          isRoasting ? 1.45 : 1.1,
          circleCount,
          "normal"
        );
      }

      rafId = requestAnimationFrame(render);
    }

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [circleCount, coreColor, gojoPhase, isRoasting]);

  function handleCommandSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!commandInput.trim()) return;
    runCommand(commandInput);
    setCommandInput("");
  }

  function handleVoiceTrigger() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      runCommand("voice unavailable — type color below");
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "en-US";
      rec.interimResults = false;
      setListening(true);
      rec.onresult = (ev) => {
        const transcript = ev.results[0]?.[0]?.transcript || "";
        if (transcript) {
          setCommandInput(transcript);
          runCommand(transcript);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  }

  return (
    <div className="relative rounded-3xl border border-white/15 bg-[#040711]/90 p-4 sm:p-5 backdrop-blur-xl shadow-[0_0_65px_rgba(var(--jarvis-rgb),0.18)]">
      {/* HUD Corner Reticles */}
      <span
        className="pointer-events-none absolute top-2 left-2 h-4 w-4 border-t-2 border-l-2 rounded-tl"
        style={{ borderColor: coreColor }}
      />
      <span
        className="pointer-events-none absolute top-2 right-2 h-4 w-4 border-t-2 border-r-2 rounded-tr"
        style={{ borderColor: coreColor }}
      />
      <span
        className="pointer-events-none absolute bottom-2 left-2 h-4 w-4 border-b-2 border-l-2 rounded-bl"
        style={{ borderColor: coreColor }}
      />
      <span
        className="pointer-events-none absolute bottom-2 right-2 h-4 w-4 border-b-2 border-r-2 rounded-br"
        style={{ borderColor: coreColor }}
      />

      {/* Telemetry Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-[11px] font-mono">
        <div className="flex items-center gap-2 text-zinc-300">
          <span
            className="h-2 w-2 rounded-full animate-pulse"
            style={{ backgroundColor: coreColor }}
          />
          <span>
            RIAS.CORE:{" "}
            <strong style={{ color: coreColor }}>{colorLabel.toUpperCase()}</strong>
          </span>
          <span className="text-zinc-600">|</span>
          <span>
            HOLLOW CORES: <strong className="text-white">{circleCount}×</strong>
          </span>
          {activeToolLabel && (
            <>
              <span className="text-zinc-600">|</span>
              <span className="text-emerald-300 animate-pulse">
                EXEC: {activeToolLabel}
              </span>
            </>
          )}
        </div>

        <span className="text-zinc-400 truncate max-w-md">{lastCommandLog}</span>
      </div>

      {/* 3D Holographic Sphere Stage */}
      <div className="relative my-2 flex items-center justify-center">
        <canvas
          ref={canvasRef}
          className={`${
            compact ? "h-[240px] sm:h-[270px]" : "h-[300px] sm:h-[360px]"
          } w-full`}
        />

        {gojoPhase === "converging" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-6 text-[11px] font-mono font-bold tracking-widest">
            <span className="text-sky-400 drop-shadow">◀ LAPSE: BLUE</span>
            <span className="text-purple-300 animate-pulse">CONVERGING</span>
            <span className="text-rose-400 drop-shadow">REVERSAL: RED ▶</span>
          </div>
        )}
        {gojoPhase === "hollow_purple" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center text-xs font-mono font-bold tracking-[0.25em] text-fuchsia-300 drop-shadow">
            IMAGINARY TECHNIQUE: HOLLOW PURPLE
          </div>
        )}
      </div>

      {/* Sphere Controls */}
      <div className="space-y-2.5 border-t border-white/10 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {COLOR_PRESETS.map((preset) => {
              const active =
                coreColor.toLowerCase() === preset.hex.toLowerCase() &&
                gojoPhase === "idle";
              return (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => setColor(preset.hex, preset.label)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-mono transition cursor-pointer ${
                    active
                      ? "bg-white/15 text-white border-white/40"
                      : "border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: preset.hex,
                      boxShadow: `0 0 8px ${preset.hex}`,
                    }}
                  />
                  {preset.name.toUpperCase()}
                </button>
              );
            })}

            <label
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] font-mono text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
              title="Pick any color"
            >
              <Palette className="h-3 w-3" style={{ color: coreColor }} />
              ANY
              <input
                type="color"
                value={coreColor}
                onChange={(e) => setColor(e.target.value, e.target.value)}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={multiplyCircles}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[10px] font-mono font-semibold text-zinc-100 hover:bg-white/15 cursor-pointer"
            >
              <CopyPlus className="h-3 w-3" style={{ color: coreColor }} />
              Multiply ({circleCount}×)
            </button>

            <div className="hidden sm:flex items-center rounded-lg border border-white/10 bg-black/50 p-0.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCircleCount(n)}
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded transition cursor-pointer ${
                    circleCount === n && gojoPhase === "idle"
                      ? "bg-white/15 text-white font-bold"
                      : "text-zinc-500 hover:text-zinc-200"
                  }`}
                >
                  {n}×
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={triggerGojoHollowPurple}
              className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/50 bg-gradient-to-r from-sky-500/20 via-purple-600/30 to-rose-500/20 px-2.5 py-1 text-[10px] font-mono font-bold text-purple-200 shadow-[0_0_14px_rgba(168,85,247,0.35)] hover:brightness-125 cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-fuchsia-300" />
              Red + Blue → Hollow Purple
            </button>

            <button
              type="button"
              onClick={resetCore}
              title="Reset sphere"
              className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] p-1 text-zinc-400 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>

        <form onSubmit={handleCommandSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Terminal
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5"
              style={{ color: coreColor }}
            />
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder='Core command: "gold", "red", "blue", "white", "multiply 4", or "hollow purple"...'
              className="w-full rounded-xl border border-white/10 bg-black/55 pl-9 pr-3 py-1.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
            />
          </div>
          <button
            type="button"
            onClick={handleVoiceTrigger}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-mono transition cursor-pointer ${
              listening
                ? "border-rose-400 bg-rose-500/20 text-rose-200 animate-pulse"
                : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
            }`}
          >
            {listening ? (
              <MicOff className="h-3.5 w-3.5" />
            ) : (
              <Mic className="h-3.5 w-3.5" style={{ color: coreColor }} />
            )}
            <span className="hidden sm:inline">
              {listening ? "Listening..." : "Voice"}
            </span>
          </button>
          <button
            type="submit"
            className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-1.5 text-xs font-mono font-semibold text-white hover:bg-white/20 cursor-pointer"
          >
            Set Core
          </button>
        </form>
      </div>
    </div>
  );
}
