import React, { useEffect, useRef } from 'react';
import type { CharacterReaction } from '../types/island';

export interface IslandSurfaceProps {
  expanded: boolean;
  hidden?: boolean;
  peekingHide?: boolean;
  notchMode?: boolean;
  collapsedWidth: number;
  collapsedHeight: number;
  expandedWidth: number;
  expandedHeight: number;
  scalePct: number;
  isLightTheme: boolean;
  accentColor: string;
  isPlaying: boolean;
  isRainy: boolean;
  liquidEdgeEnabled: boolean;
  holidayGarland: boolean;
  reaction: CharacterReaction;
  pullTargetRef: React.MutableRefObject<{ active: boolean; strength: number; localX: number }>;
  wakeSurfaceRef?: React.MutableRefObject<() => void>;
  bodyHitRef: React.RefObject<HTMLDivElement | null>;
  onAnimatingChange?: (animating: boolean) => void;
  collapsedContent: React.ReactNode;
  expandedContent: React.ReactNode;
}

const COLLAPSED_EAR = 14;
const EXPANDED_EAR = 16;
const CANVAS_PAD_X = 48;
const CANVAS_PAD_BOTTOM = 44;
const WAVE_STEPS = 56;
const GARLAND_COLORS = ['#EF4444', '#F5A623', '#22C55E', '#6E87FF', '#EC4899'];

interface SpringVal {
  value: number;
  velocity: number;
}

function stepSpring(
  s: SpringVal,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
  posEps = 0.06,
  velEps = 0.22
): boolean {
  const force = (target - s.value) * stiffness;
  const accel = force - s.velocity * damping;
  s.velocity += accel * dt;
  s.value += s.velocity * dt;
  const settled = Math.abs(target - s.value) < posEps && Math.abs(s.velocity) < velEps;
  if (settled) {
    s.value = target;
    s.velocity = 0;
  }
  return !settled;
}

function computeBottomPoints(params: {
  centerX: number;
  w: number;
  h: number;
  r: number;
  ear: number;
  pullStrength: number;
  pullX: number;
  isPlaying: boolean;
  liquidEdgeEnabled: boolean;
  phase: number;
  sleepSag: number;
  outBuffer: Float64Array;
}) {
  const { centerX, w, h, r, ear, pullStrength, pullX, isPlaying, liquidEdgeEnabled, phase, sleepSag, outBuffer } = params;
  const clampedR = Math.min(r, w * 0.42, h * 0.48);
  const xLeftWall = centerX - w / 2;
  const xRightWall = centerX + w / 2;
  const xOuterLeft = xLeftWall - ear;
  const xOuterRight = xRightWall + ear;
  const xBotStart = xLeftWall + clampedR;
  const xBotEnd = xRightWall - clampedR;
  const span = Math.max(8, xBotEnd - xBotStart);
  const pullAmp = w < 480 ? 13 : 9;
  const sigma = w < 420 ? 34 : w < 600 ? 44 : 56;
  const pullCanvasX = xOuterLeft + pullX;

  const bottomPoints = outBuffer;
  for (let i = 0; i <= WAVE_STEPS; i++) {
    const t = i / WAVE_STEPS;
    const x = xBotStart + t * span;
    const env = Math.sin(t * Math.PI);

    let dy = 0;
    if (liquidEdgeEnabled) {
      if (isPlaying) {
        const waveEnv = Math.pow(env, 0.72);
        const harmonic =
          Math.sin(t * 24 + phase * 2.15) * 0.65 +
          Math.sin(t * 42 - phase * 1.45) * 0.35;
        dy += waveEnv * (3.0 + Math.sin(phase * 1.25 + t * 8) * 1.25 + harmonic * 2.8);
      }
      if (pullStrength > 0.005) {
        const dist = x - pullCanvasX;
        const bell = Math.exp(-(dist * dist) / (2 * sigma * sigma));
        dy += pullAmp * pullStrength * env * bell;
      }
      if (sleepSag > 0) {
        dy += sleepSag * env;
      }
    }

    bottomPoints[i * 2] = x;
    bottomPoints[i * 2 + 1] = h + dy;
  }

  return {
    clampedR,
    xOuterLeft,
    xLeftWall,
    xRightWall,
    xOuterRight,
    xBotStart,
    xBotEnd,
    bottomPoints,
  };
}

