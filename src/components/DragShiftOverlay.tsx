import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eraser,
  FileImage,
  FileOutput,
  FilePlus2,
  FolderUp,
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
import {
  classifyDragShiftFiles,
  getDragShiftSectorsForPage,
  hitTestRadialSector,
} from '../lib/pureLogic';
import { bridge } from '../lib/bridge';

const WIN_SIZE = 360;
const CX = WIN_SIZE / 2;
const CY = WIN_SIZE / 2;
const INNER_R = 44;
const OUTER_R = 160;
const ICON_R = 104;

const PREVIEW_SAMPLE_IMAGES = ['render_4k.png', 'portrait_raw.jpg'];
const PREVIEW_SAMPLE_IMAGE_SIZES = [2_400_000, 1_850_000];
const PREVIEW_SAMPLE_PDFS = ['contract_v2.pdf', 'appendix_scan.pdf'];
const PREVIEW_SAMPLE_PDF_SIZES = [1_620_000, 940_000];

export interface DragShiftOverlayProps {
  previewOpen?: boolean;
  onPreviewClose?: () => void;
  onPreviewExecute?: (action: DragShiftActionId, files: string[], fileSizes?: number[]) => void;
}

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

export const DragShiftOverlay: React.FC<DragShiftOverlayProps> = ({
  previewOpen,
  onPreviewClose,
  onPreviewExecute,
}) => {
  const isControlledPreview = typeof previewOpen === 'boolean';
  const [internalOpen, setInternalOpen] = useState(false);
  const [page, setPage] = useState<DragShiftPage>('images');
  const [files, setFiles] = useState<string[]>([]);
  const [previewSizes, setPreviewSizes] = useState<number[]>([]);
  const [category, setCategory] = useState<DragShiftFileCategory>('unknown');
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const open = isControlledPreview ? Boolean(previewOpen) : internalOpen;

  const closeOverlay = useCallback(() => {
    setHoverPoint(null);
    if (isControlledPreview) {
      onPreviewClose?.();
    } else {
      setInternalOpen(false);
      setFiles([]);
      void bridge.dragshiftClose();
    }
  }, [isControlledPreview, onPreviewClose]);

  const loadPreviewPreset = useCallback((kind: 'images' | 'pdf') => {
    const nextFiles = kind === 'pdf' ? PREVIEW_SAMPLE_PDFS : PREVIEW_SAMPLE_IMAGES;
    const nextSizes = kind === 'pdf' ? PREVIEW_SAMPLE_PDF_SIZES : PREVIEW_SAMPLE_IMAGE_SIZES;
    const cls = classifyDragShiftFiles(nextFiles);
    setFiles(nextFiles);
    setPreviewSizes(nextSizes);
    setCategory(cls.category);
    setPage(cls.suggestedPage);
  }, []);

  // Initialize standalone window transparent styles only when mounted as ?window=dragshift
  useEffect(() => {
    if (isControlledPreview) return;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }, [isControlledPreview]);

  // Initialize default sample files whenever browser preview opens
  useEffect(() => {
    if (!isControlledPreview || !previewOpen) return;
    setHoverPoint(null);
    if (files.length === 0) {
      loadPreviewPreset('images');
    }
  }, [files.length, isControlledPreview, loadPreviewPreset, previewOpen]);

  // Listen to native Tauri DragShift events when running inside the Tauri dragshift window
  useEffect(() => {
    if (isControlledPreview) return;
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
            setInternalOpen(true);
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
            setInternalOpen(false);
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
  }, [isControlledPreview]);

  // Keyboard navigation inside overlay (Escape closes; Shift cycles pages in browser preview)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeOverlay();
        return;
      }
      if (isControlledPreview && ev.key === 'Shift' && !ev.repeat) {
        setPage((prev) => (prev === 'images' ? 'pdf' : 'images'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeOverlay, isControlledPreview, open]);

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

  const executeSector = useCallback(
    (sectorId: DragShiftActionId, overrideFiles?: string[], overrideSizes?: number[]) => {
      const targetFiles = overrideFiles ?? files;
      if (targetFiles.length === 0) return;
      if (isControlledPreview) {
        onPreviewExecute?.(sectorId, targetFiles, overrideSizes ?? previewSizes);
        closeOverlay();
        return;
      }
      setInternalOpen(false);
      void bridge.dragshiftExecute(sectorId, targetFiles).finally(() => {
        void bridge.dragshiftClose();
      });
    },
    [closeOverlay, files, isControlledPreview, onPreviewExecute, previewSizes]
  );

  const applyBrowserFileList = useCallback((fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return null;
    const names = arr.map((f) => f.name);
    const sizes = arr.map((f) => f.size);
    const cls = classifyDragShiftFiles(names);
    setFiles(names);
    setPreviewSizes(sizes);
    setCategory(cls.category);
    setPage(cls.suggestedPage);
    return { names, sizes, cls };
  }, []);

  // Render nothing when closed -> 0 DOM nodes, 0 GPU layers, 0% idle cost
  if (!open) {
    return null;
  }

  const stepDeg = 360 / 6;
  const gapDeg = 3.2;

  const wheelNode = (
    <div
      data-testid="dragshift-overlay"
      className="w-[360px] h-[360px] relative select-none bg-transparent overflow-hidden"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setHoverPoint({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }}
      onMouseLeave={() => setHoverPoint(null)}
      onDragOver={(e) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        setHoverPoint({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }}
      onDrop={(e) => {
        if (!isControlledPreview) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const lx = e.clientX - rect.left;
        const ly = e.clientY - rect.top;
        const applied = applyBrowserFileList(e.dataTransfer.files);
        if (!applied) return;
        const idx = hitTestRadialSector(lx - CX, ly - CY, 6);
        const dropSectors = getDragShiftSectorsForPage(
          applied.cls.suggestedPage,
          applied.cls.category,
          applied.names.length
        );
        const picked = idx >= 0 ? dropSectors[idx] : undefined;
        if (picked && picked.enabled) {
          executeSector(picked.id, applied.names, applied.sizes);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        closeOverlay();
      }}
    >
      {/* Liquid Glass Obsidian circular backing */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          width: `${(OUTER_R + 3) * 2}px`,
          height: `${(OUTER_R + 3) * 2}px`,
          background:
            'radial-gradient(circle at 32% 24%, rgba(255,255,255,0.09) 0%, rgba(9,11,16,0.78) 46%, rgba(9,11,16,0.92) 100%)',
          backdropFilter: 'blur(26px) saturate(145%)',
          WebkitBackdropFilter: 'blur(26px) saturate(145%)',
          boxShadow:
            '0 22px 54px rgba(0,0,0,0.72), inset 0 1.5px 0 rgba(255,255,255,0.22), inset 0 -1px 0 rgba(255,255,255,0.06)',
        }}
      />

      <svg
        width={WIN_SIZE}
        height={WIN_SIZE}
        viewBox={`0 0 ${WIN_SIZE} ${WIN_SIZE}`}
        className="relative z-10 w-full h-full drop-shadow-[0_14px_34px_rgba(0,0,0,0.68)]"
      >
        <defs>
          <radialGradient id="ds-obsidian-bg" cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor="rgba(28, 33, 46, 0.72)" />
            <stop offset="55%" stopColor="rgba(9, 11, 16, 0.88)" />
            <stop offset="100%" stopColor="rgba(9, 11, 16, 0.96)" />
          </radialGradient>
          <linearGradient id="ds-rim-specular" x1="12%" y1="8%" x2="88%" y2="92%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.44)" />
            <stop offset="28%" stopColor="rgba(186, 212, 255, 0.18)" />
            <stop offset="68%" stopColor="rgba(255, 255, 255, 0.06)" />
            <stop offset="100%" stopColor="rgba(255, 255, 255, 0.24)" />
          </linearGradient>
          <linearGradient id="ds-sector-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(255, 255, 255, 0.14)" />
            <stop offset="50%" stopColor="rgba(255, 255, 255, 0.02)" />
            <stop offset="100%" stopColor="rgba(255, 255, 255, 0.08)" />
          </linearGradient>
        </defs>

        {/* Outer refractive rim */}
        <circle
          cx={CX}
          cy={CY}
          r={OUTER_R + 3}
          fill="rgba(9, 11, 16, 0.34)"
          stroke="url(#ds-rim-specular)"
          strokeWidth="1.35"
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
                executeSector(sector.id);
              }}
              style={{
                cursor: sector.enabled ? 'pointer' : 'default',
                opacity: sector.enabled ? 1 : 0.34,
                transition: 'opacity 110ms ease',
              }}
            >
              <path
                d={d}
                fill={isHovered ? `${sector.accent}36` : 'url(#ds-obsidian-bg)'}
                stroke={isHovered ? sector.accent : 'rgba(210, 228, 255, 0.15)'}
                strokeWidth={isHovered ? 1.85 : 1}
              />
              {isHovered && (
                <path
                  d={d}
                  fill="url(#ds-sector-sheen)"
                  stroke="rgba(255,255,255,0.28)"
                  strokeWidth="0.6"
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}

        {/* Inner specular bezel around center hub */}
        <circle
          cx={CX}
          cy={CY}
          r={40.5}
          fill="none"
          stroke="url(#ds-rim-specular)"
          strokeWidth="1"
          pointerEvents="none"
        />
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
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center text-center w-[88px] transition-transform duration-100"
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              opacity: sector.enabled ? 1 : 0.34,
            }}
          >
            <div
              className="w-7 h-7 rounded-full flex items-center justify-center mb-1 border transition-all duration-100"
              style={{
                backgroundColor: isHovered ? `${sector.accent}3D` : 'rgba(255,255,255,0.06)',
                borderColor: isHovered ? sector.accent : 'rgba(255,255,255,0.12)',
                color: isHovered ? '#FFFFFF' : sector.accent,
                boxShadow: isHovered ? `0 0 14px ${sector.accent}66` : undefined,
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
                backgroundColor: isHovered ? `${sector.accent}45` : 'rgba(255,255,255,0.07)',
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
        onClick={closeOverlay}
        className="absolute z-30 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[78px] h-[78px] rounded-full bg-[#090B10]/92 border border-white/18 flex flex-col items-center justify-center text-center shadow-[0_8px_24px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.22)] cursor-pointer transition-colors hover:border-white/35"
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
            <span className="text-[8.5px] text-[#7D889E] mt-0.5">Shift ↻</span>
          </>
        )}
      </button>
    </div>
  );

  if (!isControlledPreview) {
    return wheelNode;
  }

  return (
    <div
      data-testid="dragshift-web-preview"
      onClick={closeOverlay}
      className="fixed inset-0 z-[75] flex flex-col items-center justify-center gap-3 bg-black/48 backdrop-blur-[3px] p-4"
    >
      <div onClick={(e) => e.stopPropagation()} className="flex flex-col items-center gap-2.5">
        {wheelNode}

        {/* Interactive Browser Preview Controls */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-2xl bg-[#090B10]/90 border border-white/12 shadow-[0_14px_34px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.14)] text-[11.5px] text-[#E2E8F0]">
          <button
            type="button"
            onClick={() => loadPreviewPreset('images')}
            className={`px-2.5 py-1 rounded-xl cursor-pointer transition-colors ${
              category === 'image'
                ? 'bg-[#6E87FF]/22 text-[#A5B4FC] border border-[#6E87FF]/40'
                : 'bg-white/6 text-[#9AA4B8] hover:text-white border border-transparent'
            }`}
          >
            Фото ({PREVIEW_SAMPLE_IMAGES.length})
          </button>
          <button
            type="button"
            onClick={() => loadPreviewPreset('pdf')}
            className={`px-2.5 py-1 rounded-xl cursor-pointer transition-colors ${
              category === 'pdf'
                ? 'bg-[#6E87FF]/22 text-[#A5B4FC] border border-[#6E87FF]/40'
                : 'bg-white/6 text-[#9AA4B8] hover:text-white border border-transparent'
            }`}
          >
            PDF ({PREVIEW_SAMPLE_PDFS.length})
          </button>
          <button
            type="button"
            onClick={() => setPage((p) => (p === 'images' ? 'pdf' : 'images'))}
            className="px-2.5 py-1 rounded-xl bg-white/6 hover:bg-white/12 text-[#CBD5E1] cursor-pointer inline-flex items-center gap-1"
            title="Переключить страницу (Shift)"
          >
            <Layers className="w-3 h-3 text-[#6E87FF]" />
            Shift ↻
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1 rounded-xl bg-white/6 hover:bg-white/12 text-[#CBD5E1] cursor-pointer inline-flex items-center gap-1"
            title="Выбрать реальные файлы с диска или перетащите их прямо на колесо"
          >
            <FolderUp className="w-3 h-3 text-[#38BDF8]" />
            Свои файлы
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) applyBrowserFileList(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={closeOverlay}
            aria-label="Закрыть превью DragShift"
            className="p-1.5 rounded-xl bg-white/6 hover:bg-white/12 text-[#9AA4B8] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="text-[11px] text-[#CBD5E1]/80 bg-[#090B10]/70 px-3 py-1 rounded-full border border-white/8">
          Превью DragShift · файлы: {files.map((f) => f.split(/[\\/]/).pop()).join(', ')} · Esc — закрыть
        </div>
      </div>
    </div>
  );
};
