import React, { useEffect, useMemo, useState } from 'react';
import {
  Eraser,
  FileImage,
  FileOutput,
  FilePlus2,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Minimize2,
  RotateCw,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  DragShiftActionId,
  DragShiftFileCategory,
  DragShiftHoverPayload,
  DragShiftOpenPayload,
  DragShiftPage,
} from '../types/island';
import { getDragShiftSectorsForPage, hitTestRadialSector } from '../lib/pureLogic';
import { bridge } from '../lib/bridge';

const WIN_SIZE = 360;
const CX = WIN_SIZE / 2;
const CY = WIN_SIZE / 2;
const INNER_R = 44;
const OUTER_R = 160;
const ICON_R = 104;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutSector(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const outerStart = polarToCartesian(cx, cy, outerR, startDeg);
  const outerEnd = polarToCartesian(cx, cy, outerR, endDeg);
  const innerEnd = polarToCartesian(cx, cy, innerR, endDeg);
  const innerStart = polarToCartesian(cx, cy, innerR, startDeg);
  const largeArc = endDeg - startDeg <= 180 ? 0 : 1;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function SectorIcon({ id, className }: { id: DragShiftActionId; className?: string }) {
  switch (id) {
    case 'to_jpg':
    case 'to_png':
    case 'to_webp':
      return <FileImage className={className} />;
    case 'to_ico':
      return <Sparkles className={className} />;
    case 'compress':
      return <Minimize2 className={className} />;
    case 'resize_50':
      return <Minimize2 className={className} />;
    case 'resize_1920':
      return <Maximize2 className={className} />;
    case 'strip_exif':
      return <Eraser className={className} />;
    case 'images_to_pdf':
      return <FileOutput className={className} />;
    case 'pdf_merge':
      return <FilePlus2 className={className} />;
    case 'pdf_split':
      return <Scissors className={className} />;
    case 'pdf_rotate_90':
      return <RotateCw className={className} />;
    default:
      return <ImageIcon className={className} />;
  }
}

function formatCategoryBadge(category: DragShiftFileCategory, count: number): string {
  if (count <= 0) return 'DROP';
  if (category === 'pdf') return `${count} PDF`;
  if (category === 'image') return `${count} IMG`;
  return `${count} ФАЙЛ`;
}

export const DragShiftOverlay: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<DragShiftPage>('images');
  const [files, setFiles] = useState<string[]>([]);
  const [category, setCategory] = useState<DragShiftFileCategory>('unknown');
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }, []);

  useEffect(() => {
    const hasTauri = Boolean(
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
    );
    if (!hasTauri) return;

    let cancelled = false;
    const unlisteners: (() => void)[] = [];

    import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        if (cancelled) return;
        const reg = async <T,>(ev: string, fn: (payload: T) => void) => {
          const u = await listen<T>(ev, (e) => fn(e.payload));
          if (cancelled) u();
          else unlisteners.push(u);
        };

        await Promise.all([
          reg<DragShiftOpenPayload>('island://dragshift-open', (payload) => {
            setPage(payload?.page === 'pdf' ? 'pdf' : 'images');
            setFiles(Array.isArray(payload?.files) ? payload.files : []);
            setCategory(payload?.category || 'unknown');
            setHoverPoint(null);
            setOpen(true);
          }),
          reg<{ files?: string[]; category?: DragShiftFileCategory; page?: DragShiftPage }>(
            'island://dragshift-files',
            (payload) => {
              if (Array.isArray(payload?.files)) setFiles(payload.files);
              if (payload?.category) setCategory(payload.category);
              if (payload?.page) setPage(payload.page === 'pdf' ? 'pdf' : 'images');
            }
          ),
          reg<{ page?: DragShiftPage }>('island://dragshift-page', (payload) => {
            if (payload?.page) {
              setPage(payload.page === 'pdf' ? 'pdf' : 'images');
            }
          }),
          reg<DragShiftHoverPayload>('island://dragshift-hover', (payload) => {
            if (
              typeof payload?.localX === 'number' &&
              typeof payload?.localY === 'number'
            ) {
              setHoverPoint({ x: payload.localX, y: payload.localY });
            }
          }),
          reg('island://dragshift-close', () => {
            setOpen(false);
            setFiles([]);
            setHoverPoint(null);
          }),
        ]);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpen(false);
        void bridge.dragshiftClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const sectors = useMemo(
    () => getDragShiftSectorsForPage(page, category, files.length),
    [page, category, files.length]
  );

  const hoveredIdx = useMemo(() => {
    if (!hoverPoint) return -1;
    return hitTestRadialSector(hoverPoint.x - CX, hoverPoint.y - CY, 6);
  }, [hoverPoint]);

  const inCenterCancelZone = useMemo(() => {
    if (!hoverPoint) return false;
    const dist = Math.hypot(hoverPoint.x - CX, hoverPoint.y - CY);
    return dist <= 38;
  }, [hoverPoint]);

  // Render nothing when closed -> 0 DOM nodes, 0 GPU layers, 0% idle cost
  if (!open) {
    return null;
  }

  const stepDeg = 360 / 6;
  const gapDeg = 3.2;

  return (
    <div
      data-testid="dragshift-overlay"
      className="w-[360px] h-[360px] relative select-none bg-transparent overflow-hidden"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setHoverPoint({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }}
      onDragOver={(e) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        setHoverPoint({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setOpen(false);
        void bridge.dragshiftClose();
      }}
    >
      {/* Subtle outer halo */}
      <svg
        width={WIN_SIZE}
        height={WIN_SIZE}
        viewBox={`0 0 ${WIN_SIZE} ${WIN_SIZE}`}
        className="w-full h-full drop-shadow-[0_14px_34px_rgba(0,0,0,0.68)]"
      >
        <defs>
          <radialGradient id="ds-obsidian-bg" cx="50%" cy="42%" r="60%">
            <stop offset="0%" stopColor="rgba(22, 26, 36, 0.96)" />
            <stop offset="100%" stopColor="rgba(8, 9, 12, 0.94)" />
          </radialGradient>
        </defs>

        {/* Outer ring backing */}
        <circle
          cx={CX}
          cy={CY}
          r={OUTER_R + 3}
          fill="rgba(8, 9, 12, 0.38)"
          stroke="rgba(200, 220, 255, 0.14)"
          strokeWidth="1"
        />

        {sectors.map((sector, idx) => {
          const centerDeg = idx * stepDeg - 90;
          const startDeg = centerDeg - stepDeg / 2 + gapDeg / 2;
          const endDeg = centerDeg + stepDeg / 2 - gapDeg / 2;
          const isHovered = hoveredIdx === idx && sector.enabled;
          const rIn = isHovered ? INNER_R - 2 : INNER_R;
          const rOut = isHovered ? OUTER_R + 5 : OUTER_R;
          const d = describeDonutSector(CX, CY, rIn, rOut, startDeg, endDeg);

          return (
            <g
              key={sector.id}
              onClick={() => {
                if (!sector.enabled || files.length === 0) return;
                setOpen(false);
                void bridge.dragshiftExecute(sector.id, files).finally(() => {
                  void bridge.dragshiftClose();
                });
              }}
              style={{
                cursor: sector.enabled ? 'pointer' : 'default',
                opacity: sector.enabled ? 1 : 0.34,
                transition: 'opacity 110ms ease',
              }}
            >
              <path
                d={d}
                fill={isHovered ? `${sector.accent}38` : 'url(#ds-obsidian-bg)'}
                stroke={isHovered ? sector.accent : 'rgba(200, 220, 255, 0.14)'}
                strokeWidth={isHovered ? 1.8 : 1}
              />
            </g>
          );
        })}
      </svg>

      {/* Sector icons & labels positioned at exact polar midpoints */}
      {sectors.map((sector, idx) => {
        const centerDeg = idx * stepDeg - 90;
        const isHovered = hoveredIdx === idx && sector.enabled;
        const r = isHovered ? ICON_R + 4 : ICON_R;
        const pos = polarToCartesian(CX, CY, r, centerDeg);

        return (
          <div
            key={`${sector.id}-label`}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center text-center w-[88px] transition-transform duration-100"
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              opacity: sector.enabled ? 1 : 0.34,
            }}
          >
            <div
              className="w-7 h-7 rounded-full flex items-center justify-center mb-1 border transition-colors duration-100"
              style={{
                backgroundColor: isHovered ? `${sector.accent}33` : 'rgba(255,255,255,0.06)',
                borderColor: isHovered ? sector.accent : 'rgba(255,255,255,0.1)',
                color: isHovered ? '#FFFFFF' : sector.accent,
              }}
            >
              <SectorIcon id={sector.id} className="w-3.5 h-3.5" />
            </div>
            <span className="text-[11px] font-semibold leading-[1.15] text-[#F2F5FB] tracking-[-0.01em] drop-shadow">
              {sector.label}
            </span>
            <span
              className="mt-0.5 px-1.5 py-[1px] rounded text-[9px] font-mono-tabular tracking-wider uppercase"
              style={{
                backgroundColor: isHovered ? `${sector.accent}40` : 'rgba(255,255,255,0.07)',
                color: isHovered ? '#FFFFFF' : '#9AA4B8',
              }}
            >
              {sector.badge}
            </span>
          </div>
        );
      })}

      {/* Center Hub */}
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          void bridge.dragshiftClose();
        }}
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[78px] h-[78px] rounded-full bg-[#08090C]/95 border border-white/15 flex flex-col items-center justify-center text-center shadow-[0_8px_24px_rgba(0,0,0,0.75)] cursor-pointer transition-colors hover:border-white/30"
      >
        {inCenterCancelZone && hoverPoint ? (
          <>
            <X className="w-4 h-4 text-[#9AA4B8] mb-0.5" />
            <span className="text-[10px] font-medium text-[#CBD5E1]">Отмена</span>
          </>
        ) : (
          <>
            <span className="text-[9.5px] font-mono-tabular font-semibold tracking-wider text-[#6E87FF] uppercase">
              {formatCategoryBadge(category, files.length)}
            </span>
            <span className="text-[11px] font-semibold text-[#F2F5FB] leading-tight mt-0.5 inline-flex items-center gap-1">
              <Layers className="w-3 h-3 text-[#858EA3]" />
              {page === 'images' ? 'Фото' : 'PDF'}
            </span>
            <div className="flex items-center gap-1 mt-1" aria-hidden="true">
              <span
                className={`w-1.5 h-1.5 rounded-full ${page === 'images' ? 'bg-[#6E87FF]' : 'bg-white/25'}`}
              />
              <span
                className={`w-1.5 h-1.5 rounded-full ${page === 'pdf' ? 'bg-[#6E87FF]' : 'bg-white/25'}`}
              />
            </div>
            <span className="text-[8.5px] text-[#647087] mt-0.5">Shift ↻</span>
          </>
        )}
      </button>
    </div>
  );
};