function traceBodyPath(
  ctx: CanvasRenderingContext2D,
  geo: ReturnType<typeof computeBottomPoints>,
  h: number,
  ear: number
): void {
  const { clampedR, xOuterLeft, xLeftWall, xRightWall, xOuterRight, xBotStart, xBotEnd, bottomPoints } = geo;
  const k = 0.45;
  const earStartCurveX = ear * 0.56;
  const earEndCurveY = ear * 0.44;

  ctx.beginPath();
  ctx.moveTo(xOuterLeft, 0);
  ctx.bezierCurveTo(xOuterLeft + earStartCurveX, 0, xLeftWall, earEndCurveY, xLeftWall, ear);
  ctx.lineTo(xLeftWall, h - clampedR);
  ctx.bezierCurveTo(
    xLeftWall,
    h - clampedR * k,
    xBotStart - clampedR * k,
    h,
    bottomPoints[0],
    bottomPoints[1]
  );

  for (let i = 1; i <= WAVE_STEPS; i++) {
    ctx.lineTo(bottomPoints[i * 2], bottomPoints[i * 2 + 1]);
  }

  ctx.bezierCurveTo(
    xBotEnd + clampedR * k,
    h,
    xRightWall,
    h - clampedR * k,
    xRightWall,
    h - clampedR
  );
  ctx.lineTo(xRightWall, ear);
  ctx.bezierCurveTo(xRightWall, earEndCurveY, xOuterRight - earStartCurveX, 0, xOuterRight, 0);
  ctx.closePath();
}

function traceBottomRimPath(
  ctx: CanvasRenderingContext2D,
  geo: ReturnType<typeof computeBottomPoints>,
  h: number,
  ear: number
): void {
  const { clampedR, xLeftWall, xRightWall, xBotStart, xBotEnd, bottomPoints } = geo;
  const k = 0.45;
  const wallTopY = Math.max(ear, h - clampedR - 8);

  ctx.beginPath();
  ctx.moveTo(xLeftWall, wallTopY);
  ctx.lineTo(xLeftWall, h - clampedR);
  ctx.bezierCurveTo(
    xLeftWall,
    h - clampedR * k,
    xBotStart - clampedR * k,
    h,
    bottomPoints[0],
    bottomPoints[1]
  );
  for (let i = 1; i <= WAVE_STEPS; i++) {
    ctx.lineTo(bottomPoints[i * 2], bottomPoints[i * 2 + 1]);
  }
  ctx.bezierCurveTo(
    xBotEnd + clampedR * k,
    h,
    xRightWall,
    h - clampedR * k,
    xRightWall,
    h - clampedR
  );
  ctx.lineTo(xRightWall, wallTopY);
}

