import React, { useEffect, useRef } from 'react';

interface FireworksOverlayProps {
  /** Starts one celebration show whenever this flips to true. */
  active: boolean;
  /** How long new rockets keep launching (particles finish on their own). */
  durationMs?: number;
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
}

/**
 * Lightweight canvas fireworks for success moments (e.g. a completed P2P
 * trade). Purely decorative: it never captures taps and respects the OS
 * "reduce motion" preference.
 */
export const FireworksOverlay: React.FC<FireworksOverlayProps> = ({
  active,
  durationMs = 3200,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const colors = ['#F0B90B', '#FFD87F', '#3FE397', '#00C77E', '#FFFFFF', '#FF6B6B', '#7DD3FC'];
    const rand = (min: number, max: number) => min + Math.random() * (max - min);
    const pickColor = () => colors[Math.floor(Math.random() * colors.length)];

    const particles: Particle[] = [];
    const rockets: Rocket[] = [];
    let stopped = false;
    let rafId = 0;
    let lastLaunch = 0;

    const launchRocket = () => {
      rockets.push({
        x: rand(width * 0.18, width * 0.82),
        y: height + 6,
        vx: rand(-0.5, 0.5),
        vy: -rand(9.5, 13),
        targetY: rand(height * 0.14, height * 0.42),
        color: pickColor(),
      });
    };

    const explode = (x: number, y: number, baseColor: string) => {
      const count = 44 + Math.floor(Math.random() * 18);
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + rand(-0.09, 0.09);
        const speed = rand(1.6, 5.4);
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: rand(48, 84),
          color: Math.random() < 0.4 ? baseColor : pickColor(),
          size: rand(1.1, 2.4),
        });
      }
    };

    const start = performance.now();
    let prev = start;

    const frame = (now: number) => {
      if (stopped) return;
      const dt = Math.min(32, now - prev) / 16.6667;
      prev = now;
      const elapsed = now - start;

      if (elapsed < durationMs - 700 && now - lastLaunch > 320) {
        lastLaunch = now;
        launchRocket();
      }

      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      for (let i = rockets.length - 1; i >= 0; i -= 1) {
        const r = rockets[i];
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy += 0.12 * dt;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
        if (r.y <= r.targetY || r.vy >= 0) {
          explode(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.982;
        p.vy = p.vy * 0.982 + 0.05 * dt;
        const t = p.life / p.maxLife;
        if (t >= 1) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - t * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (elapsed < durationMs || particles.length > 0 || rockets.length > 0) {
        rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active, durationMs]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-[55] h-full w-full ${className}`}
    />
  );
};
