"use client";

import { useEffect, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { useJarvis } from "./JarvisContext";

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

function buildFibonacciSphere(
  count: number,
  shell: number,
  radius: number
): Node3D[] {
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
      size: shell === 0 ? 1.5 : shell === 1 ? 1.9 : 2.3,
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
  const cy = Math.cos(ax);
  const sy = Math.sin(ax);
  const y1 = y * cy - z * sy;
  const z1 = y * sy + z * cy;

  const cx = Math.cos(ay);
  const sx = Math.sin(ay);
  const x2 = x * cx + z1 * sx;
  const z2 = -x * sx + z1 * cx;

  const cz = Math.cos(az);
  const sz = Math.sin(az);
  const x3 = x2 * cz - y1 * sz;
  const y3 = x2 * sz + y1 * cz;
  return [x3, y3, z2];
}

export function RiasStageHero() {
  const {
    coreColor,
    circleCount,
    gojoPhase,
    isRoasting,
    vadState,
    isListening,
    isSpeaking,
    micLevel,
    voiceTranscript,
    voiceReply,
    startVoiceListening,
    stopVoiceListening,
    interruptVoice,
  } = useJarvis();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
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
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space" && window.scrollY < window.innerHeight * 0.6) {
        e.preventDefault();
        if (isListening) stopVoiceListening();
        else startVoiceListening();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isListening, startVoiceListening, stopVoiceListening]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const nodes: Node3D[] = [
      ...buildFibonacciSphere(65, 0, 0.5),
      ...buildFibonacciSphere(100, 1, 0.77),
      ...buildFibonacciSphere(135, 2, 1.0),
    ];

    let rafId = 0;
    let tick = 0;
    let smoothPx = 0;
    let smoothPy = 0;

    function drawSphere(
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

      const voiceBoost = isSpeaking
        ? 1 + Math.sin(t * 0.35) * 0.08
        : isListening
        ? 1 + Math.sin(t * 0.14) * 0.04
        : 1;
      const effectiveR = baseR * voiceBoost;

      const halo = ctx.createRadialGradient(
        cx,
        cy,
        effectiveR * 0.08,
        cx,
        cy,
        effectiveR * 1.55
      );
      halo.addColorStop(0, rgba([255, 248, 225], 0.22 * intensity));
      halo.addColorStop(0.28, rgba(rgb, 0.25 * intensity));
      halo.addColorStop(0.66, rgba(rgb, 0.09 * intensity));
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, effectiveR * 1.55, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = rgba(rgb, 0.13 * intensity);
      ctx.lineWidth = 0.85;
      for (let ray = 0; ray < 24; ray++) {
        const a = t * 0.0025 + (ray * Math.PI * 2) / 24;
        ctx.beginPath();
        ctx.moveTo(
          cx + Math.cos(a) * effectiveR * 0.26,
          cy + Math.sin(a) * effectiveR * 0.26
        );
        ctx.lineTo(
          cx + Math.cos(a) * effectiveR * 1.24,
          cy + Math.sin(a) * effectiveR * 1.24
        );
        ctx.stroke();
      }

      const planes = [
        { tiltX: 0.35, tiltY: 0.2, speed: 0.01, rMul: 1.06, segs: 5, width: 2.2 },
        { tiltX: -0.62, tiltY: 0.48, speed: -0.014, rMul: 0.94, segs: 4, width: 1.8 },
        { tiltX: 0.92, tiltY: -0.35, speed: 0.018, rMul: 0.82, segs: 6, width: 1.4 },
        { tiltX: -0.18, tiltY: -0.78, speed: -0.008, rMul: 1.15, segs: 3, width: 2.4 },
        { tiltX: 0.54, tiltY: 0.86, speed: 0.013, rMul: 0.66, segs: 5, width: 1.5 },
        { tiltX: -0.84, tiltY: 0.14, speed: -0.016, rMul: 1.22, segs: 7, width: 1.1 },
      ];

      const speedMult = isRoasting || isListening || isSpeaking ? 2.1 : 1;

      for (let pIdx = 0; pIdx < planes.length; pIdx++) {
        const p = planes[pIdx];
        const rot = t * p.speed * speedMult;
        const r = effectiveR * p.rMul;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(p.tiltY + rot * 0.25 + smoothPx * 0.18);
        ctx.scale(
          1,
          Math.cos(p.tiltX + Math.sin(t * 0.006 + pIdx) * 0.2 + smoothPy * 0.2)
        );

        const wedgeStart = rot + pIdx * 1.3;
        ctx.fillStyle = rgba(rgb, 0.08 * intensity);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r * 0.98, wedgeStart, wedgeStart + 0.65);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = rgba(rgb, 0.56 * intensity);
        ctx.lineWidth = p.width;
        const step = (Math.PI * 2) / p.segs;
        for (let s = 0; s < p.segs; s++) {
          const a0 = rot + s * step;
          ctx.beginPath();
          ctx.arc(0, 0, r, a0, a0 + step * 0.62);
          ctx.stroke();
        }

        ctx.strokeStyle = rgba([255, 250, 230], 0.36 * intensity);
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

      const fov = 520;
      const projected: ProjectedNode[] = [];

      for (const n of nodes) {
        const ax =
          t * 0.004 * speedMult * (n.shell % 2 === 0 ? 1 : -1.2) +
          smoothPy * 0.45;
        const ay =
          t * 0.0068 * speedMult + n.shell * 0.7 + smoothPx * 0.45;
        const az = t * 0.0025 * speedMult;

        let radialPulse = 1 + Math.sin(t * 0.035 + n.phase) * 0.03;
        if (mode === "blue_pull") {
          radialPulse = 0.76 + (1 - ((t * 0.025 + n.phase) % 1)) * 0.42;
        } else if (mode === "red_push") {
          radialPulse = 0.8 + ((t * 0.03 + n.phase) % 1) * 0.45;
        }

        const [rx, ry, rz] = rotate3D(
          n.x * effectiveR * radialPulse,
          n.y * effectiveR * radialPulse,
          n.z * effectiveR * radialPulse,
          ax,
          ay,
          az
        );
        const scale = fov / (fov + rz + effectiveR * 0.35);
        projected.push({
          sx: cx + rx * scale,
          sy: cy + ry * scale,
          z: rz,
          scale,
          shell: n.shell,
          size: n.size,
        });
      }

      ctx.lineWidth = 0.8;
      const maxDistSq = (effectiveR * 0.3) ** 2;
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
            const alpha = (1 - d2 / maxDistSq) * 0.34 * intensity * a.scale;
            ctx.strokeStyle = rgba(rgb, alpha);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
            links++;
          }
        }
      }

      for (const p of projected) {
        const depthAlpha = Math.max(0.18, Math.min(1, p.scale * 0.85)) * intensity;
        ctx.fillStyle =
          p.z < 0
            ? rgba([255, 250, 235], depthAlpha * 0.9)
            : rgba(rgb, depthAlpha * 0.75);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.9, p.size * p.scale), 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = rgba(rgb, 0.35 * intensity);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, effectiveR * 1.16, 0, Math.PI * 2);
      ctx.stroke();

      const corePositions: Array<{ x: number; y: number }> = [];
      if (innerCoreCount === 1) {
        corePositions.push({ x: cx, y: cy });
      } else {
        const orbitR = effectiveR * (innerCoreCount <= 3 ? 0.34 : 0.4);
        for (let k = 0; k < innerCoreCount; k++) {
          const a = (Math.PI * 2 * k) / innerCoreCount + t * 0.02;
          corePositions.push({
            x: cx + Math.cos(a) * orbitR,
            y: cy + Math.sin(a) * orbitR,
          });
        }
        ctx.strokeStyle = rgba([255, 245, 220], 0.55 * intensity);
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
          ? effectiveR * 0.2
          : effectiveR * (innerCoreCount <= 3 ? 0.13 : 0.1);

      for (const pos of corePositions) {
        const coreGlow = ctx.createRadialGradient(
          pos.x,
          pos.y,
          hollowR * 0.55,
          pos.x,
          pos.y,
          hollowR * 1.9
        );
        coreGlow.addColorStop(0, "rgba(0,0,0,0)");
        coreGlow.addColorStop(0.45, rgba([255, 252, 235], 0.5 * intensity));
        coreGlow.addColorStop(0.7, rgba(rgb, 0.44 * intensity));
        coreGlow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = coreGlow;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR * 1.9, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = mode === "hollow_void" ? "#04010c" : "#02040a";
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR * 0.64, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = rgba([255, 252, 240], 0.88);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, hollowR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = rgba(rgb, 0.92);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(
          pos.x,
          pos.y,
          hollowR * 1.28,
          t * 0.03,
          t * 0.03 + Math.PI * 1.4
        );
        ctx.stroke();

        ctx.strokeStyle = rgba(rgb, 0.65);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(
          pos.x,
          pos.y,
          hollowR * 0.8,
          -t * 0.04,
          -t * 0.04 + Math.PI * 1.15
        );
        ctx.stroke();
      }

      if (mode === "hollow_void") {
        ctx.strokeStyle = "rgba(240, 171, 252, 0.92)";
        ctx.lineWidth = 1.8;
        for (let l = 0; l < 6; l++) {
          const a = t * 0.13 + (l * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(
            cx + Math.cos(a) * effectiveR * 0.25,
            cy + Math.sin(a) * effectiveR * 0.25
          );
          ctx.lineTo(
            cx + Math.cos(a + 0.18) * effectiveR * 0.72,
            cy + Math.sin(a + 0.18) * effectiveR * 0.72
          );
          ctx.lineTo(
            cx + Math.cos(a - 0.06) * effectiveR * 1.18,
            cy + Math.sin(a - 0.06) * effectiveR * 1.18
          );
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    function render(now: number) {
      if (!canvas || !ctx) return;
      tick += 1;
      smoothPx += (pointerRef.current.x - smoothPx) * 0.06;
      smoothPy += (pointerRef.current.y - smoothPy) * 0.06;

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
      const sphereRadius = Math.min(w, h) * 0.34;

      if (gojoPhase === "converging") {
        const elapsed = Math.min(1, (now - convergeStartRef.current) / 2600);
        const ease = elapsed * elapsed * (3 - 2 * elapsed);
        const sep = (1 - ease) * Math.min(200, w * 0.24);
        const spin = elapsed * Math.PI * 2.5;

        const blueX = cx - Math.cos(spin) * sep;
        const blueY = cy - Math.sin(spin) * sep * 0.35;
        const redX = cx + Math.cos(spin) * sep;
        const redY = cy + Math.sin(spin) * sep * 0.35;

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

        drawSphere(
          blueX,
          blueY,
          sphereRadius * 0.62,
          [0, 180, 255],
          tick,
          1.2,
          1,
          "blue_pull"
        );
        drawSphere(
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
          const flash = ctx.createRadialGradient(
            cx,
            cy,
            4,
            cx,
            cy,
            sphereRadius * 1.4
          );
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
        drawSphere(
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
        drawSphere(
          cx,
          cy,
          sphereRadius,
          hexToRgb(coreColor),
          tick,
          isRoasting || isListening || isSpeaking ? 1.42 : 1.12,
          circleCount,
          "normal"
        );
      }

      rafId = requestAnimationFrame(render);
    }

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [circleCount, coreColor, gojoPhase, isListening, isRoasting, isSpeaking]);

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    pointerRef.current = { x: nx, y: ny };
  }

  function handlePointerLeave() {
    pointerRef.current = { x: 0, y: 0 };
  }

  function handleSphereClick(e: React.MouseEvent<HTMLElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    if (isSpeaking || vadState === "processing") {
      interruptVoice();
      startVoiceListening();
      return;
    }
    if (isListening) stopVoiceListening();
    else startVoiceListening();
  }

  function scrollToDeck() {
    const el = document.getElementById("command-deck");
    el?.scrollIntoView({ behavior: "smooth" });
  }

  const activeSubtitle = isSpeaking && voiceReply
    ? voiceReply
    : vadState === "processing"
    ? "THINKING..."
    : isListening
    ? voiceTranscript
      ? `"${voiceTranscript}"`
      : `LISTENING${micLevel > 0.03 ? " •••" : "..."}`
    : "";

  return (
    <section
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleSphereClick}
      title="Click sphere or press Space to speak to RIAS"
      className="relative h-screen w-full overflow-hidden bg-[#02040a] flex items-center justify-center select-none cursor-pointer"
    >
      <canvas ref={canvasRef} className="h-full w-full block" />

      {/* Whisper-quiet voice subtitle ONLY when actively listening/speaking */}
      {activeSubtitle && (
        <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 max-w-xl px-4 text-center">
          <p
            className="text-xs font-mono tracking-wide opacity-80"
            style={{ color: coreColor }}
          >
            {activeSubtitle}
          </p>
        </div>
      )}

      {/* Whisper-quiet scroll cue at the bottom edge */}
      <button
        type="button"
        onClick={scrollToDeck}
        aria-label="Scroll down to RIAS Command Deck"
        className="group absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 opacity-20 hover:opacity-80 transition-opacity duration-300 cursor-pointer"
      >
        <ChevronDown
          className="h-4 w-4 animate-bounce"
          style={{ color: coreColor }}
        />
      </button>
    </section>
  );
}
