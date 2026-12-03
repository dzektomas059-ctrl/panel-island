import React, { useEffect, useRef } from 'react';
import type { CharacterReaction } from '../types/island';

interface LiquidEdgeCanvasProps {
  width: number;
  height?: number;
  accentColor: string;
  isPlaying: boolean;
  isRainy: boolean;
  isExpanded: boolean;
  reaction: CharacterReaction;
  enabled: boolean;
  holidayGarland?: boolean;
  holidaySnow?: boolean;
  hoverPoint: { x: number; y: number; active: boolean };
  isLightTheme?: boolean;
  className?: string;
}

interface Snowflake {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
}

export const LiquidEdgeCanvas: React.FC<LiquidEdgeCanvasProps> = ({
  width,
  height = 24,
  accentColor,
  isPlaying,
  isRainy,
  isExpanded,
  reaction,
  enabled,
  holidayGarland = false,
  holidaySnow = false,
  hoverPoint,
  isLightTheme = false,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    phase: 0,
    pullStrength: 0,
    pullX: width / 2,
    dropTimer: 0,
    flakes: Array.from({ length: 18 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1 + Math.random() * 1.6,
      speed: 0.35 + Math.random() * 0.55,
      drift: (Math.random() - 0.5) * 0.4,
    })) as Snowflake[],
  });

  const propsRef = useRef({
    width,
    height,
    accentColor,
    isPlaying,
    isRainy,
    isExpanded,
    reaction,
    enabled,
    holidayGarland,
    holidaySnow,
    hoverPoint,
    isLightTheme,
  });
  propsRef.current = {
    width,
    height,
    accentColor,
    isPlaying,
    isRainy,
    isExpanded,
    reaction,
    enabled,
    holidayGarland,
    holidaySnow,
    hoverPoint,
    isLightTheme,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let running = true;

    const renderFrame = () => {
      const p = propsRef.current;
      const st = stateRef.current;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(100, p.width);
      const targetH = p.height;

      if (canvas.width !== Math.round(targetW * dpr) || canvas.height !== Math.round(targetH * dpr)) {
        canvas.width = Math.round(targetW * dpr);
        canvas.height = Math.round(targetH * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, targetW, targetH);

      const targetPull = p.hoverPoint.active ? 1 : 0;
      st.pullStrength += (targetPull - st.pullStrength) * 0.18;
      if (p.hoverPoint.active) {
        st.pullX += (p.hoverPoint.x - st.pullX) * 0.24;
      }

      const sleepSag = p.reaction === 'sleep' ? 2.5 : 0;

      // Liquid Ferrofluid Contour: attached directly at y = 0..2 so there is zero gap below the body.
      // When completely idle (no playback, no hover pull), draw NOTHING — no floating gray bar!
      if (p.enabled) {
        const margin = p.isExpanded ? 54 : 28;
        const spanW = Math.max(40, targetW - margin * 2);

        if (p.isPlaying) {
          // Animated organic music frequency wave hugging the bottom contour
          st.phase += 0.08;
          ctx.beginPath();
          const steps = Math.max(64, Math.floor(spanW / 3));
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const x = margin + t * spanW;
            const env = Math.pow(Math.sin(t * Math.PI), 0.75);
            const harmonic =
              Math.sin(t * 24 + st.phase * 2.1) * 0.65 +
              Math.sin(t * 42 - st.phase * 1.4) * 0.35;
            const amp = (2.6 + Math.sin(st.phase * 1.3 + t * 8) * 1.3) * env;
            const waveY = 3.5 + sleepSag + harmonic * amp + env * 3.5;
            if (i === 0) ctx.moveTo(x, waveY);
            else ctx.lineTo(x, waveY);
          }

          ctx.save();
          ctx.strokeStyle = p.accentColor || '#E11D64';
          ctx.globalAlpha = 0.24;
          ctx.lineWidth = 4.5;
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = p.accentColor || '#E11D64';
          ctx.lineWidth = 1.9;
          ctx.lineCap = 'round';
          ctx.stroke();
        } else if (st.pullStrength > 0.02 || sleepSag > 0) {
          // Ferrofluid organic bulge / droplet attached seamlessly to bottom casing edge (y = 0)
          const steps = 48;
          ctx.beginPath();
          ctx.moveTo(margin, 0);
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const x = margin + t * spanW;
            const dist = Math.abs(x - st.pullX);
            const env = Math.sin(t * Math.PI);
            const magnet = Math.exp(-(dist * dist) / (2 * 26 * 26)) * 11 * st.pullStrength * env;
            const y = Math.max(0.5, sleepSag * env + magnet);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(margin + spanW, 0);
          ctx.closePath();

          ctx.fillStyle = p.isLightTheme ? 'rgba(246, 247, 251, 0.96)' : 'rgba(8, 9, 12, 0.97)';
          ctx.fill();

          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const x = margin + t * spanW;
            const dist = Math.abs(x - st.pullX);
            const env = Math.sin(t * Math.PI);
            const magnet = Math.exp(-(dist * dist) / (2 * 26 * 26)) * 11 * st.pullStrength * env;
            const y = Math.max(0.5, sleepSag * env + magnet);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = p.isLightTheme ? 'rgba(15, 23, 42, 0.14)' : 'rgba(200, 220, 255, 0.14)';
          ctx.lineWidth = 1.25;
          ctx.lineCap = 'round';
          ctx.stroke();
        }

        // Rain micro-droplet detaching directly from bottom casing when collapsed & rainy
        if (p.isRainy && !p.isExpanded) {
          st.dropTimer += 1;
          if (st.dropTimer % 180 > 120) {
            const progress = ((st.dropTimer % 180) - 120) / 60;
            const dropX = targetW * 0.68;
            const dropY = 2 + progress * 15;
            const alpha = 1 - progress;
            ctx.beginPath();
            ctx.arc(dropX, dropY, 2.0 * (1 - progress * 0.3), 0, Math.PI * 2);
            ctx.fillStyle = `rgba(110, 135, 255, ${alpha * 0.8})`;
            ctx.fill();
          }
        }
      }

      // Holiday garland bulbs hugging the bottom border
      if (p.holidayGarland) {
        st.phase += 0.04;
        const colors = ['#EF4444', '#F5A623', '#22C55E', '#6E87FF', '#EC4899'];
        const count = Math.max(7, Math.floor(targetW / 28));
        for (let i = 0; i < count; i++) {
          const x = 18 + (i / (count - 1)) * (targetW - 36);
          const y = 3 + Math.sin((i / count) * Math.PI) * 3;
          const pulse = 0.55 + 0.45 * Math.sin(st.phase * 2.4 + i * 1.1);
          const col = colors[i % colors.length];
          ctx.beginPath();
          ctx.arc(x, y, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.globalAlpha = pulse;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.globalAlpha = pulse * 0.28;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // Holiday snow
      if (p.holidaySnow) {
        for (const f of st.flakes) {
          f.y += f.speed;
          f.x += f.drift;
          if (f.y > targetH) {
            f.y = 0;
            f.x = Math.random() * targetW;
          }
          if (f.x < 0) f.x = targetW;
          if (f.x > targetW) f.x = 0;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(242, 245, 251, 0.72)';
          ctx.fill();
        }
      }

      // Smart render sleep: stop RAF loop when completely idle!
      const needsContinuous =
        p.isPlaying ||
        (p.isRainy && !p.isExpanded) ||
        p.holidayGarland ||
        p.holidaySnow ||
        Math.abs(st.pullStrength - targetPull) > 0.015;

      if (needsContinuous && running) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        rafId = 0;
      }
    };

    renderFrame();
    return () => {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    width,
    height,
    accentColor,
    isPlaying,
    isRainy,
    isExpanded,
    reaction,
    enabled,
    holidayGarland,
    holidaySnow,
    hoverPoint.active,
    hoverPoint.x,
    isLightTheme,
  ]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="liquid-edge-canvas"
      style={{ width: `${width}px`, height: `${height}px` }}
      className={`pointer-events-none block mx-auto ${className}`}
    />
  );
};
