import React, { useEffect, useRef, useState } from 'react';
import type { CharacterReaction } from '../types/island';

export interface IslandSurfaceProps {
  expanded: boolean;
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
  bodyHitRef: React.RefObject<HTMLDivElement | null>;
  collapsedContent: React.ReactNode;
  expandedContent: React.ReactNode;
}

const COLLAPSED_EAR = 14;
const EXPANDED_EAR = 16;
const BOTTOM_BLEED = 26;
const WAVE_STEPS = 56;

interface SpringVal {
  value: number;
  velocity: number;
}

function stepSpring(s: SpringVal, target: number, stiffness: number, damping: number, dt: number): boolean {
  const force = (target - s.value) * stiffness;
  const accel = force - s.velocity * damping;
  s.velocity += accel * dt;
  s.value += s.velocity * dt;
  const settled = Math.abs(target - s.value) < 0.08 && Math.abs(s.velocity) < 0.25;
  if (settled) {
    s.value = target;
    s.velocity = 0;
  }
  return !settled;
}

function buildIslandPaths(params: {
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
}): { bodyPath: string; bottomRimPath: string; bottomPoints: Array<{ x: number; y: number }> } {
  const { w, h, r, ear, pullStrength, pullX, isPlaying, liquidEdgeEnabled, phase, sleepSag } = params;
  const clampedR = Math.min(r, w * 0.42, h * 0.48);
  const totalW = w + ear * 2;
  const xLeftWall = ear;
  const xRightWall = ear + w;
  const xBotStart = xLeftWall + clampedR;
  const xBotEnd = xRightWall - clampedR;
  const span = Math.max(8, xBotEnd - xBotStart);
  const pullAmp = w < 480 ? 13 : 9;
  const sigma = w < 420 ? 34 : w < 600 ? 44 : 56;

  const bottomPoints: Array<{ x: number; y: number }> = [];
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
        const dist = x - pullX;
        const bell = Math.exp(-(dist * dist) / (2 * sigma * sigma));
        dy += pullAmp * pullStrength * env * bell;
      }
      if (sleepSag > 0) {
        dy += sleepSag * env;
      }
    }

    bottomPoints.push({ x, y: h + dy });
  }

  // Smooth corner control ratio (squircle-like curve)
  const k = 0.45;
  const earStartCurveX = ear * 0.56;
  const earEndCurveY = ear * 0.44;

  const bodyParts: string[] = [
    `M 0 0`,
    `C ${earStartCurveX.toFixed(2)} 0, ${xLeftWall.toFixed(2)} ${earEndCurveY.toFixed(2)}, ${xLeftWall.toFixed(2)} ${ear.toFixed(2)}`,
    `L ${xLeftWall.toFixed(2)} ${(h - clampedR).toFixed(2)}`,
    `C ${xLeftWall.toFixed(2)} ${(h - clampedR * k).toFixed(2)}, ${(xBotStart - clampedR * k).toFixed(2)} ${h.toFixed(2)}, ${bottomPoints[0].x.toFixed(2)} ${bottomPoints[0].y.toFixed(2)}`,
  ];

  for (let i = 1; i < bottomPoints.length; i++) {
    const pt = bottomPoints[i];
    bodyParts.push(`L ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`);
  }

  const lastPt = bottomPoints[bottomPoints.length - 1];
  bodyParts.push(
    `C ${(xBotEnd + clampedR * k).toFixed(2)} ${h.toFixed(2)}, ${xRightWall.toFixed(2)} ${(h - clampedR * k).toFixed(2)}, ${xRightWall.toFixed(2)} ${(h - clampedR).toFixed(2)}`,
    `L ${xRightWall.toFixed(2)} ${ear.toFixed(2)}`,
    `C ${xRightWall.toFixed(2)} ${earEndCurveY.toFixed(2)}, ${(totalW - earStartCurveX).toFixed(2)} 0, ${totalW.toFixed(2)} 0`,
    `Z`
  );

  // Separate bottom+side rim path so top bezel y=0 has no border line
  const rimParts: string[] = [
    `M ${xLeftWall.toFixed(2)} ${Math.max(ear, h - clampedR - 8).toFixed(2)}`,
    `L ${xLeftWall.toFixed(2)} ${(h - clampedR).toFixed(2)}`,
    `C ${xLeftWall.toFixed(2)} ${(h - clampedR * k).toFixed(2)}, ${(xBotStart - clampedR * k).toFixed(2)} ${h.toFixed(2)}, ${lastPt ? bottomPoints[0].x.toFixed(2) : xBotStart.toFixed(2)} ${bottomPoints[0].y.toFixed(2)}`,
  ];
  for (let i = 1; i < bottomPoints.length; i++) {
    const pt = bottomPoints[i];
    rimParts.push(`L ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`);
  }
  rimParts.push(
    `C ${(xBotEnd + clampedR * k).toFixed(2)} ${h.toFixed(2)}, ${xRightWall.toFixed(2)} ${(h - clampedR * k).toFixed(2)}, ${xRightWall.toFixed(2)} ${(h - clampedR).toFixed(2)}`,
    `L ${xRightWall.toFixed(2)} ${Math.max(ear, h - clampedR - 8).toFixed(2)}`
  );

  return {
    bodyPath: bodyParts.join(' '),
    bottomRimPath: rimParts.join(' '),
    bottomPoints,
  };
}