const IslandSurfaceInner: React.FC<IslandSurfaceProps> = ({
  expanded,
  hidden = false,
  peekingHide = false,
  notchMode = false,
  collapsedWidth,
  collapsedHeight,
  expandedWidth,
  expandedHeight,
  scalePct,
  isLightTheme,
  accentColor,
  isPlaying,
  isRainy,
  liquidEdgeEnabled,
  holidayGarland,
  reaction,
  pullTargetRef,
  wakeSurfaceRef,
  bodyHitRef,
  onAnimatingChange,
  collapsedContent,
  expandedContent,
}) => {
  const stageW = Math.max(expandedWidth, collapsedWidth);
  const stageH = Math.max(expandedHeight, collapsedHeight);
  const canvasLogicalW = stageW + EXPANDED_EAR * 2 + CANVAS_PAD_X * 2;
  const canvasLogicalH = stageH + CANVAS_PAD_BOTTOM;

  const targetW = expanded ? expandedWidth : collapsedWidth;
  const targetH = expanded ? expandedHeight : collapsedHeight;
  const targetR = expanded ? 28 : Math.min(22, collapsedHeight / 2);

  const springRef = useRef({
    w: { value: targetW, velocity: 0 } as SpringVal,
    h: { value: targetH, velocity: 0 } as SpringVal,
    r: { value: targetR, velocity: 0 } as SpringVal,
    ear: { value: expanded ? EXPANDED_EAR : COLLAPSED_EAR, velocity: 0 } as SpringVal,
    morph: { value: expanded ? 1 : 0, velocity: 0 } as SpringVal,
    vis: { value: hidden ? 0 : 1, velocity: 0 } as SpringVal,
    peek: { value: !hidden && !expanded && peekingHide ? 1 : 0, velocity: 0 } as SpringVal,
    pullStrength: { value: 0, velocity: 0 } as SpringVal,
    pullX: { value: targetW / 2 + (expanded ? EXPANDED_EAR : COLLAPSED_EAR), velocity: 0 } as SpringVal,
    phase: 0,
    dropTimer: 0,
  });

  const targetRef = useRef({
    expanded,
    hidden,
    peekingHide,
    notchMode,
    collapsedWidth,
    collapsedHeight,
    expandedWidth,
    expandedHeight,
    stageW,
    stageH,
    canvasLogicalW,
    canvasLogicalH,
    scalePct,
    isPlaying,
    isRainy,
    liquidEdgeEnabled,
    holidayGarland,
    reaction,
    accentColor,
    isLightTheme,
  });
  targetRef.current = {
    expanded,
    hidden,
    peekingHide,
    notchMode,
    collapsedWidth,
    collapsedHeight,
    expandedWidth,
    expandedHeight,
    stageW,
    stageH,
    canvasLogicalW,
    canvasLogicalH,
    scalePct,
    isPlaying,
    isRainy,
    liquidEdgeEnabled,
    holidayGarland,
    reaction,
    accentColor,
    isLightTheme,
  };

  const onAnimatingChangeRef = useRef(onAnimatingChange);
  onAnimatingChangeRef.current = onAnimatingChange;
  const wasAnimatingRef = useRef(false);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clipRef = useRef<HTMLDivElement | null>(null);
  const collapsedLayerRef = useRef<HTMLDivElement | null>(null);
  const expandedLayerRef = useRef<HTMLDivElement | null>(null);
  const bottomPointsBufRef = useRef<Float64Array>(new Float64Array((WAVE_STEPS + 1) * 2));
  const prevGpuLayersRef = useRef<boolean | null>(null);

  const wakeLoopRef = useRef<() => void>(() => {});

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let mounted = true;

    const applyFrame = (dt: number) => {
      const cfg = targetRef.current;
      const st = springRef.current;
      const pullTarget = pullTargetRef.current;

      const tW = cfg.expanded ? cfg.expandedWidth : cfg.collapsedWidth;
      const tH = cfg.expanded ? cfg.expandedHeight : cfg.collapsedHeight;
      const tR = cfg.expanded ? 28 : Math.min(22, cfg.collapsedHeight / 2);
      const tEar = cfg.expanded ? EXPANDED_EAR : COLLAPSED_EAR;
      const tMorph = cfg.expanded ? 1 : 0;
      const tVis = cfg.hidden ? 0 : 1;
      const tPeek = !cfg.hidden && !cfg.expanded && cfg.peekingHide ? 1 : 0;

      const movingW = stepSpring(st.w, tW, 400, 34, dt);
      const movingH = stepSpring(st.h, tH, 400, 34, dt);
      const movingR = stepSpring(st.r, tR, 400, 34, dt);
      const movingEar = stepSpring(st.ear, tEar, 400, 34, dt);
      const movingMorph = stepSpring(st.morph, tMorph, 410, 35, dt, 0.003, 0.015);
      const movingVis = stepSpring(st.vis, tVis, 520, 38, dt, 0.004, 0.02);
      const movingPeek = stepSpring(st.peek, tPeek, 430, 34, dt, 0.004, 0.02);

      const targetPull = cfg.hidden ? 0 : pullTarget.active ? pullTarget.strength : 0;
      const movingPull = stepSpring(st.pullStrength, targetPull, 280, 24, dt, 0.005, 0.02);
      const targetPullX = pullTarget.active ? pullTarget.localX : st.w.value / 2 + st.ear.value;
      const movingPullX = stepSpring(st.pullX, targetPullX, 340, 26, dt);

      const isAnimating = movingW || movingH || movingR || movingEar || movingMorph || movingVis || movingPeek;
      if (isAnimating !== wasAnimatingRef.current) {
        wasAnimatingRef.current = isAnimating;
        onAnimatingChangeRef.current?.(isAnimating);
      }

      const activeGpuLayers = isAnimating || (!cfg.hidden && cfg.isPlaying);
      if (prevGpuLayersRef.current !== activeGpuLayers) {
        prevGpuLayersRef.current = activeGpuLayers;
        const transformOpHint = activeGpuLayers ? 'transform, opacity' : 'auto';
        const clipHint = activeGpuLayers ? 'clip-path' : 'auto';
        if (shellRef.current) shellRef.current.style.willChange = transformOpHint;
        if (clipRef.current) clipRef.current.style.willChange = clipHint;
        if (collapsedLayerRef.current) collapsedLayerRef.current.style.willChange = transformOpHint;
        if (expandedLayerRef.current) expandedLayerRef.current.style.willChange = transformOpHint;
      }

      if (!cfg.hidden) {
        if (cfg.isPlaying && cfg.liquidEdgeEnabled) {
          st.phase += dt * 4.8;
        } else if (cfg.holidayGarland) {
          st.phase += dt * 2.4;
        }
      }

      const curW = Math.max(120, st.w.value);
      const curH = Math.max(32, st.h.value);
      const curR = Math.max(10, st.r.value);
      const curEar = Math.max(8, st.ear.value);
      const m = Math.max(0, Math.min(1, st.morph.value));
      const vis = Math.max(0, Math.min(1, st.vis.value));
      const peek = Math.max(0, Math.min(1, st.peek.value));

      // GPU-composited show/hide slide + autoHide tuck + scale + opacity
      if (shellRef.current) {
        const peekOffset = peek * Math.max(24, cfg.collapsedHeight - 6);
        const hideY = -(1 - vis) * 34 - peekOffset;
        const hideScale = 0.94 + 0.06 * vis;
        const totalScale = (cfg.scalePct / 100) * hideScale;
        shellRef.current.style.transform = `translate3d(0px, ${hideY.toFixed(2)}px, 0px) scale(${totalScale.toFixed(4)})`;
        shellRef.current.style.opacity = vis.toFixed(3);
        shellRef.current.style.visibility = cfg.hidden && vis < 0.01 ? 'hidden' : 'visible';
      }

      // GPU compositor clip-path (never mutates child width/height!)
      if (clipRef.current) {
        const insetX = Math.max(0, (cfg.stageW - curW) / 2);
        const insetBottom = Math.max(0, cfg.stageH - curH);
        clipRef.current.style.clipPath = `inset(0px ${insetX.toFixed(2)}px ${insetBottom.toFixed(2)}px ${insetX.toFixed(2)}px round 0px 0px ${curR.toFixed(2)}px ${curR.toFixed(2)}px)`;
      }

      // GPU cross-fade for pre-mounted collapsed & expanded layers
      if (collapsedLayerRef.current) {
        const colOp = Math.max(0, Math.min(1, 1 - m / 0.34));
        const colScale = 1 - (1 - colOp) * 0.05;
        collapsedLayerRef.current.style.opacity = colOp.toFixed(3);
        collapsedLayerRef.current.style.transform = `translate3d(0px, ${(-(1 - colOp) * 4).toFixed(2)}px, 0px) scale(${colScale.toFixed(4)})`;
        collapsedLayerRef.current.style.visibility = !cfg.hidden && colOp > 0.01 ? 'visible' : 'hidden';
        collapsedLayerRef.current.style.pointerEvents = !cfg.expanded && !cfg.hidden && colOp > 0.05 ? 'auto' : 'none';
      }
      if (expandedLayerRef.current) {
        const expOp = Math.max(0, Math.min(1, (m - 0.14) / 0.65));
        const expScale = 0.965 + 0.035 * expOp;
        const expY = -(1 - expOp) * 8;
        expandedLayerRef.current.style.opacity = expOp.toFixed(3);
        expandedLayerRef.current.style.transform = `translate3d(0px, ${expY.toFixed(2)}px, 0px) scale(${expScale.toFixed(4)})`;
        expandedLayerRef.current.style.visibility = !cfg.hidden && expOp > 0.01 ? 'visible' : 'hidden';
        expandedLayerRef.current.style.pointerEvents = cfg.expanded && !cfg.hidden && expOp > 0.05 ? 'auto' : 'none';
      }

      // Clean 1:1 silhouette drawing on fixed-size Canvas (exact original obsidian fill + rim, NO muddy shadow rings)
      const canvas = canvasRef.current;
      if (canvas && (vis > 0.005 || !cfg.hidden)) {
        const ctx = canvas.getContext('2d', { alpha: true });
        if (ctx) {
          const dpr = Math.min(2.5, window.devicePixelRatio || 1);
          const targetPixelW = Math.round(cfg.canvasLogicalW * dpr);
          const targetPixelH = Math.round(cfg.canvasLogicalH * dpr);
          if (canvas.width !== targetPixelW || canvas.height !== targetPixelH) {
            canvas.width = targetPixelW;
            canvas.height = targetPixelH;
          }

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, cfg.canvasLogicalW, cfg.canvasLogicalH);

          const centerX = cfg.canvasLogicalW / 2;
          const sleepSag = !cfg.expanded && cfg.reaction === 'sleep' ? 2.2 : 0;
          const geo = computeBottomPoints({
            centerX,
            w: curW,
            h: curH,
            r: curR,
            ear: curEar,
            pullStrength: st.pullStrength.value,
            pullX: st.pullX.value,
            isPlaying: cfg.isPlaying,
            liquidEdgeEnabled: cfg.liquidEdgeEnabled,
            phase: st.phase,
            sleepSag,
            outBuffer: bottomPointsBufRef.current,
          });

          // Exact original fill (solid bezel black in notchMode when collapsed)
          traceBodyPath(ctx, geo, curH, curEar);
          ctx.fillStyle = cfg.isLightTheme
            ? 'rgba(246, 247, 251, 0.97)'
            : cfg.notchMode && !cfg.expanded
              ? '#050608'
              : 'rgba(8, 9, 12, 0.98)';
          ctx.fill();

          // Exact original music glow along bottom edge
          if (cfg.isPlaying && cfg.liquidEdgeEnabled) {
            traceBottomRimPath(ctx, geo, curH, curEar);
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = cfg.accentColor || '#E11D64';
            ctx.globalAlpha = 0.28;
            ctx.lineWidth = 4.5;
            ctx.stroke();
            ctx.restore();
          }

          // Exact original bottom + side rim stroke (no border at top bezel y=0)
          traceBottomRimPath(ctx, geo, curH, curEar);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle =
            cfg.isPlaying && cfg.liquidEdgeEnabled
              ? cfg.accentColor || '#E11D64'
              : cfg.isLightTheme
                ? 'rgba(15, 23, 42, 0.14)'
                : 'rgba(210, 228, 255, 0.14)';
          ctx.lineWidth = cfg.isPlaying && cfg.liquidEdgeEnabled ? 1.8 : 1.15;
          ctx.stroke();

          // Rain micro-droplet
          if (cfg.isRainy && !cfg.expanded && cfg.liquidEdgeEnabled) {
            st.dropTimer += dt * 60;
            const mod = st.dropTimer % 180;
            if (mod > 120) {
              const p = (mod - 120) / 60;
              const dropX = geo.xLeftWall + curW * 0.68;
              const dropY = curH + 1 + p * 15;
              ctx.save();
              ctx.beginPath();
              ctx.arc(dropX, dropY, 2.0 * (1 - p * 0.3), 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(110, 135, 255, 0.85)';
              ctx.globalAlpha = Math.max(0, 1 - p);
              ctx.fill();
              ctx.restore();
            }
          }

          // Holiday garland bulbs
          if (cfg.holidayGarland) {
            const bulbsCount = 12;
            ctx.save();
            for (let i = 0; i < bulbsCount; i++) {
              const ptIdx = Math.min(
                WAVE_STEPS,
                Math.round(((i + 0.5) / bulbsCount) * WAVE_STEPS)
              );
              const bx = geo.bottomPoints[ptIdx * 2];
              const by = geo.bottomPoints[ptIdx * 2 + 1] + 1;
              const pulse = 0.55 + 0.45 * Math.sin(st.phase * 1.8 + i * 1.1);
              ctx.globalAlpha = pulse;
              ctx.beginPath();
              ctx.arc(bx, by, 2.4, 0, Math.PI * 2);
              ctx.fillStyle = GARLAND_COLORS[i % GARLAND_COLORS.length];
              ctx.fill();
            }
            ctx.restore();
          }
        }
      }

      const needsNext =
        isAnimating ||
        movingPull ||
        movingPullX ||
        (!cfg.hidden &&
          ((cfg.isPlaying && cfg.liquidEdgeEnabled) ||
            (cfg.isRainy && !cfg.expanded && cfg.liquidEdgeEnabled) ||
            cfg.holidayGarland));

      return needsNext;
    };

    const tick = (now: number) => {
      if (!mounted) return;
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;
      const keepGoing = applyFrame(dt);
      if (keepGoing && mounted) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const wake = () => {
      if (!mounted || rafId !== 0) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    wakeLoopRef.current = wake;
    if (wakeSurfaceRef) {
      wakeSurfaceRef.current = wake;
    }
    applyFrame(0.016);
    wake();

    return () => {
      mounted = false;
      if (wakeSurfaceRef) {
        wakeSurfaceRef.current = () => {};
      }
      if (rafId) cancelAnimationFrame(rafId);
      if (wasAnimatingRef.current) {
        wasAnimatingRef.current = false;
        onAnimatingChangeRef.current?.(false);
      }
    };
  }, [pullTargetRef, wakeSurfaceRef]);

  useEffect(() => {
    wakeLoopRef.current();
  }, [
    expanded,
    hidden,
    peekingHide,
    notchMode,
    collapsedWidth,
    collapsedHeight,
    expandedWidth,
    expandedHeight,
    scalePct,
    isPlaying,
    isRainy,
    liquidEdgeEnabled,
    holidayGarland,
    reaction,
    accentColor,
    isLightTheme,
  ]);

  const initPeekY = !hidden && !expanded && peekingHide ? -Math.max(24, collapsedHeight - 6) : 0;

  return (
    <div className="fixed top-0 inset-x-0 z-40 flex justify-center pointer-events-none">
      <div
        ref={shellRef}
        className="relative pointer-events-none shrink-0"
        style={{
          width: `${stageW}px`,
          height: `${stageH}px`,
          transform: `translate3d(0px, ${(hidden ? -34 : 0) + initPeekY}px, 0px) scale(${(scalePct / 100) * (hidden ? 0.94 : 1)})`,
          transformOrigin: 'top center',
          willChange: !hidden && isPlaying ? 'transform, opacity' : 'auto',
          opacity: hidden ? 0 : 1,
          visibility: hidden ? 'hidden' : 'visible',
        }}
      >
        {/* Fixed hardware Canvas with exact 1:1 original obsidian silhouette */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: '50%',
            width: `${canvasLogicalW}px`,
            height: `${canvasLogicalH}px`,
            transform: 'translate3d(-50%, 0px, 0px)',
            pointerEvents: 'none',
          }}
        />

        {/* bodyHitRef WRAPS clipRef so bodyHitRef.contains(e.target) is true for all pill/menu buttons */}
        <div
          ref={bodyHitRef}
          data-testid="island-body"
          data-expanded={expanded ? 'true' : 'false'}
          className={hidden ? 'pointer-events-none' : 'pointer-events-auto'}
          style={{
            position: 'absolute',
            top: 0,
            left: '50%',
            width: `${targetW}px`,
            height: `${targetH}px`,
            transform: 'translate3d(-50%, 0px, 0px)',
          }}
        >
          <div
            ref={clipRef}
            className="relative z-10 overflow-hidden"
            style={{
              position: 'absolute',
              top: 0,
              left: '50%',
              width: `${stageW}px`,
              height: `${stageH}px`,
              transform: 'translate3d(-50%, 0px, 0px)',
              contain: 'layout style paint',
              willChange: !hidden && isPlaying ? 'clip-path' : 'auto',
              pointerEvents: 'none',
            }}
          >
            <div
              ref={collapsedLayerRef}
              aria-hidden={expanded || hidden}
              style={{
                position: 'absolute',
                top: 0,
                left: '50%',
                width: `${collapsedWidth}px`,
                height: `${collapsedHeight}px`,
                marginLeft: `${-collapsedWidth / 2}px`,
                willChange: !hidden && isPlaying ? 'transform, opacity' : 'auto',
                opacity: expanded ? 0 : 1,
                visibility: expanded || hidden ? 'hidden' : 'visible',
                pointerEvents: !expanded && !hidden ? 'auto' : 'none',
              }}
              className="flex items-center justify-center"
            >
              {collapsedContent}
            </div>

            <div
              ref={expandedLayerRef}
              aria-hidden={!expanded || hidden}
              style={{
                position: 'absolute',
                top: 0,
                left: '50%',
                width: `${expandedWidth}px`,
                height: `${expandedHeight}px`,
                marginLeft: `${-expandedWidth / 2}px`,
                willChange: !hidden && isPlaying ? 'transform, opacity' : 'auto',
                opacity: expanded ? 1 : 0,
                visibility: expanded && !hidden ? 'visible' : 'hidden',
                pointerEvents: expanded && !hidden ? 'auto' : 'none',
              }}
              className="flex justify-center"
            >
              {expandedContent}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const IslandSurface = React.memo(IslandSurfaceInner);