export const IslandSurface: React.FC<IslandSurfaceProps> = ({
  expanded,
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
  bodyHitRef,
  collapsedContent,
  expandedContent,
}) => {
  const initialW = expanded ? expandedWidth : collapsedWidth;
  const initialH = expanded ? expandedHeight : collapsedHeight;
  const initialR = expanded ? 28 : Math.min(22, collapsedHeight / 2);
  const initialEar = expanded ? EXPANDED_EAR : COLLAPSED_EAR;

  const springRef = useRef({
    w: { value: initialW, velocity: 0 } as SpringVal,
    h: { value: initialH, velocity: 0 } as SpringVal,
    r: { value: initialR, velocity: 0 } as SpringVal,
    ear: { value: initialEar, velocity: 0 } as SpringVal,
    morph: { value: expanded ? 1 : 0, velocity: 0 } as SpringVal,
    pullStrength: { value: 0, velocity: 0 } as SpringVal,
    pullX: { value: initialW / 2 + initialEar, velocity: 0 } as SpringVal,
    phase: 0,
    dropTimer: 0,
  });

  const targetRef = useRef({
    expanded,
    collapsedWidth,
    collapsedHeight,
    expandedWidth,
    expandedHeight,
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
    collapsedWidth,
    collapsedHeight,
    expandedWidth,
    expandedHeight,
    isPlaying,
    isRainy,
    liquidEdgeEnabled,
    holidayGarland,
    reaction,
    accentColor,
    isLightTheme,
  };

  // DOM refs for 60fps imperative updates without re-rendering React tree on every animation frame
  const svgRef = useRef<SVGSVGElement | null>(null);
  const bodyPathRef = useRef<SVGPathElement | null>(null);
  const glowPathRef = useRef<SVGPathElement | null>(null);
  const rimPathRef = useRef<SVGPathElement | null>(null);
  const dropCircleRef = useRef<SVGCircleElement | null>(null);
  const garlandGroupRef = useRef<SVGGElement | null>(null);
  const clipRef = useRef<HTMLDivElement | null>(null);
  const collapsedLayerRef = useRef<HTMLDivElement | null>(null);
  const expandedLayerRef = useRef<HTMLDivElement | null>(null);

  const [renderExpandedLayer, setRenderExpandedLayer] = useState(expanded);
  const [renderCollapsedLayer, setRenderCollapsedLayer] = useState(!expanded);
  const renderFlagsRef = useRef({ exp: expanded, col: !expanded });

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

      // Damped springs: crisp ~320-350ms morph with organic settle
      const movingW = stepSpring(st.w, tW, 380, 34, dt);
      const movingH = stepSpring(st.h, tH, 380, 34, dt);
      const movingR = stepSpring(st.r, tR, 380, 34, dt);
      const movingEar = stepSpring(st.ear, tEar, 380, 34, dt);
      const movingMorph = stepSpring(st.morph, tMorph, 390, 35, dt);

      const targetPull = pullTarget.active ? pullTarget.strength : 0;
      const movingPull = stepSpring(st.pullStrength, targetPull, 260, 24, dt);
      const targetPullX = pullTarget.active ? pullTarget.localX : st.w.value / 2 + st.ear.value;
      const movingPullX = stepSpring(st.pullX, targetPullX, 320, 26, dt);

      if (cfg.isPlaying && cfg.liquidEdgeEnabled) {
        st.phase += dt * 4.8;
      } else if (cfg.holidayGarland) {
        st.phase += dt * 2.4;
      }

      const curW = Math.max(120, st.w.value);
      const curH = Math.max(32, st.h.value);
      const curR = Math.max(10, st.r.value);
      const curEar = Math.max(8, st.ear.value);
      const m = Math.max(0, Math.min(1, st.morph.value));

      // Toggle mount flags smoothly around thresholds so closed state has zero extra mounted heavy panels
      const wantExp = cfg.expanded || m > 0.03;
      const wantCol = !cfg.expanded || m < 0.72;
      if (wantExp !== renderFlagsRef.current.exp) {
        renderFlagsRef.current.exp = wantExp;
        setRenderExpandedLayer(wantExp);
      }
      if (wantCol !== renderFlagsRef.current.col) {
        renderFlagsRef.current.col = wantCol;
        setRenderCollapsedLayer(wantCol);
      }

      // Hit box dimensions (strictly visible body rect)
      if (bodyHitRef.current) {
        bodyHitRef.current.style.width = `${curW.toFixed(2)}px`;
        bodyHitRef.current.style.height = `${curH.toFixed(2)}px`;
      }
      if (clipRef.current) {
        clipRef.current.style.borderBottomLeftRadius = `${curR.toFixed(2)}px`;
        clipRef.current.style.borderBottomRightRadius = `${curR.toFixed(2)}px`;
      }

      // Smooth content cross-fade + micro-scale inside clipped shell
      if (collapsedLayerRef.current) {
        const colOp = Math.max(0, Math.min(1, 1 - m / 0.34));
        collapsedLayerRef.current.style.opacity = colOp.toFixed(3);
        collapsedLayerRef.current.style.pointerEvents = !cfg.expanded && colOp > 0.4 ? 'auto' : 'none';
      }
      if (expandedLayerRef.current) {
        const expOp = Math.max(0, Math.min(1, (m - 0.14) / 0.65));
        expandedLayerRef.current.style.opacity = expOp.toFixed(3);
        expandedLayerRef.current.style.pointerEvents = cfg.expanded && expOp > 0.35 ? 'auto' : 'none';
      }

      // Build unified SVG silhouette paths
      const sleepSag = !cfg.expanded && cfg.reaction === 'sleep' ? 2.2 : 0;
      const { bodyPath, bottomRimPath, bottomPoints } = buildIslandPaths({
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
      });

      const svgW = curW + curEar * 2;
      const svgH = curH + BOTTOM_BLEED;
      if (svgRef.current) {
        svgRef.current.setAttribute('width', svgW.toFixed(1));
        svgRef.current.setAttribute('height', svgH.toFixed(1));
        svgRef.current.setAttribute('viewBox', `0 0 ${svgW.toFixed(1)} ${svgH.toFixed(1)}`);
        svgRef.current.style.left = `${(-curEar).toFixed(2)}px`;
      }
      if (bodyPathRef.current) {
        bodyPathRef.current.setAttribute('d', bodyPath);
      }
      if (rimPathRef.current) {
        rimPathRef.current.setAttribute('d', bottomRimPath);
      }
      if (glowPathRef.current) {
        if (cfg.isPlaying && cfg.liquidEdgeEnabled) {
          glowPathRef.current.setAttribute('d', bottomRimPath);
          glowPathRef.current.style.opacity = '0.28';
        } else {
          glowPathRef.current.style.opacity = '0';
        }
      }

      // Rain micro-droplet detaching from bottom contour when collapsed & rainy
      if (dropCircleRef.current) {
        if (cfg.isRainy && !cfg.expanded && cfg.liquidEdgeEnabled) {
          st.dropTimer += dt * 60;
          const mod = st.dropTimer % 180;
          if (mod > 120) {
            const p = (mod - 120) / 60;
            const dropX = curEar + curW * 0.68;
            const dropY = curH + 1 + p * 15;
            dropCircleRef.current.setAttribute('cx', dropX.toFixed(1));
            dropCircleRef.current.setAttribute('cy', dropY.toFixed(1));
            dropCircleRef.current.setAttribute('r', (2.0 * (1 - p * 0.3)).toFixed(2));
            dropCircleRef.current.style.opacity = ((1 - p) * 0.85).toFixed(2);
          } else {
            dropCircleRef.current.style.opacity = '0';
          }
        } else {
          dropCircleRef.current.style.opacity = '0';
        }
      }

      // Holiday garland bulbs along bottom contour
      if (garlandGroupRef.current) {
        if (cfg.holidayGarland && bottomPoints.length > 0) {
          const bulbs = garlandGroupRef.current.children;
          const colors = ['#EF4444', '#F5A623', '#22C55E', '#6E87FF', '#EC4899'];
          for (let i = 0; i < bulbs.length; i++) {
            const ptIdx = Math.min(
              bottomPoints.length - 1,
              Math.round(((i + 0.5) / bulbs.length) * (bottomPoints.length - 1))
            );
            const pt = bottomPoints[ptIdx];
            const pulse = 0.55 + 0.45 * Math.sin(st.phase * 1.8 + i * 1.1);
            const circle = bulbs[i] as SVGCircleElement;
            circle.setAttribute('cx', pt.x.toFixed(1));
            circle.setAttribute('cy', (pt.y + 1).toFixed(1));
            circle.setAttribute('fill', colors[i % colors.length]);
            circle.style.opacity = pulse.toFixed(2);
          }
          garlandGroupRef.current.style.opacity = '1';
        } else {
          garlandGroupRef.current.style.opacity = '0';
        }
      }

      const needsNext =
        movingW ||
        movingH ||
        movingR ||
        movingEar ||
        movingMorph ||
        movingPull ||
        movingPullX ||
        (cfg.isPlaying && cfg.liquidEdgeEnabled) ||
        (cfg.isRainy && !cfg.expanded && cfg.liquidEdgeEnabled) ||
        cfg.holidayGarland;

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
    applyFrame(0.016);
    wake();

    const pullPollId = window.setInterval(() => {
      if (pullTargetRef.current.active || springRef.current.pullStrength.value > 0.005) {
        wake();
      }
    }, 32);

    return () => {
      mounted = false;
      window.clearInterval(pullPollId);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [bodyHitRef, pullTargetRef]);

  useEffect(() => {
    wakeLoopRef.current();
  }, [
    expanded,
    collapsedWidth,
    collapsedHeight,
    expandedWidth,
    expandedHeight,
    isPlaying,
    isRainy,
    liquidEdgeEnabled,
    holidayGarland,
    reaction,
    accentColor,
    isLightTheme,
  ]);

  const fillColor = isLightTheme ? 'rgba(246, 247, 251, 0.97)' : 'rgba(8, 9, 12, 0.98)';
  const rimStroke = isPlaying && liquidEdgeEnabled
    ? accentColor || '#E11D64'
    : isLightTheme
      ? 'rgba(15, 23, 42, 0.14)'
      : 'rgba(210, 228, 255, 0.14)';

  return (
    <div className="fixed top-0 inset-x-0 z-40 flex justify-center pointer-events-none">
      <div
        className="pointer-events-none"
        style={{
          transform: `scale(${scalePct / 100})`,
          transformOrigin: 'top center',
        }}
      >
        {/* Exact interactive hit box matching visible silhouette width x height */}
        <div
          ref={bodyHitRef}
          data-testid="island-body"
          data-expanded={expanded ? 'true' : 'false'}
          className="relative pointer-events-auto"
          style={{
            width: `${initialW}px`,
            height: `${initialH}px`,
          }}
        >
          {/* Unified SVG Island Silhouette (concave top ears at y=0, magnetic pull, music edge) */}
          <svg
            ref={svgRef}
            width={initialW + initialEar * 2}
            height={initialH + BOTTOM_BLEED}
            viewBox={`0 0 ${initialW + initialEar * 2} ${initialH + BOTTOM_BLEED}`}
            style={{
              position: 'absolute',
              top: 0,
              left: `${-initialEar}px`,
              pointerEvents: 'none',
              overflow: 'visible',
              filter: isLightTheme
                ? 'drop-shadow(0 14px 28px rgba(0, 0, 0, 0.18))'
                : 'drop-shadow(0 16px 34px rgba(0, 0, 0, 0.72))',
            }}
            aria-hidden="true"
          >
            <path ref={bodyPathRef} fill={fillColor} />
            <path
              ref={glowPathRef}
              fill="none"
              stroke={accentColor || '#E11D64'}
              strokeWidth={4.5}
              strokeLinecap="round"
              style={{ opacity: 0 }}
            />
            <path
              ref={rimPathRef}
              fill="none"
              stroke={rimStroke}
              strokeWidth={isPlaying && liquidEdgeEnabled ? 1.8 : 1.15}
              strokeLinecap="round"
            />
            <circle
              ref={dropCircleRef}
              r={2}
              fill="rgba(110, 135, 255, 0.85)"
              style={{ opacity: 0 }}
            />
            <g ref={garlandGroupRef} style={{ opacity: 0 }}>
              {Array.from({ length: 12 }).map((_, idx) => (
                <circle key={idx} r={2.4} cx={0} cy={0} />
              ))}
            </g>
          </svg>

          {/* Clipped content container morphing identically inside SVG body */}
          <div
            ref={clipRef}
            className="relative z-10 w-full h-full overflow-hidden"
            style={{
              borderBottomLeftRadius: `${initialR}px`,
              borderBottomRightRadius: `${initialR}px`,
            }}
          >
            {renderCollapsedLayer && (
              <div
                ref={collapsedLayerRef}
                className="absolute inset-0 flex items-center justify-center"
              >
                {collapsedContent}
              </div>
            )}

            {renderExpandedLayer && (
              <div
                ref={expandedLayerRef}
                className="absolute inset-x-0 top-0 flex justify-center"
              >
                {expandedContent}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
